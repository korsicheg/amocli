import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import {
  ACCOUNT_TOKEN_ENV,
  ACCOUNT_TOKEN_FILE_ENV,
  AccountConfigurationError,
  CredentialConfigurationError,
  bindAccountId,
  credentialProviderFromEnvironment,
  parseAccountConfigFromEnvironment,
  type AccountSetup,
  type CredentialEnvironment,
} from '../account/index.js';
import { createMemoryAuditSink, type AuditEventSink } from '../audit/index.js';
import {
  AccountIdSchema,
  CredentialProviderDescriptionSchema,
  type AccountConfig,
  type CredentialProvider,
  type CredentialProviderDescription,
} from '../contracts/index.js';
import { createOperationExecutor } from '../executor/index.js';
import type { OperationExecutor } from '../executor/types.js';
import { composeOperations, type OperationCompositionOptions } from '../operations/index.js';
import { createFilesServiceClientFromAccount } from '../files/client/index.js';
import { generatedRegistry } from '../registry/index.js';
import type { Registry } from '../registry/types.js';
import {
  ConservativeRateLimiter,
  RateLimiterConfigurationError,
  createSafeHttpTransport,
  type AccountLockLike,
  type FetchImplementation,
  type SafeHttpTransport,
} from '../transport/index.js';

export const STATE_DIR_ENV = 'AMOCRM_STATE_DIR';

export const FILES_ALLOWED_LOCAL_ROOT_ENV = 'AMOCRM_FILES_ALLOWED_LOCAL_ROOT';

export const MAX_REQUESTS_PER_SECOND_ENV = 'AMOCRM_MAX_REQUESTS_PER_SECOND';

export const AUTHOR_USER_ID_ENV = 'AMOCRM_AUTHOR_USER_ID';

export const DEFAULT_STATE_DIRECTORY = join(homedir(), '.local', 'state', 'amocli');

export class RuntimeConfigurationError extends Error {
  constructor(message = 'runtime configuration is unavailable') {
    super(message);
    this.name = 'RuntimeConfigurationError';
  }
}

export type RuntimeEnvironment = CredentialEnvironment;

export type RuntimeExecutionObserver = (request: unknown) => void;

export type RuntimeOperationOptions = {
  readonly files?: Omit<NonNullable<OperationCompositionOptions['files']>, 'createClient'>;
  readonly webhooks?: OperationCompositionOptions['webhooks'];
  readonly shortLinks?: OperationCompositionOptions['shortLinks'];
  readonly salesbotContinuation?: OperationCompositionOptions['salesbotContinuation'];
  readonly amma?: OperationCompositionOptions['amma'];
};

export type RuntimeOptions = {
  readonly environment?: RuntimeEnvironment;
  readonly registry?: Registry;
  readonly fetch?: FetchImplementation;
  readonly stateDirectory?: string;
  readonly lockDirectory?: string;
  readonly accountLock?: AccountLockLike;
  readonly operationOptions?: RuntimeOperationOptions;
  readonly audit?: AuditEventSink;
  readonly now?: () => number;
  readonly createCorrelationId?: () => string;
  readonly onExecuteRequest?: RuntimeExecutionObserver;
  readonly signal?: AbortSignal;
};

export type RuntimeFactoryOptions = Omit<RuntimeOptions, 'signal'> & {
  readonly onRuntimeCreated?: (runtime: Runtime) => void;
};

export type Runtime = {
  readonly account: AccountConfig;
  readonly accountSetup: AccountSetup;
  readonly registry: Registry;
  readonly transport: SafeHttpTransport;
  readonly executor: OperationExecutor;
  readonly audit: AuditEventSink;
  readonly stateDirectory: string;
};

export type RuntimeFactoryContext = {
  readonly registry: Registry;
};

export type RuntimeFactory = (context: RuntimeFactoryContext) => Runtime | Promise<Runtime>;

