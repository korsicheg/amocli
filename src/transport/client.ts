import { join } from 'node:path';
import {
  AccountConfigSchema,
  AccountIdSchema,
  CredentialMaterialSchema,
  RetryPolicySchema,
  CallableHttpMethodSchema,
  RiskEffectSchema,
  type AccountConfig,
  type CallableHttpMethod,
  type CredentialProvider,
  type RetryPolicy,
  type RiskEffect,
  type ServiceOrigin,
  type HostPolicy,
} from '../contracts/index.js';
import {
  AccountFileLock,
  AccountLockLostError,
  type AccountLockLike,
  type AccountLockLease,
} from './account-lock.js';
import { TransportError, timeoutError, upstreamError, validationError } from './errors.js';
import { createHostPolicy, immutableHostPolicy, operationUrl, redirectUrl } from './origin.js';
import { ConservativeRateLimiter } from './rate-limiter.js';

export type FetchImplementation = (input: string | URL, init?: RequestInit) => Promise<Response>;

export interface TransportDispatchObserver {
  onDispatch(): void;
}

const DEFAULT_ACCOUNT_LOCK_DIRECTORY = join(process.cwd(), '.tmp', 'amocli-locks');

export type RequestHeaders = Headers | Record<string, string> | Array<[string, string]>;
export type TransportBody = string | Uint8Array | URLSearchParams;

type DispatchState = { value: boolean };

export interface TransportRequest {
  readonly accountId?: unknown;
  readonly method: CallableHttpMethod;
  readonly path: unknown;
  readonly query?:
    | Readonly<Record<string, string | number | boolean | readonly (string | number | boolean)[]>>
    | URLSearchParams;
  readonly effect: RiskEffect;
  readonly operationId?: string;
  readonly headers?: RequestHeaders;
  readonly body?: TransportBody | null;
  readonly signal?: AbortSignal;
  readonly timeoutMs?: number;
  readonly retryPolicy?: RetryPolicy;
}

export interface BoundedHttpResponse {
  readonly status: number;
  readonly statusText: string;
  readonly headers: Headers;
  readonly url: string;
  readonly body: Uint8Array;
  readonly attempts: number;
  text(): string;
  json(): unknown;
}

export interface SafeHttpTransportOptions {
  readonly account: AccountConfig;
  readonly credentials: CredentialProvider;
  readonly fetch?: FetchImplementation;
  readonly serviceOrigin?: ServiceOrigin;
  readonly hostPolicy?: HostPolicy;
  readonly maxResponseBytes?: number;
  readonly defaultTimeoutMs?: number;
  readonly rateLimiter?: ConservativeRateLimiter;
  readonly accountLock?: AccountLockLike;
  readonly lockDirectory?: string;
  readonly lockLeaseDurationMs?: number;
  readonly lockHeartbeatIntervalMs?: number;
  readonly lockTransactionTimeoutMs?: number;
  readonly now?: () => number;
  readonly sleep?: (milliseconds: number, signal?: AbortSignal) => Promise<void>;
}

const FORBIDDEN_REQUEST_HEADERS = new Set([
  'authorization',
  'cookie',
  'host',
  'origin',
  'referer',
  'proxy-authorization',
  'content-length',
  'forwarded',
  'via',
]);

function isMutation(method: CallableHttpMethod, effect: RiskEffect): boolean {
  return method !== 'GET' || effect !== 'read';
}

function abortReason(signal: AbortSignal | undefined): Error {
  return signal?.reason instanceof Error
    ? signal.reason
    : new DOMException('aborted', 'AbortError');
}

function asError(value: unknown): Error {
  return value instanceof Error ? value : new Error('transport operation failed');
}

function assertAccountLockBinding(
  accountId: string,
  accountLock: AccountLockLike | undefined,
): void {
  if (accountLock === undefined || accountLock.accountId === undefined) return;
  const parsed = AccountIdSchema.safeParse(accountLock.accountId);
  if (!parsed.success || parsed.data !== accountId) {
    throw validationError('account lock does not match the immutable account binding');
  }
}

function defaultSleep(milliseconds: number, signal?: AbortSignal): Promise<void> {
  if (milliseconds <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, milliseconds);
    const abort = (): void => {
      clearTimeout(timer);
      reject(abortReason(signal));
    };
    if (signal?.aborted) {
      clearTimeout(timer);
      reject(abortReason(signal));
      return;
    }
    signal?.addEventListener('abort', abort, { once: true });
  });
}

