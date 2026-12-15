import type {
  AccountConfig,
  AccountId,
  Deadline,
  HostPolicy,
  JsonValue,
  RetryPolicy,
  ServiceOrigin,
} from '../contracts/index.js';
import type { AccountSetup } from '../account/config.js';
import type { AuditEventSink } from '../audit/types.js';
import type { Registry, RegistryOperation } from '../registry/types.js';
import type {
  BoundedHttpResponse,
  TransportDispatchObserver,
  TransportRequest,
} from '../transport/client.js';
import type { RateLimiter } from '../rate-limit.js';
import type { ResultEnvelope } from '../contracts/result.js';
import type { OperationId } from '../contracts/operation.js';

export interface ExecutorTransport {
  request(
    request: TransportRequest,
    observer?: TransportDispatchObserver,
  ): Promise<BoundedHttpResponse>;
  readonly hostPolicy?: HostPolicy;
}

export type ExecutorTransportResolver =
  | ExecutorTransport
  | ReadonlyMap<ServiceOrigin, ExecutorTransport>
  | ((serviceOrigin: ServiceOrigin) => ExecutorTransport | undefined);

export type ExecutorAccount = AccountConfig | AccountSetup;

export type ExecutorRequest = {
  readonly accountId?: unknown;
  readonly operationId: unknown;
  readonly arguments?: unknown;
  readonly args?: unknown;
  readonly input?: unknown;
  readonly dryRun?: boolean;
  readonly confirmationProvided?: boolean;
  readonly correlationId?: unknown;
  readonly signal?: AbortSignal;
  readonly deadline?: Deadline | number;
};

export type OperationExecutionRequest = ExecutorRequest;

export type ExecutorBatchRequest = {
  readonly operationId: unknown;
  readonly requests?: readonly unknown[];
  readonly items?: readonly unknown[];
  readonly arguments?: readonly unknown[];
  readonly accountId?: unknown;
  readonly dryRun?: boolean;
  readonly confirmationProvided?: boolean;
  readonly correlationId?: unknown;
  readonly signal?: AbortSignal;
  readonly deadline?: Deadline | number;
};

export type OperationExecutionBatchRequest = ExecutorBatchRequest;

export type CustomWorkflowInput = {
  readonly operation: RegistryOperation;
  readonly arguments: unknown;
  readonly accountId: AccountId;
  readonly signal: AbortSignal;
  readonly observer: TransportDispatchObserver;
};

export type CustomWorkflowExecution = {
  readonly result: ResultEnvelope;
  readonly dispatched?: boolean;
};

export type CustomWorkflowHandler = (
  input: CustomWorkflowInput,
) => CustomWorkflowExecution | Promise<CustomWorkflowExecution>;

export type CustomWorkflowHandlers =
  ReadonlyMap<OperationId, CustomWorkflowHandler> | Readonly<Record<string, CustomWorkflowHandler>>;

export type MutationFieldExtractor = (
  argumentsValue: unknown,
  operation: RegistryOperation,
) => readonly string[];

export type MutationFieldExtractors =
  | ReadonlyMap<OperationId, MutationFieldExtractor>
  | Readonly<Record<string, MutationFieldExtractor>>;

export type OperationExecutorOptions = {
  readonly registry: Registry;
  readonly account?: ExecutorAccount;
  readonly accountSetup?: AccountSetup;
  readonly transport?: ExecutorTransportResolver;
  readonly transportResolver?: ExecutorTransportResolver;
  readonly audit?: AuditEventSink;
  readonly auditSink?: AuditEventSink;
  readonly rateLimiter?: RateLimiter;
  readonly retryPolicy?: RetryPolicy;
  readonly customWorkflowHandlers?: CustomWorkflowHandlers;
  readonly mutationFieldExtractors?: MutationFieldExtractors;
  readonly now?: () => number;
  readonly createCorrelationId?: () => string;
};

export type ExecutorOptions = OperationExecutorOptions;

export type ExecutorDryRunValue = {
  readonly dryRun: true;
  readonly wouldDispatch: false;
  readonly readsPerformed: false;
};

export type ExecutorBatchSuccessValue = {
  readonly items: readonly JsonValue[];
};

export interface OperationExecutor {
  execute(request: unknown): Promise<ResultEnvelope>;
  executeBatch(request: unknown): Promise<ResultEnvelope>;
}
