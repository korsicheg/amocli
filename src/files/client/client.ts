import { join } from 'node:path';
import {
  AccountConfigSchema,
  AccountIdSchema,
  HostPolicySchema,
  type AccountConfig,
  type CredentialProvider,
  type RetryPolicy,
  type RiskEffect,
} from '../../contracts/index.js';
import {
  AccountFileLock,
  AccountLockLostError,
  ConservativeRateLimiter,
  SafeHttpTransport,
  TransportError,
  type AccountLockLike,
  type AccountLockLease,
  type BoundedHttpResponse,
  type FetchImplementation,
  type RequestHeaders,
  type TransportBody,
  type SafeHttpTransportOptions,
} from '../../transport/index.js';
import { createFilesCredentialProvider } from './credentials.js';
import {
  validateFilesContinuationUrl,
  validateFilesOrigin,
  validateFilesUrl,
  urlAsTransportPath,
} from './origin.js';
import {
  allowedLocalRoot,
  assertSafeDownloadPlacement,
  closeSafeDownloadPath,
  commitOwnedTemporaryFile,
  createOwnedTemporaryFile,
  openSafeSourceFile,
  prepareDownloadPath,
  readFileParts,
  removeOwnedTemporaryFile,
  MAX_FILE_TRANSFER_BYTES,
  sourceFileName,
  validateContentType,
  validateFileName,
  validatePartSize,
  writeAll,
  type OwnedTemporaryFile,
} from './stream.js';

const DEFAULT_ACCOUNT_LOCK_DIRECTORY = join(process.cwd(), '.tmp', 'amocli-locks');

export interface FilesRequest {
  readonly method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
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

export interface FilesClientOptions {
  readonly account: AccountConfig;
  readonly credentials: CredentialProvider;
  readonly driveUrl: unknown;
  readonly fetch?: FetchImplementation;
  readonly allowedLocalRoot?: string;
  readonly maxResponseBytes?: number;
  readonly maxPartSize?: number;
  readonly maxUploadBytes?: number;
  readonly maxDownloadBytes?: number;
  readonly defaultTimeoutMs?: number;
  readonly maxRedirectHops?: number;
  readonly accountLock?: AccountLockLike;
  readonly rateLimiter?: ConservativeRateLimiter;
  readonly lockDirectory?: string;
  readonly lockLeaseDurationMs?: number;
  readonly lockHeartbeatIntervalMs?: number;
  readonly lockTransactionTimeoutMs?: number;
}

export interface FilesUploadSession {
  readonly uploadUrl: string;
  readonly maxPartSize: number;
  readonly value: unknown;
  readonly response: BoundedHttpResponse;
}

export interface UploadSessionRequest {
  readonly fileName: string;
  readonly fileSize: number;
  readonly contentType?: string;
  readonly withPreview?: boolean;
  readonly fileUuid?: string;
  readonly signal?: AbortSignal;
}

export interface UploadFileRequest {
  readonly sourcePath: unknown;
  readonly name?: unknown;
  readonly contentType?: unknown;
  readonly withPreview?: boolean;
  readonly fileUuid?: string;
  readonly allowedLocalRoot?: string;
  readonly maxBytes?: number;
  readonly signal?: AbortSignal;
}

export interface FilesUploadResult {
  readonly value: unknown;
  readonly response: BoundedHttpResponse;
  readonly bytesUploaded: number;
  readonly parts: number;
  readonly finalUrl: string;
}

export interface DownloadFileRequest {
  readonly url: unknown;
  readonly destinationPath: unknown;
  readonly allowedLocalRoot?: string;
  readonly maxBytes?: number;
  readonly signal?: AbortSignal;
  readonly timeoutMs?: number;
}

export interface FilesDownloadResult {
  readonly destinationPath: string;
  readonly bytesDownloaded: number;
  readonly url: string;
}

export const MAX_BUFFERED_DOWNLOAD_BYTES = 64 * 1024 * 1024;

export interface FilesBytesResult {
  readonly bytes: Uint8Array;
  readonly url: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function abortReason(signal: AbortSignal | undefined): Error {
  return signal?.reason instanceof Error
    ? signal.reason
    : new DOMException('aborted', 'AbortError');
}

function asError(value: unknown): Error {
  return value instanceof Error ? value : new Error('Files transport operation failed');
}

function assertAccountLockBinding(
  accountId: string,
  accountLock: AccountLockLike | undefined,
): void {
  if (accountLock === undefined || accountLock.accountId === undefined) return;
  const parsed = AccountIdSchema.safeParse(accountLock.accountId);
  if (!parsed.success || parsed.data !== accountId) {
    throw new TransportError(
      'VALIDATION_ERROR',
      'Files account lock does not match the immutable account binding',
      'never',
    );
  }
}

function throwIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) throw abortReason(signal);
}