function heartbeatSleep(milliseconds: number, signal?: AbortSignal): Promise<void> {
  if (milliseconds <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, milliseconds);
    const abort = (): void => {
      clearTimeout(timer);
      reject(abortReason(signal));
    };
    if (signal?.aborted) {
      clearTimeout(timer);
      reject(abortReason(signal));
      return;
    }
    signal?.addEventListener('abort', abort, { once: true });
  });
}

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}

function awaitWithAbort<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(abortReason(signal));
  return new Promise((resolve, reject) => {
    const onAbort = (): void => reject(abortReason(signal));
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener('abort', onAbort);
        reject(error instanceof Error ? error : new Error('operation failed'));
      },
    );
  });
}

function remainingMilliseconds(deadline: number, now: () => number): number {
  return Math.max(0, deadline - now());
}

function parseRetryAfter(value: string | null, now: () => number): number | null {
  if (value === null) return null;
  const trimmed = value.trim();
  if (/^-?\d+(?:\.\d+)?$/u.test(trimmed)) {
    const seconds = Number(trimmed);
    return Number.isFinite(seconds) && seconds >= 0
      ? Math.min(seconds * 1000, 2_147_483_647)
      : null;
  }
  const at = Date.parse(trimmed);
  if (Number.isNaN(at)) return null;
  return Math.max(0, at - now());
}

function retryDelay(
  policy: RetryPolicy,
  attempt: number,
  response: Response,
  now: () => number,
): number {
  const retryAfter = policy.honorRetryAfter
    ? parseRetryAfter(response.headers.get('retry-after'), now)
    : null;
  if (retryAfter !== null) return retryAfter;
  return Math.min(policy.maxDelayMs, policy.baseDelayMs * 2 ** Math.max(0, attempt - 1));
}

function safeRetry(policy: RetryPolicy, request: TransportRequest): boolean {
  return (
    policy.mode === 'safe-only' &&
    request.method === 'GET' &&
    request.effect === 'read' &&
    policy.retryableMethods.includes('GET') &&
    policy.retryableEffects.includes('read')
  );
}

function makeAttemptSignal(
  parent: AbortSignal | undefined,
  timeoutMs: number,
): { readonly signal: AbortSignal; readonly timedOut: () => boolean; readonly close: () => void } {
  const controller = new AbortController();
  let timedOut = false;
  const timeout = setTimeout(() => {
    timedOut = true;
    controller.abort(new DOMException('request timed out', 'TimeoutError'));
  }, timeoutMs);
  const onAbort = (): void =>
    controller.abort(parent?.reason ?? new DOMException('aborted', 'AbortError'));
  if (parent?.aborted) onAbort();
  else parent?.addEventListener('abort', onAbort, { once: true });
  return {
    signal: controller.signal,
    timedOut: () => timedOut,
    close: () => {
      clearTimeout(timeout);
      parent?.removeEventListener('abort', onAbort);
    },
  };
}

function headersForRequest(input: RequestHeaders | undefined, secret?: string): Headers {
  const headers = new Headers();
  if (input !== undefined) {
    const entries =
      input instanceof Headers
        ? [...input.entries()]
        : Array.isArray(input)
          ? input
          : Object.entries(input);
    for (const [name, value] of entries) {
      const normalized = name.toLowerCase();
      if (FORBIDDEN_REQUEST_HEADERS.has(normalized) || normalized.startsWith('x-forwarded-')) {
        throw validationError(`request header ${name} is not caller-controlled`);
      }
      headers.set(name, value);
    }
  }
  if (secret !== undefined) headers.set('authorization', `Bearer ${secret}`);
  return headers;
}

async function cancelResponse(response: Response): Promise<void> {
  try {
    await response.body?.cancel();
  } catch {
    return;
  }
}