function configuredCredentialNames(environment: RuntimeEnvironment): readonly string[] {
  return [ACCOUNT_TOKEN_ENV, ACCOUNT_TOKEN_FILE_ENV].filter((name) =>
    Object.hasOwn(environment, name),
  );
}

function credentialProviderName(environment: RuntimeEnvironment): string {
  const configured = configuredCredentialNames(environment);
  if (configured.length !== 1) {
    throw new RuntimeConfigurationError(
      configured.length === 0
        ? 'AMOCRM_TOKEN or AMOCRM_TOKEN_FILE is required. Set one credential source.'
        : 'AMOCRM_TOKEN and AMOCRM_TOKEN_FILE conflict. Unset the unused variable, even if it is empty.',
    );
  }
  switch (configured[0]) {
    case ACCOUNT_TOKEN_ENV:
      return 'environment';
    case ACCOUNT_TOKEN_FILE_ENV:
      return 'owner-only-token-file';
    default:
      throw new RuntimeConfigurationError('amoCRM credential configuration is unavailable');
  }
}

class DeferredEnvironmentCredentialProvider implements CredentialProvider {
  readonly #environment: RuntimeEnvironment;
  readonly #name: string;
  #provider: CredentialProvider | undefined;

  constructor(environment: RuntimeEnvironment) {
    this.#environment = environment;
    this.#name = credentialProviderName(environment);
  }

  describe(): CredentialProviderDescription {
    return CredentialProviderDescriptionSchema.parse({
      providerType: 'out-of-band',
      name: this.#name,
      audiences: ['crm-service'],
    });
  }

  getCredential(
    request: Parameters<CredentialProvider['getCredential']>[0],
    context?: Parameters<CredentialProvider['getCredential']>[1],
  ) {
    this.#provider ??= this.createProvider();
    return this.#provider.getCredential(request, context);
  }