function jsonValue(response: BoundedHttpResponse, message: string): unknown {
  if (response.body.byteLength === 0)
    throw new TransportError('UPSTREAM_FAILURE', message, 'never', response.status);
  try {
    return response.json();
  } catch {
    throw new TransportError('UPSTREAM_FAILURE', message, 'never', response.status);
  }
}

function assertSuccess(response: BoundedHttpResponse, operation: string): void {
  if (response.status >= 200 && response.status < 300) return;
  const status = response.status;
  if (status === 401) {
    throw new TransportError(
      'AUTHENTICATION_ERROR',
      `${operation} failed authentication with upstream status ${status}`,
      'never',
      status,
    );
  }
  if (status === 402) {
    throw new TransportError(
      'FEATURE_UNAVAILABLE',
      `${operation} is unavailable with upstream status ${status}`,
      'never',
      status,
    );
  }
  if (status === 403) {
    throw new TransportError(
      'AUTHENTICATION_ERROR',
      `${operation} was not permitted with upstream status ${status}`,
      'never',
      status,
    );
  }
  throw new TransportError(
    'UPSTREAM_FAILURE',
    `${operation} failed with upstream status ${status}`,
    'never',
    status,
  );
}

function assertExpectedSuccess(
  response: BoundedHttpResponse,
  operation: string,
  expectedStatuses: readonly number[],
): void {
  if (expectedStatuses.includes(response.status)) return;
  if (response.status >= 200 && response.status < 300) {
    throw new TransportError(
      'UNKNOWN_OUTCOME',
      `${operation} returned an unsupported success status ${response.status}`,
      'after-reconciliation',
      response.status,
    );
  }
  assertSuccess(response, operation);
}

function parseMaxPartSize(value: unknown): number {
  return validatePartSize(value, 'upstream max_part_size');
}

function unknownUploadOutcome(response: BoundedHttpResponse, message: string): TransportError {
  return new TransportError('UNKNOWN_OUTCOME', message, 'after-reconciliation', response.status);
}

function parsePostDispatchJson(response: BoundedHttpResponse, operation: string): unknown {
  if (response.body.byteLength === 0)
    throw unknownUploadOutcome(response, `${operation} returned no JSON body`);
  try {
    return response.json();
  } catch {
    throw unknownUploadOutcome(response, `${operation} returned invalid JSON`);
  }
}

function parseUploadResponse(response: BoundedHttpResponse): Record<string, unknown> {
  assertExpectedSuccess(response, 'Files upload part', [200]);
  const value = parsePostDispatchJson(response, 'Files upload part');
  if (!isRecord(value))
    throw unknownUploadOutcome(response, 'Files upload response was not an object');
  return value;
}

function validateCompletedFile(
  value: Record<string, unknown>,
  response: BoundedHttpResponse,
): Record<string, unknown> {
  if (!isRecord(value))
    throw unknownUploadOutcome(response, 'Files upload completion was not an object');
  try {
    safeTextValue(value['uuid']);
    safeTextValue(value['version_uuid']);
  } catch {
    throw unknownUploadOutcome(
      response,
      'Files upload completion did not contain a valid UUID/version identity',
    );
  }
  return value;
}

function boundedLimit(value: number | undefined, configured: number, label: string): number {
  const limit = value ?? configured;
  if (!Number.isSafeInteger(limit) || limit <= 0 || limit > configured) {
    throw new TransportError('VALIDATION_ERROR', `${label} is invalid`, 'never');
  }
  return limit;
}

function requestTimeout(value: number | undefined, configured: number): number {
  const timeout = value ?? configured;
  if (!Number.isSafeInteger(timeout) || timeout <= 0) {
    throw new TransportError('VALIDATION_ERROR', 'Files timeout is invalid', 'never');
  }
  return timeout;
}

function parseContentLength(value: string | null, maxBytes: number): number | null {
  if (value === null) return null;
  if (!/^\d+$/u.test(value))
    throw new TransportError('UPSTREAM_FAILURE', 'upstream content-length is invalid', 'never');
  const length = Number(value);
  if (!Number.isSafeInteger(length) || length > maxBytes) {
    throw new TransportError(
      'UPSTREAM_FAILURE',
      'download exceeds the configured size limit',
      'never',
    );
  }
  return length;
}