async function readBoundedBody(
  response: Response,
  maxBytes: number,
  signal: AbortSignal,
): Promise<Uint8Array> {
  if (response.status === 204) return new Uint8Array();
  const contentLength = response.headers.get('content-length');
  if (contentLength !== null) {
    const parsed = Number(contentLength);
    if (!Number.isSafeInteger(parsed) || parsed < 0 || parsed > maxBytes) {
      await cancelResponse(response);
      throw upstreamError(
        'upstream response exceeded the configured size limit',
        false,
        response.status,
      );
    }
  }
  if (response.body === null) return new Uint8Array();
  const reader = response.body.getReader() as {
    read(): Promise<{ readonly done: boolean; readonly value?: Uint8Array }>;
    cancel(): Promise<void>;
    releaseLock(): void;
  };
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      if (signal.aborted) throw abortReason(signal);
      let next: { readonly done: boolean; readonly value?: Uint8Array };
      try {
        next = await awaitWithAbort(reader.read(), signal);
      } catch (error) {
        await reader.cancel().catch(() => undefined);
        throw error;
      }
      if (next.done) break;
      if (next.value === undefined) {
        throw upstreamError('upstream response stream was malformed', false, response.status);
      }
      const chunk = next.value;
      total += chunk.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw upstreamError(
          'upstream response exceeded the configured size limit',
          false,
          response.status,
        );
      }
      chunks.push(chunk);
    }
  } finally {
    reader.releaseLock();
  }
  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

function responseValue(
  response: Response,
  body: Uint8Array,
  attempts: number,
  url: URL,
): BoundedHttpResponse {
  return {
    status: response.status,
    statusText: response.statusText,
    headers: new Headers(response.headers),
    url: url.toString(),
    body,
    attempts,
    text: () => new TextDecoder().decode(body),
    json: () => JSON.parse(new TextDecoder().decode(body)) as unknown,
  };
}

export class SafeHttpTransport {
  readonly #account: AccountConfig;
  readonly #credentials: CredentialProvider;
  readonly #fetch: FetchImplementation;
  readonly #hostPolicy: HostPolicy;
  readonly #maxResponseBytes: number;
  readonly #defaultTimeoutMs: number;
  readonly #rateLimiter: ConservativeRateLimiter;
  readonly #accountLock: AccountLockLike;
  readonly #now: () => number;
  readonly #sleep: (milliseconds: number, signal?: AbortSignal) => Promise<void>;