  private createProvider(): CredentialProvider {
    return credentialProviderFromEnvironment(this.#environment);
  }
}

function accountSetupFromEnvironment(environment: RuntimeEnvironment): AccountSetup {
  try {
    const config = parseAccountConfigFromEnvironment(environment);
    return Object.freeze({
      config,
      binding: bindAccountId(config.identity.accountId),
      credentialProvider: new DeferredEnvironmentCredentialProvider(environment),
    });
  } catch (error) {
    if (error instanceof RuntimeConfigurationError) throw error;
    if (error instanceof AccountConfigurationError)
      throw new RuntimeConfigurationError(error.message);
    throw new RuntimeConfigurationError('amoCRM account configuration is invalid');
  }
}

/** Local checks only. Dry runs inspect the binding and source names without resolving secrets. */
export async function checkAccountConfiguration(
  environment: RuntimeEnvironment,
  mode: 'credentials' | 'binding' = 'credentials',
): Promise<{ ok: true } | { ok: false; message: string }> {
  try {
    const setup = accountSetupFromEnvironment(environment);
    stateDirectoryFromEnvironment(environment, undefined);
    allowedLocalRootFromEnvironment(environment, undefined);
    rateLimiterFromEnvironment(environment, undefined);
    authorUserIdFromEnvironment(environment);
    if (mode === 'binding') return { ok: true };
    const credential = await setup.credentialProvider.getCredential({ audience: 'crm-service' });
    if (credential === null) return { ok: false, message: 'amoCRM credential is missing' };
    return { ok: true };
  } catch (error) {
    if (
      error instanceof RuntimeConfigurationError ||
      error instanceof CredentialConfigurationError
    ) {
      return { ok: false, message: error.message };
    }
    return { ok: false, message: 'amoCRM account configuration is unavailable' };
  }
}

function stateDirectoryFromEnvironment(
  environment: RuntimeEnvironment,
  configuredStateDirectory: string | undefined,
): string {
  const value = configuredStateDirectory ?? environment[STATE_DIR_ENV] ?? DEFAULT_STATE_DIRECTORY;
  if (typeof value !== 'string' || value.length === 0 || !isAbsolute(value)) {
    throw new RuntimeConfigurationError('state directory must be an absolute path');
  }
  return value;
}

function allowedLocalRootFromEnvironment(
  environment: RuntimeEnvironment,
  configuredRoot: string | undefined,
): string | undefined {
  const value = configuredRoot ?? environment[FILES_ALLOWED_LOCAL_ROOT_ENV];
  if (value === undefined) return undefined;
  if (value.length === 0 || !isAbsolute(value)) {
    throw new RuntimeConfigurationError('Files allowed local root must be an absolute path');
  }
  return value;
}

function rateLimiterFromEnvironment(
  environment: RuntimeEnvironment,
  now: (() => number) | undefined,
): ConservativeRateLimiter {
  const value = environment[MAX_REQUESTS_PER_SECOND_ENV];
  try {
    return new ConservativeRateLimiter({
      ...(value === undefined ? {} : { maxRequestsPerSecond: Number(value) }),
      ...(now === undefined ? {} : { now }),
    });
  } catch (error) {
    if (error instanceof RateLimiterConfigurationError)
      throw new RuntimeConfigurationError(
        `${MAX_REQUESTS_PER_SECOND_ENV} must be a number above 0 and below 7`,
      );
    throw error;
  }
}

function authorUserIdFromEnvironment(environment: RuntimeEnvironment): number | undefined {
  const value = environment[AUTHOR_USER_ID_ENV];
  if (value === undefined) return undefined;
  const userId = Number(value);
  if (!/^[1-9]\d*$/u.test(value) || !Number.isSafeInteger(userId)) {
    throw new RuntimeConfigurationError(
      `${AUTHOR_USER_ID_ENV} must be the numeric ID of an amoCRM user`,
    );
  }
  return userId;
}

function throwIfAborted(signal: AbortSignal | undefined): void {
  if (!signal?.aborted) return;
  throw signal.reason instanceof Error ? signal.reason : new DOMException('aborted', 'AbortError');
}

function lockDirectoryFromOptions(stateDirectory: string, configured: string | undefined): string {
  const value = configured ?? stateDirectory;
  if (value.length === 0 || !isAbsolute(value)) {
    throw new RuntimeConfigurationError('lock directory must be an absolute path');
  }
  return value;
}

function assertAccountLockBinding(accountId: string, accountLock: AccountLockLike): void {
  if (accountLock.accountId === undefined) return;
  const parsed = AccountIdSchema.safeParse(accountLock.accountId);
  if (!parsed.success || parsed.data !== accountId) {
    throw new RuntimeConfigurationError(
      'account lock does not match the immutable account binding',
    );
  }
}

export async function createRuntime(options: RuntimeOptions = {}): Promise<Runtime> {
  await Promise.resolve();
  const environment = options.environment ?? process.env;
  const registry = options.registry ?? generatedRegistry;
  throwIfAborted(options.signal);

  try {
    const accountSetup = accountSetupFromEnvironment(environment);
    const account = accountSetup.config;
    const stateDirectory = stateDirectoryFromEnvironment(environment, options.stateDirectory);
    throwIfAborted(options.signal);
    const lockDirectory = lockDirectoryFromOptions(stateDirectory, options.lockDirectory);
    const accountLock = options.accountLock;
    if (accountLock !== undefined)
      assertAccountLockBinding(account.identity.accountId, accountLock);

    const rateLimiter = rateLimiterFromEnvironment(environment, options.now);
    const authorUserId = authorUserIdFromEnvironment(environment);
    const audit = options.audit ?? createMemoryAuditSink({ maxEvents: 2_048 });
    const transport = createSafeHttpTransport({
      account,
      credentials: accountSetup.credentialProvider,
      ...(options.fetch === undefined ? {} : { fetch: options.fetch }),
      lockDirectory,
      rateLimiter,
      ...(accountLock === undefined ? {} : { accountLock }),
      ...(options.now === undefined ? {} : { now: options.now }),
    });
    const configuredOperationOptions = options.operationOptions;
    const configuredFilesOptions = configuredOperationOptions?.files;
    const allowedLocalRoot = allowedLocalRootFromEnvironment(
      environment,
      configuredFilesOptions?.allowedLocalRoot,
    );
    let filesClientPromise:
      Promise<Awaited<ReturnType<typeof createFilesServiceClientFromAccount>>> | undefined;
    const createFilesClient = async (signal: AbortSignal) => {
      filesClientPromise ??= createFilesServiceClientFromAccount({
        account,
        accountTransport: transport,
        rateLimiter,
        ...(accountLock === undefined ? {} : { accountLock }),
        lockDirectory,
        credentials: accountSetup.credentialProvider,
        ...(options.fetch === undefined ? {} : { fetch: options.fetch }),
        ...(allowedLocalRoot === undefined ? {} : { allowedLocalRoot }),
        ...(configuredFilesOptions?.maxPartSize === undefined
          ? {}
          : { maxPartSize: configuredFilesOptions.maxPartSize }),
        ...(configuredFilesOptions?.maxUploadBytes === undefined
          ? {}
          : { maxUploadBytes: configuredFilesOptions.maxUploadBytes }),
        signal,
      }).catch((error: unknown) => {
        filesClientPromise = undefined;
        throw error;
      });
      return filesClientPromise;
    };
    const operationCompositionOptions: OperationCompositionOptions = {
      account,
      files: {
        ...(configuredFilesOptions ?? {}),
        ...(allowedLocalRoot === undefined ? {} : { allowedLocalRoot }),
        createClient: createFilesClient,
      },
      ...(configuredOperationOptions?.webhooks === undefined
        ? {}
        : { webhooks: configuredOperationOptions.webhooks }),
      ...(configuredOperationOptions?.shortLinks === undefined
        ? {}
        : { shortLinks: configuredOperationOptions.shortLinks }),
      ...(configuredOperationOptions?.salesbotContinuation === undefined
        ? {}
        : { salesbotContinuation: configuredOperationOptions.salesbotContinuation }),
      ...(configuredOperationOptions?.amma === undefined
        ? {}
        : { amma: configuredOperationOptions.amma }),
    };
    const composition = composeOperations(registry, transport, operationCompositionOptions);
    const operationExecutor = createOperationExecutor({
      accountSetup,
      registry: composition.registry,
      transport,
      customWorkflowHandlers: composition.customWorkflowHandlers,
      mutationFieldExtractors: composition.mutationFieldExtractors,
      ...(authorUserId === undefined ? {} : { authorUserId }),
      audit,
      ...(options.now === undefined ? {} : { now: options.now }),
      ...(options.createCorrelationId === undefined
        ? {}
        : { createCorrelationId: options.createCorrelationId }),
    });
    const executor: OperationExecutor =
      options.onExecuteRequest === undefined
        ? operationExecutor
        : {
            execute: (request) => {
              options.onExecuteRequest?.(request);
              return operationExecutor.execute(request);
            },
            executeBatch: (request) => {
              options.onExecuteRequest?.(request);
              return operationExecutor.executeBatch(request);
            },
          };

    return Object.freeze({
      account,
      accountSetup,
      registry: composition.registry,
      transport,
      executor,
      audit,
      stateDirectory,
    });
  } catch (error) {
    if (error instanceof RuntimeConfigurationError) throw error;
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    throw new RuntimeConfigurationError('runtime configuration is unavailable');
  }
}

export function createRuntimeFactory(options: RuntimeFactoryOptions = {}): RuntimeFactory {
  const { onRuntimeCreated, ...runtimeOptions } = options;
  return async ({ registry }) => {
    const runtime = await createRuntime({
      ...runtimeOptions,
      environment: runtimeOptions.environment ?? process.env,
      registry: runtimeOptions.registry ?? registry,
    });
    onRuntimeCreated?.(runtime);
    return runtime;
  };
}