function makeStreamingSignal(
  parent: AbortSignal | undefined,
  timeoutMs: number,
): { readonly signal: AbortSignal; readonly close: () => void; readonly timedOut: () => boolean } {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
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
      clearTimeout(timer);
      parent?.removeEventListener('abort', onAbort);
    },
  };
}

async function cancelResponse(response: Response | undefined): Promise<void> {
  try {
    await response?.body?.cancel();
  } catch {
    return;
  }
}

async function awaitWithAbort<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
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
        reject(error instanceof Error ? error : new Error('Files stream operation failed'));
      },
    );
  });
}

function heartbeatSleep(milliseconds: number, signal: AbortSignal): Promise<void> {
  if (milliseconds <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, milliseconds);
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(abortReason(signal));
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

async function heartbeatLoop(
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

function hasControlCharacter(value: string): boolean {
  return [...value].some((character) => {
    const codePoint = character.codePointAt(0);
    return codePoint !== undefined && (codePoint <= 0x1f || codePoint === 0x7f);
  });
}

function safeTextValue(value: unknown): string {
  if (typeof value !== 'string' || value.length === 0 || hasControlCharacter(value)) {
    throw new TransportError('VALIDATION_ERROR', 'Files text value is invalid', 'never');
  }
  return value;
}

export function extractDriveUrl(value: unknown): string {
  if (isRecord(value) && typeof value['drive_url'] === 'string') return value['drive_url'];
  if (
    isRecord(value) &&
    isRecord(value['value']) &&
    typeof value['value']['drive_url'] === 'string'
  ) {
    return value['value']['drive_url'];
  }
  throw new TransportError(
    'UPSTREAM_FAILURE',
    'account response did not contain drive_url',
    'never',
  );
}

function assertDiscoveryTransport(account: AccountConfig, crmTransport: SafeHttpTransport): void {
  const parsedAccount = AccountConfigSchema.parse(account);
  const accountId = AccountIdSchema.safeParse(crmTransport.accountId);
  if (!accountId.success) {
    throw new TransportError(
      'VALIDATION_ERROR',
      'account discovery transport has no valid account binding',
      'never',
    );
  }
  if (accountId.data !== parsedAccount.identity.accountId) {
    throw new TransportError(
      'VALIDATION_ERROR',
      'account discovery transport has the wrong account binding',
      'never',
    );
  }
  const policy = HostPolicySchema.safeParse(crmTransport.hostPolicy);
  if (!policy.success) {
    throw new TransportError(
      'VALIDATION_ERROR',
      'account discovery transport has no valid host policy',
      'never',
    );
  }
  const crmOrigin = parsedAccount.origins.find(
    (origin) => origin.serviceOrigin === 'account-subdomain',
  );
  if (
    crmOrigin === undefined ||
    policy.data.serviceOrigin !== 'account-subdomain' ||
    policy.data.credentialAudience !== 'crm-service' ||
    new URL(policy.data.allowedBaseUrl).origin !== new URL(crmOrigin.baseUrl).origin
  ) {
    throw new TransportError(
      'VALIDATION_ERROR',
      'account discovery transport is not bound to the configured CRM origin',
      'never',
    );
  }
}

function accountIdFromDiscovery(value: unknown): string {
  if (!isRecord(value)) {
    throw new TransportError(
      'UPSTREAM_FAILURE',
      'account discovery response was not an object',
      'never',
    );
  }
  const raw = value['id'];
  const candidate =
    typeof raw === 'number' && Number.isSafeInteger(raw) && raw > 0
      ? String(raw)
      : typeof raw === 'string'
        ? raw
        : null;
  const parsed = candidate === null ? null : AccountIdSchema.safeParse(candidate);
  if (parsed === null || !parsed.success) {
    throw new TransportError(
      'UPSTREAM_FAILURE',
      'account discovery returned an invalid account ID',
      'never',
    );
  }
  return parsed.data;
}

export async function discoverDriveUrl(
  crmTransport: SafeHttpTransport,
  options: { readonly account: AccountConfig; readonly signal?: AbortSignal },
): Promise<string> {
  const account = AccountConfigSchema.parse(options.account);
  assertDiscoveryTransport(account, crmTransport);
  const response = await crmTransport.request({
    method: 'GET',
    path: '/api/v4/account',
    query: new URLSearchParams([['with', 'drive_url']]),
    effect: 'read',
    headers: { accept: 'application/json' },
    ...(options.signal === undefined ? {} : { signal: options.signal }),
  });
  assertSuccess(response, 'account drive discovery');
  const value = jsonValue(response, 'account drive discovery response was not valid JSON');
  if (accountIdFromDiscovery(value) !== account.identity.accountId) {
    throw new TransportError(
      'VALIDATION_ERROR',
      'account discovery response changed the immutable account binding',
      'never',
    );
  }
  return validateFilesOrigin(extractDriveUrl(value), account);
}

export async function createFilesServiceClientFromAccount(
  options: Omit<FilesClientOptions, 'driveUrl'> & {
    readonly accountTransport: SafeHttpTransport;
    readonly signal?: AbortSignal;
  },
): Promise<FilesServiceClient> {
  const driveUrl = await discoverDriveUrl(options.accountTransport, {
    account: options.account,
    ...(options.signal === undefined ? {} : { signal: options.signal }),
  });
  return createFilesServiceClient({ ...options, driveUrl });
}

export class FilesServiceClient {
  readonly #account: AccountConfig;
  readonly #driveOrigin: string;
  readonly #transport: SafeHttpTransport;
  readonly #filesCredentials: CredentialProvider;
  readonly #fetch: FetchImplementation;
  readonly #allowedLocalRoot: string | undefined;
  readonly #maxPartSize: number;
  readonly #maxUploadBytes: number;
  readonly #maxDownloadBytes: number;
  readonly #defaultTimeoutMs: number;
  readonly #maxRedirectHops: number;
  readonly #streamAccountLock: AccountLockLike;
  readonly #streamRateLimiter: ConservativeRateLimiter;

  constructor(options: FilesClientOptions) {
    this.#account = AccountConfigSchema.parse(options.account);
    assertAccountLockBinding(this.#account.identity.accountId, options.accountLock);
    this.#driveOrigin = validateFilesOrigin(options.driveUrl, this.#account);
    const configuredDrive = options.account.origins.find(
      (origin) => origin.serviceOrigin === 'drive-subdomain',
    );
    if (
      configuredDrive !== undefined &&
      new URL(configuredDrive.baseUrl).origin !== this.#driveOrigin
    ) {
      throw new TransportError(
        'VALIDATION_ERROR',
        'discovered drive origin changed from its binding',
        'never',
      );
    }
    this.#filesCredentials = createFilesCredentialProvider(options.credentials);
    this.#fetch = options.fetch ?? fetch;
    this.#maxPartSize = validatePartSize(
      options.maxPartSize ?? 8 * 1024 * 1024,
      'maximum part size',
    );
    this.#maxUploadBytes = options.maxUploadBytes ?? 1024 * 1024 * 1024;
    this.#maxDownloadBytes = options.maxDownloadBytes ?? 1024 * 1024 * 1024;
    this.#defaultTimeoutMs = options.defaultTimeoutMs ?? 30_000;
    this.#maxRedirectHops = options.maxRedirectHops ?? 3;
    if (
      !Number.isSafeInteger(this.#maxUploadBytes) ||
      this.#maxUploadBytes <= 0 ||
      this.#maxUploadBytes > MAX_FILE_TRANSFER_BYTES
    ) {
      throw new TransportError('VALIDATION_ERROR', 'maximum upload size is invalid', 'never');
    }
    if (
      !Number.isSafeInteger(this.#maxDownloadBytes) ||
      this.#maxDownloadBytes <= 0 ||
      this.#maxDownloadBytes > MAX_FILE_TRANSFER_BYTES
    ) {
      throw new TransportError('VALIDATION_ERROR', 'maximum download size is invalid', 'never');
    }
    if (!Number.isSafeInteger(this.#defaultTimeoutMs) || this.#defaultTimeoutMs <= 0) {
      throw new TransportError('VALIDATION_ERROR', 'Files timeout must be positive', 'never');
    }
    if (
      !Number.isSafeInteger(this.#maxRedirectHops) ||
      this.#maxRedirectHops < 0 ||
      this.#maxRedirectHops > 5
    ) {
      throw new TransportError('VALIDATION_ERROR', 'Files redirect limit is invalid', 'never');
    }

    const lockDirectory =
      options.lockDirectory ??
      process.env['AMOCRM_LOCK_DIRECTORY'] ??
      DEFAULT_ACCOUNT_LOCK_DIRECTORY;
    this.#streamRateLimiter = options.rateLimiter ?? new ConservativeRateLimiter();
    this.#streamAccountLock =
      options.accountLock ??
      new AccountFileLock(options.account.identity.accountId, {
        directory: lockDirectory,
        ...(options.lockLeaseDurationMs === undefined
          ? {}
          : { leaseDurationMs: options.lockLeaseDurationMs }),
        ...(options.lockHeartbeatIntervalMs === undefined
          ? {}
          : { heartbeatIntervalMs: options.lockHeartbeatIntervalMs }),
        ...(options.lockTransactionTimeoutMs === undefined
          ? {}
          : { transactionTimeoutMs: options.lockTransactionTimeoutMs }),
      });

    const filesAccount = {
      identity: options.account.identity,
      origins: [
        ...options.account.origins.filter((origin) => origin.serviceOrigin !== 'drive-subdomain'),
        {
          serviceOrigin: 'drive-subdomain' as const,
          credentialAudience: 'files-service' as const,
          baseUrl: `${this.#driveOrigin}/`,
        },
      ],
    } satisfies AccountConfig;
    const transportOptions: SafeHttpTransportOptions = {
      account: filesAccount,
      credentials: this.#filesCredentials,
      ...(options.fetch === undefined ? {} : { fetch: options.fetch }),
      serviceOrigin: 'drive-subdomain',
      accountLock: this.#streamAccountLock,
      rateLimiter: this.#streamRateLimiter,
      ...(options.maxResponseBytes === undefined
        ? {}
        : { maxResponseBytes: options.maxResponseBytes }),
      ...(options.defaultTimeoutMs === undefined
        ? {}
        : { defaultTimeoutMs: options.defaultTimeoutMs }),
      ...(options.lockDirectory === undefined ? {} : { lockDirectory: options.lockDirectory }),
      ...(options.lockLeaseDurationMs === undefined
        ? {}
        : { lockLeaseDurationMs: options.lockLeaseDurationMs }),
      ...(options.lockHeartbeatIntervalMs === undefined
        ? {}
        : { lockHeartbeatIntervalMs: options.lockHeartbeatIntervalMs }),
      ...(options.lockTransactionTimeoutMs === undefined
        ? {}
        : { lockTransactionTimeoutMs: options.lockTransactionTimeoutMs }),
    };
    this.#transport = new SafeHttpTransport(transportOptions);
    if (this.#transport.accountId !== options.account.identity.accountId) {
      throw new TransportError(
        'VALIDATION_ERROR',
        'Files transport account binding is invalid',
        'never',
      );
    }
    if (
      this.#transport.hostPolicy.serviceOrigin !== 'drive-subdomain' ||
      new URL(this.#transport.hostPolicy.allowedBaseUrl).origin !== this.#driveOrigin
    ) {
      throw new TransportError(
        'VALIDATION_ERROR',
        'Files transport origin binding is invalid',
        'never',
      );
    }
    this.#allowedLocalRoot = options.allowedLocalRoot;
  }

  get accountId(): string {
    return this.#account.identity.accountId;
  }

  get driveOrigin(): string {
    return this.#driveOrigin;
  }

  get transport(): SafeHttpTransport {
    return this.#transport;
  }

  get credentialProvider(): CredentialProvider {
    return this.#filesCredentials;
  }

  request(request: FilesRequest): Promise<BoundedHttpResponse> {
    return this.#transport.request({ ...request, accountId: this.accountId });
  }

  async createUploadSession(input: UploadSessionRequest): Promise<FilesUploadSession> {
    throwIfAborted(input.signal);
    const body: Record<string, unknown> = {
      file_name: validateFileName(input.fileName),
      file_size: input.fileSize,
    };
    if (input.contentType !== undefined)
      body['content_type'] = validateContentType(input.contentType);
    if (
      !Number.isSafeInteger(input.fileSize) ||
      input.fileSize < 0 ||
      input.fileSize > this.#maxUploadBytes
    ) {
      throw new TransportError(
        'VALIDATION_ERROR',
        'file size exceeds the configured upload limit',
        'never',
      );
    }
    if (input.withPreview !== undefined) {
      if (typeof input.withPreview !== 'boolean') {
        throw new TransportError('VALIDATION_ERROR', 'with_preview must be boolean', 'never');
      }
      body['with_preview'] = input.withPreview;
    }
    if (input.fileUuid !== undefined) body['file_uuid'] = safeTextValue(input.fileUuid);
    const response = await this.request({
      method: 'POST',
      path: '/v1.0/sessions',
      effect: 'create-or-action',
      headers: { accept: 'application/json', 'content-type': 'application/json' },
      body: JSON.stringify(body),
      ...(input.signal === undefined ? {} : { signal: input.signal }),
    });
    assertExpectedSuccess(response, 'Files upload session creation', [200]);
    const value = parsePostDispatchJson(response, 'Files upload session');
    if (!isRecord(value) || typeof value['upload_url'] !== 'string') {
      throw unknownUploadOutcome(response, 'Files upload session did not contain upload_url');
    }
    let uploadUrl: string;
    let maxPartSize: number;
    try {
      uploadUrl = validateFilesUrl(value['upload_url'], this.#driveOrigin).toString();
      maxPartSize = parseMaxPartSize(value['max_part_size']);
    } catch {
      throw unknownUploadOutcome(response, 'Files upload session response was invalid');
    }
    return Object.freeze({ uploadUrl, maxPartSize, value, response });
  }

  async uploadFile(input: UploadFileRequest): Promise<FilesUploadResult> {
    throwIfAborted(input.signal);
    const maxBytes = boundedLimit(input.maxBytes, this.#maxUploadBytes, 'upload size limit');
    const root = await allowedLocalRoot(input.allowedLocalRoot ?? this.#allowedLocalRoot);
    const source = await openSafeSourceFile(input.sourcePath, root);
    try {
      if (source.size > maxBytes) {
        throw new TransportError(
          'VALIDATION_ERROR',
          'source file exceeds the configured upload limit',
          'never',
        );
      }
      const fileName =
        input.name === undefined ? sourceFileName(source.path) : validateFileName(input.name);
      const contentType =
        input.contentType === undefined
          ? 'application/octet-stream'
          : validateContentType(input.contentType);
      const session = await this.createUploadSession({
        fileName,
        fileSize: source.size,
        contentType,
        ...(input.withPreview === undefined ? {} : { withPreview: input.withPreview }),
        ...(input.fileUuid === undefined ? {} : { fileUuid: input.fileUuid }),
        ...(input.signal === undefined ? {} : { signal: input.signal }),
      });
      const partSize = Math.min(session.maxPartSize, this.#maxPartSize);
      const iterator = readFileParts(source.handle, source.size, partSize, input.signal);
      let nextPart = await iterator.next();
      let uploadUrl = session.uploadUrl;
      let bytesUploaded = 0;
      let parts = 0;
      let finalResponse: BoundedHttpResponse | undefined;
      let finalValue: unknown;

      while (true) {
        throwIfAborted(input.signal);
        if (nextPart.done) {
          throw new TransportError(
            'UNKNOWN_OUTCOME',
            'Files upload requested an unsupported continuation after the final part',
            'after-reconciliation',
          );
        }
        const part = nextPart.value;
        nextPart = await iterator.next();
        if (part.byteLength > partSize || part.byteLength > this.#maxPartSize) {
          throw new TransportError(
            'VALIDATION_ERROR',
            'upload part exceeded its configured bound',
            'never',
          );
        }
        parts += 1;
        if (parts > 1_000_000)
          throw new TransportError(
            'VALIDATION_ERROR',
            'upload part count exceeded its bound',
            'never',
          );
        bytesUploaded += part.byteLength;
        const response = await this.postUploadPart(uploadUrl, part, contentType, input.signal);
        const value = parseUploadResponse(response);
        finalResponse = response;
        finalValue = value;
        let nextUrl: URL | null;
        try {
          nextUrl = validateFilesContinuationUrl(value['next_url'], this.#driveOrigin);
        } catch {
          throw unknownUploadOutcome(response, 'Files upload continuation URL was invalid');
        }
        if (nextUrl === null) {
          finalValue = validateCompletedFile(value, response);
          if (!nextPart.done || bytesUploaded !== source.size) {
            throw new TransportError(
              'UNKNOWN_OUTCOME',
              'Files upload ended before all parts were accepted',
              'after-reconciliation',
            );
          }
          return {
            value: finalValue,
            response: finalResponse,
            bytesUploaded,
            parts,
            finalUrl: uploadUrl,
          };
        }
        uploadUrl = nextUrl.toString();
      }
    } finally {
      await source.handle.close().catch(() => undefined);
    }
  }

  async downloadToFile(input: DownloadFileRequest): Promise<FilesDownloadResult> {
    throwIfAborted(input.signal);
    const maxBytes = boundedLimit(input.maxBytes, this.#maxDownloadBytes, 'download size limit');
    const timeoutMs = requestTimeout(input.timeoutMs, this.#defaultTimeoutMs);
    validateFilesUrl(input.url, this.#driveOrigin);
    const safePath = await prepareDownloadPath(
      input.destinationPath,
      input.allowedLocalRoot ?? this.#allowedLocalRoot,
    );
    let temporary: OwnedTemporaryFile | undefined;
    let committed = false;
    let response: Response | undefined;
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
    const requestSignal = makeStreamingSignal(input.signal, timeoutMs);
    try {
      temporary = await createOwnedTemporaryFile(safePath);
      const temporaryFile = temporary;
      const fetched = await this.fetchStreaming(input.url, requestSignal.signal);
      response = fetched.response;
      assertStreamingSuccess(response, 'Files download');
      await assertSafeDownloadPlacement(safePath);
      const expectedLength = parseContentLength(response.headers.get('content-length'), maxBytes);
      let total = 0;
      if (response.body !== null) {
        reader = response.body.getReader();
        while (true) {
          throwIfAborted(input.signal);
          const next = await awaitWithAbort(reader.read(), requestSignal.signal);
          if (next.done) break;
          if (!(next.value instanceof Uint8Array))
            throw new TransportError(
              'UPSTREAM_FAILURE',
              'Files download stream was malformed',
              'never',
            );
          total += next.value.byteLength;
          if (total > maxBytes) {
            await reader.cancel().catch(() => undefined);
            throw new TransportError(
              'UPSTREAM_FAILURE',
              'download exceeds the configured size limit',
              'never',
            );
          }
          await writeAll(temporaryFile.handle, next.value);
        }
        reader.releaseLock();
        reader = undefined;
      }
      if (expectedLength !== null && expectedLength !== total) {
        throw new TransportError(
          'UPSTREAM_FAILURE',
          'Files download content-length did not match the body',
          'never',
        );
      }
      await commitOwnedTemporaryFile(temporaryFile, safePath);
      committed = true;
      return {
        destinationPath: safePath.destinationPath,
        bytesDownloaded: total,
        url: fetched.url.toString(),
      };
    } catch (error) {
      await reader?.cancel().catch(() => undefined);
      await cancelResponse(response);
      if (requestSignal.timedOut() && !(input.signal?.aborted ?? false)) {
        throw new TransportError('TIMEOUT', 'Files download timed out', 'safe');
      }
      throw error;
    } finally {
      requestSignal.close();
      await temporary?.handle.close().catch(() => undefined);
      if (!committed) await removeOwnedTemporaryFile(temporary);
      await closeSafeDownloadPath(safePath);
    }
  }

  async downloadBytes(input: {
    readonly url: unknown;
    readonly maxBytes?: number;
    readonly signal?: AbortSignal;
    readonly timeoutMs?: number;
  }): Promise<FilesBytesResult> {
    throwIfAborted(input.signal);
    const maxBytes = boundedLimit(
      input.maxBytes,
      Math.min(this.#maxDownloadBytes, MAX_BUFFERED_DOWNLOAD_BYTES),
      'buffered download size limit',
    );
    const timeoutMs = requestTimeout(input.timeoutMs, this.#defaultTimeoutMs);
    validateFilesUrl(input.url, this.#driveOrigin);
    const requestSignal = makeStreamingSignal(input.signal, timeoutMs);
    let response: Response | undefined;
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
    try {
      const fetched = await this.fetchStreaming(input.url, requestSignal.signal);
      response = fetched.response;
      assertStreamingSuccess(response, 'Files download');
      const expectedLength = parseContentLength(response.headers.get('content-length'), maxBytes);
      const chunks: Uint8Array[] = [];
      let total = 0;
      if (response.body !== null) {
        reader = response.body.getReader();
        while (true) {
          const next = await awaitWithAbort(reader.read(), requestSignal.signal);
          if (next.done) break;
          if (!(next.value instanceof Uint8Array))
            throw new TransportError(
              'UPSTREAM_FAILURE',
              'Files download stream was malformed',
              'never',
            );
          total += next.value.byteLength;
          if (total > maxBytes) {
            await reader.cancel().catch(() => undefined);
            throw new TransportError(
              'UPSTREAM_FAILURE',
              'download exceeds the configured size limit',
              'never',
            );
          }
          chunks.push(next.value);
        }
        reader.releaseLock();
        reader = undefined;
      }
      if (expectedLength !== null && expectedLength !== total)
        throw new TransportError(
          'UPSTREAM_FAILURE',
          'Files download content-length did not match the body',
          'never',
        );
      const bytes = new Uint8Array(total);
      let offset = 0;
      for (const chunk of chunks) {
        bytes.set(chunk, offset);
        offset += chunk.byteLength;
      }
      return { bytes, url: fetched.url.toString() };
    } catch (error) {
      if (requestSignal.timedOut() && !(input.signal?.aborted ?? false)) {
        throw new TransportError('TIMEOUT', 'Files download timed out', 'safe');
      }
      throw error;
    } finally {
      await reader?.cancel().catch(() => undefined);
      await cancelResponse(response);
      requestSignal.close();
    }
  }

  private async postUploadPart(
    url: string,
    part: Uint8Array,
    contentType: string,
    signal: AbortSignal | undefined,
  ): Promise<BoundedHttpResponse> {
    const validated = validateFilesUrl(url, this.#driveOrigin);
    const request = urlAsTransportPath(validated, this.#driveOrigin);
    return this.request({
      method: 'POST',
      ...request,
      effect: 'create-or-action',
      headers: { accept: 'application/json', 'content-type': contentType },
      body: part,
      ...(signal === undefined ? {} : { signal }),
    });
  }

  private async dispatchStreaming(
    url: URL,
    headers: Headers,
    parentSignal: AbortSignal,
  ): Promise<Response> {
    const lease = await this.#streamAccountLock.acquire(parentSignal);
    const operationController = new AbortController();
    const forwardAbort = (): void => {
      operationController.abort(parentSignal.reason ?? new DOMException('aborted', 'AbortError'));
    };
    if (parentSignal.aborted) forwardAbort();
    else parentSignal.addEventListener('abort', forwardAbort, { once: true });
    const heartbeatStop = new AbortController();
    let heartbeatDone: Promise<void> = Promise.resolve();
    let dispatched = false;
    let result: Response | undefined;
    let primaryError: unknown;
    let cleanupError: unknown;
    try {
      heartbeatDone = heartbeatLoop(lease, heartbeatStop.signal, operationController);
      const reserveDispatch =
        lease.reserveDispatch === undefined
          ? (reserveSignal?: AbortSignal): Promise<void> =>
              this.#streamRateLimiter.acquire(reserveSignal)
          : (reserveSignal?: AbortSignal): Promise<void> =>
              lease.reserveDispatch?.(this.#streamRateLimiter.intervalMs, reserveSignal) ??
              Promise.resolve();
      await reserveDispatch(operationController.signal);
      if (operationController.signal.aborted) throw abortReason(operationController.signal);
      dispatched = true;
      result = await awaitWithAbort(
        this.#fetch(url, {
          method: 'GET',
          headers: new Headers(headers),
          redirect: 'manual',
          signal: operationController.signal,
        }),
        operationController.signal,
      );
    } catch (error) {
      primaryError = error;
    } finally {
      heartbeatStop.abort();
      await heartbeatDone.catch(() => undefined);
      try {
        if (!dispatched) await lease.cancelReservation?.();
      } catch (error) {
        cleanupError = error;
      }
      try {
        await lease.release();
      } catch (error) {
        cleanupError ??= error;
      }
      parentSignal.removeEventListener('abort', forwardAbort);
    }
    if (primaryError !== undefined) throw asError(primaryError);
    if (cleanupError !== undefined) throw asError(cleanupError);
    if (result === undefined) throw new Error('Files dispatch completed without a response');
    return result;
  }

  private async fetchStreaming(
    input: unknown,
    signal: AbortSignal,
  ): Promise<{ readonly response: Response; readonly url: URL }> {
    let url = validateFilesUrl(input, this.#driveOrigin);
    for (let hop = 0; ; hop += 1) {
      throwIfAborted(signal);
      const credentialPromise = this.#filesCredentials.getCredential(
        { audience: 'files-service' },
        { signal },
      );
      const material = await awaitWithAbort(credentialPromise, signal);
      if (material === null)
        throw new TransportError(
          'AUTHENTICATION_ERROR',
          'Files credential is not configured',
          'never',
        );
      const headers = new Headers({ accept: '*/*' });
      headers.set(
        'authorization',
        `${material.scheme === 'bearer' ? 'Bearer' : material.scheme} ${material.secret}`,
      );
      let response: Response;
      try {
        response = await this.dispatchStreaming(url, headers, signal);
      } catch (error) {
        if (signal.aborted) throw abortReason(signal);
        throw error;
      }
      if (response.status < 300 || response.status >= 400) return { response, url };
      const location = response.headers.get('location');
      await cancelResponse(response);
      if (location === null || hop >= this.#maxRedirectHops)
        throw new TransportError('VALIDATION_ERROR', 'Files redirect was not permitted', 'never');
      url = validateFilesUrl(location, this.#driveOrigin);
    }
  }
}

function assertStreamingSuccess(response: Response, operation: string): void {
  if (response.status < 200 || response.status >= 300) {
    throw new TransportError(
      'UPSTREAM_FAILURE',
      `${operation} failed with upstream status ${response.status}`,
      'never',
      response.status,
    );
  }
}

export function createFilesServiceClient(options: FilesClientOptions): FilesServiceClient {
  return new FilesServiceClient(options);
}