  constructor(options: SafeHttpTransportOptions) {
    this.#account = AccountConfigSchema.parse(options.account);
    assertAccountLockBinding(this.#account.identity.accountId, options.accountLock);
    this.#credentials = options.credentials;
    this.#fetch = options.fetch ?? fetch;
    this.#hostPolicy = immutableHostPolicy(
      options.hostPolicy ??
        createHostPolicy(this.#account, options.serviceOrigin ?? 'account-subdomain'),
    );
    this.#maxResponseBytes = options.maxResponseBytes ?? 4 * 1024 * 1024;
    this.#defaultTimeoutMs = options.defaultTimeoutMs ?? 30_000;
    this.#now = options.now ?? Date.now;
    this.#sleep = options.sleep ?? defaultSleep;
    if (!Number.isSafeInteger(this.#maxResponseBytes) || this.#maxResponseBytes <= 0) {
      throw validationError('maximum response size must be a positive safe integer');
    }
    if (!Number.isSafeInteger(this.#defaultTimeoutMs) || this.#defaultTimeoutMs <= 0) {
      throw validationError('default timeout must be a positive safe integer');
    }
    this.#rateLimiter =
      options.rateLimiter ?? new ConservativeRateLimiter({ now: this.#now, sleep: this.#sleep });
    this.#accountLock =
      options.accountLock ??
      new AccountFileLock(this.#account.identity.accountId, {
        directory:
          options.lockDirectory ??
          process.env['AMOCRM_LOCK_DIRECTORY'] ??
          DEFAULT_ACCOUNT_LOCK_DIRECTORY,
        ...(options.lockLeaseDurationMs === undefined
          ? {}
          : { leaseDurationMs: options.lockLeaseDurationMs }),
        ...(options.lockHeartbeatIntervalMs === undefined
          ? {}
          : { heartbeatIntervalMs: options.lockHeartbeatIntervalMs }),
        ...(options.lockTransactionTimeoutMs === undefined
          ? {}
          : { transactionTimeoutMs: options.lockTransactionTimeoutMs }),
        now: this.#now,
        sleep: this.#sleep,
      });
    const configuredBinding = this.#account.origins.find(
      (origin) => origin.serviceOrigin === this.#hostPolicy.serviceOrigin,
    );
    if (
      configuredBinding === undefined ||
      configuredBinding.credentialAudience !== this.#hostPolicy.credentialAudience ||
      new URL(configuredBinding.baseUrl).origin !== new URL(this.#hostPolicy.allowedBaseUrl).origin
    ) {
      throw validationError(
        'transport host policy does not match the immutable account configuration',
      );
    }
  }

  get accountId(): string {
    return this.#account.identity.accountId;
  }

  get hostPolicy(): HostPolicy {
    return this.#hostPolicy;
  }

  async request(
    request: TransportRequest,
    observer?: TransportDispatchObserver,
  ): Promise<BoundedHttpResponse> {
    const safeRequest: TransportRequest = {
      ...request,
      method: CallableHttpMethodSchema.parse(request.method),
      effect: RiskEffectSchema.parse(request.effect),
    };
    const parsedPolicy = RetryPolicySchema.parse(
      safeRequest.retryPolicy ?? {
        mode: 'none',
        maxAttempts: 1,
        totalDeadlineMs: this.#defaultTimeoutMs,
        baseDelayMs: 0,
        maxDelayMs: this.#defaultTimeoutMs,
        retryableMethods: ['GET'],
        retryableEffects: ['read'],
        retryableStatusCodes: [408, 429, 500, 502, 503, 504],
        honorRetryAfter: true,
      },
    );
    operationUrl(this.#hostPolicy, safeRequest.path, safeRequest.query);
    headersForRequest(safeRequest.headers, 'validation-placeholder');
    if (
      safeRequest.timeoutMs !== undefined &&
      (!Number.isSafeInteger(safeRequest.timeoutMs) || safeRequest.timeoutMs <= 0)
    ) {
      throw validationError('request timeout must be a positive safe integer');
    }
    if (
      safeRequest.accountId !== undefined &&
      safeRequest.accountId !== this.#account.identity.accountId
    ) {
      throw validationError('request account ID does not match the immutable account binding');
    }
    const mutation = isMutation(safeRequest.method, safeRequest.effect);
    const durationMs = Math.min(
      parsedPolicy.totalDeadlineMs,
      safeRequest.timeoutMs ?? parsedPolicy.totalDeadlineMs,
    );
    const deadline = this.#now() + durationMs;
    const deadlineSignal = makeAttemptSignal(safeRequest.signal, durationMs);
    const operationController = new AbortController();
    const forwardDeadline = (): void => {
      operationController.abort(
        deadlineSignal.signal.reason ?? new DOMException('aborted', 'AbortError'),
      );
    };
    if (deadlineSignal.signal.aborted) forwardDeadline();
    else deadlineSignal.signal.addEventListener('abort', forwardDeadline, { once: true });
    let lease: AccountLockLease | undefined;
    let heartbeatStop: AbortController | undefined;
    let heartbeatDone: Promise<void> = Promise.resolve();
    const dispatchState: DispatchState = { value: false };
    let primaryError: unknown;
    let cleanupError: unknown;
    let result: BoundedHttpResponse | undefined;
    try {
      try {
        lease = await this.#accountLock.acquire(deadlineSignal.signal);
        if (lease.accountId !== undefined && lease.accountId !== this.#account.identity.accountId) {
          throw validationError('account lock lease does not match the immutable account binding');
        }
        heartbeatStop = new AbortController();
        heartbeatDone = this.heartbeatLoop(lease, heartbeatStop.signal, operationController);
        const reserveDispatch = lease.reserveDispatch
          ? (signal: AbortSignal): Promise<void> =>
              lease?.reserveDispatch?.(this.#rateLimiter.intervalMs, signal) ?? Promise.resolve()
          : (signal: AbortSignal): Promise<void> => this.#rateLimiter.acquire(signal);
        result = await this.execute(
          safeRequest,
          parsedPolicy,
          mutation,
          deadline,
          operationController.signal,
          reserveDispatch,
          dispatchState,
          observer,
        );
      } catch (error) {
        primaryError =
          error instanceof TransportError && ['TIMEOUT', 'UNKNOWN_OUTCOME'].includes(error.code)
            ? error
            : safeRequest.signal?.aborted
              ? abortReason(safeRequest.signal)
              : deadlineSignal.timedOut()
                ? timeoutError('request deadline exceeded', false)
                : error;
      }
    } finally {
      heartbeatStop?.abort();
      await heartbeatDone.catch(() => undefined);
      try {
        if (!dispatchState.value) await lease?.cancelReservation?.();
      } catch (error) {
        cleanupError = error;
      }
      try {
        await lease?.release();
      } catch (error) {
        cleanupError ??= error;
      }
      deadlineSignal.signal.removeEventListener('abort', forwardDeadline);
      deadlineSignal.close();
    }
    if (primaryError !== undefined) throw asError(primaryError);
    if (cleanupError !== undefined) throw asError(cleanupError);
    if (result === undefined) throw new Error('transport completed without a result');
    return result;
  }

  private async heartbeatLoop(
    lease: AccountLockLease,
    signal: AbortSignal,
    operationController: AbortController,
  ): Promise<void> {
    if (lease.heartbeat === undefined || lease.heartbeatIntervalMs === undefined) return;
    while (!signal.aborted) {
      try {
        await heartbeatSleep(lease.heartbeatIntervalMs, signal);
        if (signal.aborted) return;
        await lease.heartbeat(signal);
      } catch (error) {
        if (!signal.aborted) {
          operationController.abort(error instanceof Error ? error : new AccountLockLostError());
        }
        return;
      }
    }
  }

  private async execute(
    request: TransportRequest,
    policy: RetryPolicy,
    mutation: boolean,
    deadline: number,
    parentSignal: AbortSignal,
    reserveDispatch: (signal: AbortSignal) => Promise<void>,
    dispatchState: DispatchState,
    observer: TransportDispatchObserver | undefined,
  ): Promise<BoundedHttpResponse> {
    const canRetry = safeRetry(policy, request);
    let lastStatus: number | undefined;
    for (let attempt = 1; attempt <= policy.maxAttempts; attempt += 1) {
      const remaining = remainingMilliseconds(deadline, this.#now);
      if (remaining <= 0)
        throw timeoutError('request deadline exceeded', mutation && dispatchState.value);
      const attemptTimeout = Math.min(request.timeoutMs ?? this.#defaultTimeoutMs, remaining);
      const attemptSignal = makeAttemptSignal(parentSignal, attemptTimeout);
      try {
        const fetched = await this.fetchWithRedirects(
          request,
          attemptSignal.signal,
          () => {
            if (!dispatchState.value) {
              dispatchState.value = true;
              observer?.onDispatch();
            }
          },
          reserveDispatch,
        );
        lastStatus = fetched.response.status;
        if (
          canRetry &&
          attempt < policy.maxAttempts &&
          policy.retryableStatusCodes.includes(fetched.response.status)
        ) {
          await cancelResponse(fetched.response);
          const delay = retryDelay(policy, attempt, fetched.response, this.#now);
          if (delay > remainingMilliseconds(deadline, this.#now)) {
            throw new TransportError(
              'TIMEOUT',
              'request retry deadline exceeded',
              'safe',
              lastStatus,
            );
          }
          if (delay > 0) await this.#sleep(delay, parentSignal);
          continue;
        }
        const body = await readBoundedBody(
          fetched.response,
          this.#maxResponseBytes,
          attemptSignal.signal,
        );
        return responseValue(fetched.response, body, attempt, fetched.url);
      } catch (error) {
        if (request.signal?.aborted) {
          if (mutation && dispatchState.value)
            throw upstreamError('mutation dispatch outcome is unknown', true);
          throw abortReason(request.signal);
        }
        if (error instanceof TransportError && error.code === 'VALIDATION_ERROR') {
          if (mutation && dispatchState.value)
            throw upstreamError('mutation dispatch outcome is unknown', true);
          throw error;
        }
        if (error instanceof TransportError && error.code === 'AUTHENTICATION_ERROR') {
          if (mutation && dispatchState.value)
            throw upstreamError('mutation dispatch outcome is unknown', true);
          throw error;
        }
        if (
          error instanceof TransportError &&
          ['TIMEOUT', 'UNKNOWN_OUTCOME'].includes(error.code)
        ) {
          throw error;
        }
        if (parentSignal.aborted) {
          if (parentSignal.reason instanceof AccountLockLostError) {
            if (mutation && dispatchState.value)
              throw upstreamError('mutation dispatch outcome is unknown', true);
            throw parentSignal.reason;
          }
          throw timeoutError('request deadline exceeded', mutation && dispatchState.value);
        }
        if (attemptSignal.timedOut()) {
          if (
            canRetry &&
            attempt < policy.maxAttempts &&
            remainingMilliseconds(deadline, this.#now) > 0
          ) {
            const delay = Math.min(
              policy.maxDelayMs,
              policy.baseDelayMs * 2 ** Math.max(0, attempt - 1),
            );
            if (delay <= remainingMilliseconds(deadline, this.#now)) {
              if (delay > 0) await this.#sleep(delay, parentSignal);
              continue;
            }
          }
          throw timeoutError('request timed out', mutation && dispatchState.value);
        }
        if (error instanceof TransportError && error.code === 'UPSTREAM_FAILURE') {
          if (mutation && lastStatus !== undefined && lastStatus >= 200 && lastStatus < 300) {
            throw upstreamError('mutation response could not be read', true, lastStatus);
          }
          throw error;
        }
        if (
          canRetry &&
          attempt < policy.maxAttempts &&
          remainingMilliseconds(deadline, this.#now) > 0
        ) {
          const delay = Math.min(
            policy.maxDelayMs,
            policy.baseDelayMs * 2 ** Math.max(0, attempt - 1),
          );
          if (delay <= remainingMilliseconds(deadline, this.#now)) {
            await this.#sleep(delay, parentSignal);
            continue;
          }
        }
        if (isAbortError(error))
          throw timeoutError(
            'request was aborted by the transport',
            mutation && dispatchState.value,
          );
        throw upstreamError(
          'upstream request failed before a response was received',
          mutation && dispatchState.value,
        );
      } finally {
        attemptSignal.close();
      }
    }
    throw timeoutError('request retry deadline exceeded', mutation && dispatchState.value);
  }

  private async fetchWithRedirects(
    request: TransportRequest,
    signal: AbortSignal,
    markDispatched: () => void,
    reserveDispatch: (signal: AbortSignal) => Promise<void>,
  ): Promise<{ readonly response: Response; readonly url: URL }> {
    let url = operationUrl(this.#hostPolicy, request.path, request.query);
    const redirectPolicy = this.#hostPolicy.redirect;
    for (let hop = 0; ; hop += 1) {
      const forwardCredentials =
        hop === 0 || redirectPolicy.credentialForwarding === 'same-origin-only';
      let secret: string | undefined;
      if (forwardCredentials) {
        const credential = await awaitWithAbort(
          this.#credentials.getCredential(
            { audience: this.#hostPolicy.credentialAudience },
            { signal },
          ),
          signal,
        );
        if (credential === null) {
          throw new TransportError(
            'AUTHENTICATION_ERROR',
            'no credential is configured for the requested service audience',
            'never',
          );
        }
        const material = CredentialMaterialSchema.parse(credential);
        if (material.audience !== this.#hostPolicy.credentialAudience) {
          throw new TransportError(
            'AUTHENTICATION_ERROR',
            'credential audience does not match the configured service origin',
            'never',
          );
        }
        secret = material.secret;
      }
      const headers = headersForRequest(request.headers, secret);
      let response: Response;
      try {
        const init: RequestInit = {
          method: request.method,
          headers,
          redirect: redirectPolicy.mode === 'manual' ? 'manual' : 'error',
          signal,
        };
        if (request.body !== undefined && request.body !== null) {
          init.body = request.body instanceof Uint8Array ? Buffer.from(request.body) : request.body;
        }
        await reserveDispatch(signal);
        markDispatched();
        response = await awaitWithAbort(this.#fetch(url, init), signal);
      } catch (error) {
        if (isAbortError(error) || signal.aborted) throw error;
        throw error;
      }
      const location = response.headers.get('location');
      if (response.status < 300 || response.status >= 400 || location === null) {
        return { response, url };
      }
      await cancelResponse(response);
      if (redirectPolicy.mode === 'error' || hop >= redirectPolicy.maxHops) {
        throw validationError('upstream redirect was not permitted');
      }
      url = redirectUrl(this.#hostPolicy, url, location);
    }
  }
}

export function createSafeHttpTransport(options: SafeHttpTransportOptions): SafeHttpTransport {
  return new SafeHttpTransport(options);
}
