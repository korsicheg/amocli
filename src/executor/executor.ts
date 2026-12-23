import { createHash, randomUUID } from 'node:crypto';
import {
  AccountIdSchema,
  type BatchItem,
  DeadlineSchema,
  ERROR_CODES,
  JsonValueSchema,
  OperationIdSchema,
  RetryPolicySchema,
  canonicalOperationId,
  type AccountConfig,
  type AccountId,
  type AuditMetadata,
  type Deadline,
  type NormalizedError,
  type OperationId,
  type RetryPolicy,
  type ServiceOrigin,
} from '../contracts/index.js';
import { bindAccountId, parseAccountConfig, type AccountSetup } from '../account/index.js';
import {
  appendAuditEvent,
  createMemoryAuditSink,
  redactAuditText,
  type AuditEventSink,
} from '../audit/index.js';
import { deepFreeze } from '../audit/validation.js';
import { confirmationRequiredError, classifyConfirmation } from '../confirmation/index.js';
import { createRateLimiter, type RateLimiter } from '../rate-limit.js';
import { cloneSafeDataTree, isSafeDataTree } from '../safety/validation.js';
import {
  errorResult,
  partialResult,
  redactResult,
  ResultEnvelopeSchema,
  successResult,
  type ResultEnvelope,
} from '../contracts/result.js';
import { lookupOperation, validateOperationInput } from '../registry/index.js';
import { validateJsonValue } from '../registry/validator.js';
import { validateRegistry } from '../registry/validate.js';
import { resolveLocalReference } from '../registry/refs.js';
import type { JsonSchema, Registry, RegistryOperation } from '../registry/types.js';
import {
  createSafeHttpTransport,
  type BoundedHttpResponse,
  type TransportDispatchObserver,
  type TransportRequest,
} from '../transport/index.js';
import { recordAuthor } from './author.js';
import {
  errorCodeFromUnknown,
  executorError,
  ExecutorConfigurationError,
  ExecutorValidationError,
  transportResultError,
  unavailableResultError,
  validationResultError,
} from './errors.js';
import {
  extractMutatedFieldPaths,
  normalizeMutationFieldExtractors,
  normalizeMutatedFieldPaths,
} from './mutated-fields.js';
import type {
  CustomWorkflowExecution,
  CustomWorkflowHandler,
  CustomWorkflowHandlers,
  ExecutorAccount,
  ExecutorTransport,
  ExecutorTransportResolver,
  MutationFieldExtractor,
  OperationExecutor as OperationExecutorApi,
  OperationExecutorOptions,
} from './types.js';

const INVALID_OPERATION_ID = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'GET',
  path: '/__invalid_operation__',
});

const DEFAULT_READ_RETRY_POLICY = deepFreeze(
  RetryPolicySchema.parse({
    mode: 'safe-only',
    maxAttempts: 3,
    totalDeadlineMs: 30_000,
    baseDelayMs: 100,
    maxDelayMs: 1_000,
    retryableMethods: ['GET'],
    retryableEffects: ['read'],
    retryableStatusCodes: [408, 429, 500, 502, 503, 504],
    honorRetryAfter: true,
  }),
);

const EXECUTOR_REQUEST_KEYS = new Set([
  'accountId',
  'operationId',
  'arguments',
  'args',
  'input',
  'dryRun',
  'confirmationProvided',
  'correlationId',
  'signal',
  'deadline',
]);

const EXECUTOR_BATCH_KEYS = new Set([
  'accountId',
  'operationId',
  'requests',
  'items',
  'arguments',
  'dryRun',
  'confirmationProvided',
  'correlationId',
  'signal',
  'deadline',
]);

const ARGUMENT_KEYS = ['arguments', 'args', 'input'] as const;
const BATCH_KEYS = ['requests', 'items', 'arguments'] as const;

type TrustedAccount = {
  readonly config: AccountConfig;
  readonly binding: ReturnType<typeof bindAccountId>;
  readonly credentialProvider?: AccountSetup['credentialProvider'];
};

type ParsedRequest = {
  readonly accountId?: unknown;
  readonly operationId: unknown;
  readonly arguments: unknown;
  readonly dryRun: boolean;
  readonly confirmationProvided: boolean;
  readonly correlationId?: string;
  readonly signal?: AbortSignal;
  readonly deadline?: Deadline;
};

type PreparedItem = {
  readonly request: ParsedRequest;
  readonly operation: RegistryOperation;
  readonly operationId: OperationId;
  readonly confirmation: ReturnType<typeof classifyConfirmation>;
  readonly rateLimitKey: string;
  readonly transport?: ExecutorTransport;
  readonly transportRequest?: TransportRequest;
  readonly customWorkflow?: CustomWorkflowHandler;
};

type PreflightFailure = {
  readonly operationId: OperationId;
  readonly result: ResultEnvelope;
};

type ItemExecution = {
  readonly result: ResultEnvelope;
  readonly dispatched: boolean;
  readonly response?: BoundedHttpResponse;
};

type AuditContext = {
  readonly startedAt: number;
  readonly accountId: AccountId;
  readonly operationId: OperationId;
  readonly correlationId: string;
  readonly itemCount: number;
  readonly response?: BoundedHttpResponse;
  readonly auditOutcome: AuditMetadata['outcome'];
  readonly recognizedSecrets: readonly string[];
};

type SignalControl = {
  readonly signal: AbortSignal;
  readonly close: () => void;
};

function isObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Reflect.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return false;
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== 'string') return false;
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (descriptor === undefined || !('value' in descriptor)) return false;
  }
  return true;
}

function objectRecord(value: unknown): Record<string, unknown> | undefined {
  return isObject(value) ? value : undefined;
}

function hasOwn(value: Record<string, unknown>, key: string): boolean {
  return Object.hasOwn(value, key);
}

const SENSITIVE_INPUT_KEY_PATTERN =
  /(?:authorization|bearer|token|secret|password|api[-_]?key|private[-_]?key|credential|headers)/iu;
const MAX_RECOGNIZED_SECRETS = 64;
const MAX_RECOGNIZED_SECRET_LENGTH = 4_096;
const MAX_SECRET_SCAN_NODES = 20_000;
const SCHEMA_VARIANT_KEYS = ['anyOf', 'oneOf', 'allOf'] as const;

type SecretScanState = {
  readonly active: WeakSet<object>;
  nodes: number;
  incomplete: boolean;
};

type SchemaGraphNode = {
  readonly schema: object;
  readonly edges: Set<SchemaGraphNode>;
  sensitive: boolean;
  canContainSensitive: boolean;
};

type SchemaSensitivity = {
  readonly root: JsonSchema;
  readonly objectNodes: WeakMap<object, SchemaGraphNode>;
  readonly references: Map<string, JsonSchema>;
  readonly nodes: SchemaGraphNode[];
  edgeCount: number;
  incomplete: boolean;
};

type SecretCollector = {
  readonly schema: SchemaSensitivity;
  readonly secrets: Set<string>;
  readonly state: SecretScanState;
  readonly visitedPairs: WeakMap<object, WeakSet<object>>;
};

type SecretScanResult = {
  readonly recognizedSecrets: readonly string[];
  readonly complete: boolean;
};

function consumeScanNode(state: SecretScanState): boolean {
  if (state.nodes >= MAX_SECRET_SCAN_NODES) {
    state.incomplete = true;
    return false;
  }
  state.nodes += 1;
  return true;
}
function plainDataObject(value: unknown): Record<string, unknown> | undefined {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined;
  try {
    const prototype = Reflect.getPrototypeOf(value);
    return prototype === Object.prototype || prototype === null
      ? (value as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
}

function resolveSchemaChain(
  candidate: JsonSchema,
  context: SchemaSensitivity,
): JsonSchema | undefined {
  let current = candidate;
  const references = new Set<string>();
  while (isObject(current)) {
    const reference = current['$ref'];
    if (typeof reference !== 'string') return current;
    if (references.has(reference)) {
      context.incomplete = true;
      return undefined;
    }
    references.add(reference);
    let resolved = context.references.get(reference);
    if (resolved === undefined) {
      try {
        resolved = resolveLocalReference(context.root, reference) as JsonSchema;
        context.references.set(reference, resolved);
      } catch {
        context.incomplete = true;
        return undefined;
      }
    }
    current = resolved;
  }
  return current;
}

function buildSchemaSensitivity(root: JsonSchema): SchemaSensitivity {
  const context: SchemaSensitivity = {
    root,
    objectNodes: new WeakMap<object, SchemaGraphNode>(),
    references: new Map<string, JsonSchema>(),
    nodes: [],
    edgeCount: 0,
    incomplete: false,
  };

  const visit = (candidate: JsonSchema): SchemaGraphNode | undefined => {
    if (typeof candidate === 'boolean' || !isObject(candidate)) return undefined;
    const reference = candidate['$ref'];
    if (typeof reference === 'string') {
      const resolved = resolveSchemaChain(candidate, context);
      return resolved === undefined ? undefined : visit(resolved);
    }
    const cached = context.objectNodes.get(candidate);
    if (cached !== undefined) return cached;
    if (context.nodes.length >= MAX_SECRET_SCAN_NODES) {
      context.incomplete = true;
      return undefined;
    }
    const node: SchemaGraphNode = {
      schema: candidate,
      edges: new Set<SchemaGraphNode>(),
      sensitive: false,
      canContainSensitive: false,
    };
    context.objectNodes.set(candidate, node);
    context.nodes.push(node);
    const addChild = (child: unknown): void => {
      const childNode = visit(child as JsonSchema);
      if (childNode === undefined || node.edges.has(childNode)) return;
      if (context.edgeCount >= MAX_SECRET_SCAN_NODES) {
        context.incomplete = true;
        return;
      }
      node.edges.add(childNode);
      context.edgeCount += 1;
    };
    const properties = objectRecord(candidate['properties']);
    if (properties !== undefined) {
      for (const key of Object.keys(properties)) {
        const child = properties[key];
        if (child === undefined) continue;
        if (SENSITIVE_INPUT_KEY_PATTERN.test(key)) node.sensitive = true;
        else addChild(child);
      }
    }
    if (candidate['items'] !== undefined) addChild(candidate['items']);
    if (isObject(candidate['additionalProperties'])) addChild(candidate['additionalProperties']);
    for (const variantKey of SCHEMA_VARIANT_KEYS) {
      const variants = candidate[variantKey];
      if (!Array.isArray(variants)) continue;
      for (let index = 0; index < variants.length; index += 1) {
        const descriptor = Object.getOwnPropertyDescriptor(variants, String(index));
        if (descriptor !== undefined && 'value' in descriptor) addChild(descriptor.value);
      }
    }
    return node;
  };

  const resolvedRoot = resolveSchemaChain(root, context);
  const rootNode = resolvedRoot === undefined ? undefined : visit(resolvedRoot);
  if (rootNode === undefined && typeof resolvedRoot !== 'boolean') context.incomplete = true;
  const reverse = new Map<SchemaGraphNode, Set<SchemaGraphNode>>();
  for (const node of context.nodes) {
    for (const child of node.edges) {
      const parents = reverse.get(child) ?? new Set<SchemaGraphNode>();
      parents.add(node);
      reverse.set(child, parents);
    }
  }
  const queue: SchemaGraphNode[] = [];
  for (const node of context.nodes) {
    if (node.sensitive) {
      node.canContainSensitive = true;
      queue.push(node);
    }
  }
  for (let index = 0; index < queue.length; index += 1) {
    const current = queue[index];
    if (current === undefined) break;
    const parents = reverse.get(current);
    if (parents === undefined) continue;
    for (const parent of parents) {
      if (!parent.canContainSensitive) {
        parent.canContainSensitive = true;
        queue.push(parent);
      }
    }
  }
  return context;
}

function schemaReference(
  candidate: JsonSchema,
  context: SchemaSensitivity,
): JsonSchema | undefined {
  return resolveSchemaChain(candidate, context);
}

function schemaMayContainSensitive(candidate: JsonSchema, context: SchemaSensitivity): boolean {
  const resolved = schemaReference(candidate, context);
  if (resolved === undefined || typeof resolved === 'boolean' || !isObject(resolved)) return false;
  const node = context.objectNodes.get(resolved);
  if (node === undefined) {
    context.incomplete = true;
    return false;
  }
  return node.canContainSensitive;
}

function scanDataEntries(
  value: object,
  collector: SecretCollector,
  visit: (key: string, value: unknown) => void,
): void {
  let keys: readonly PropertyKey[];
  try {
    keys = Reflect.ownKeys(value);
  } catch {
    collector.state.incomplete = true;
    return;
  }
  let index = 0;
  for (; index < keys.length && !collector.state.incomplete; index += 1) {
    if (!consumeScanNode(collector.state)) break;
    const key = keys[index];
    if (typeof key !== 'string') continue;
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (descriptor !== undefined && 'value' in descriptor) visit(key, descriptor.value);
  }
  if (index < keys.length) collector.state.incomplete = true;
}

function collectSensitiveLeaves(value: unknown, collector: SecretCollector): void {
  if (!consumeScanNode(collector.state)) return;
  if (typeof value === 'string') {
    if (value.length === 0) return;
    if (value.length > MAX_RECOGNIZED_SECRET_LENGTH) {
      collector.state.incomplete = true;
      return;
    }
    if (collector.secrets.has(value)) return;
    if (collector.secrets.size >= MAX_RECOGNIZED_SECRETS) {
      collector.state.incomplete = true;
      return;
    }
    collector.secrets.add(value);
    return;
  }
  if (value === null || typeof value !== 'object') return;
  if (collector.state.active.has(value)) return;
  collector.state.active.add(value);
  try {
    if (Array.isArray(value)) {
      let index = 0;
      for (; index < value.length && !collector.state.incomplete; index += 1) {
        if (!consumeScanNode(collector.state)) break;
        const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
        if (descriptor !== undefined && 'value' in descriptor) {
          collectSensitiveLeaves(descriptor.value, collector);
        }
      }
      if (index < value.length) collector.state.incomplete = true;
      return;
    }
    if (plainDataObject(value) === undefined) return;
    scanDataEntries(value, collector, (_key, child) => collectSensitiveLeaves(child, collector));
  } finally {
    collector.state.active.delete(value);
  }
}

function markVisitedPair(value: object, schema: object, collector: SecretCollector): boolean {
  const schemas = collector.visitedPairs.get(value);
  if (schemas === undefined) {
    collector.visitedPairs.set(value, new WeakSet([schema]));
    return false;
  }
  if (schemas.has(schema)) return true;
  schemas.add(schema);
  return false;
}

function scanSchemaValue(value: unknown, candidate: JsonSchema, collector: SecretCollector): void {
  if (collector.state.incomplete || !schemaMayContainSensitive(candidate, collector.schema)) return;
  if (typeof candidate === 'boolean') return;
  if (!isObject(candidate)) return;
  const reference = candidate['$ref'];
  if (typeof reference === 'string') {
    const resolved = schemaReference(candidate, collector.schema);
    if (resolved === undefined) return;
    scanSchemaValue(value, resolved, collector);
    return;
  }
  if (value !== null && typeof value === 'object' && markVisitedPair(value, candidate, collector)) {
    return;
  }
  const properties = objectRecord(candidate['properties']);
  if (Array.isArray(value)) {
    const items = candidate['items'];
    if (items !== undefined && schemaMayContainSensitive(items as JsonSchema, collector.schema)) {
      let index = 0;
      for (; index < value.length && !collector.state.incomplete; index += 1) {
        if (!consumeScanNode(collector.state)) break;
        const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
        if (descriptor !== undefined && 'value' in descriptor) {
          scanSchemaValue(descriptor.value, items as JsonSchema, collector);
        }
      }
      if (index < value.length) collector.state.incomplete = true;
    }
  } else if (plainDataObject(value) !== undefined) {
    const dataObject = plainDataObject(value);
    if (dataObject === undefined) return;
    for (const [key, childSchema] of properties === undefined ? [] : Object.entries(properties)) {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (descriptor === undefined || !('value' in descriptor)) continue;
      if (SENSITIVE_INPUT_KEY_PATTERN.test(key)) {
        collectSensitiveLeaves(descriptor.value, collector);
      } else {
        scanSchemaValue(descriptor.value, childSchema as JsonSchema, collector);
      }
    }
    const additional = candidate['additionalProperties'];
    if (isObject(additional) && schemaMayContainSensitive(additional, collector.schema)) {
      scanDataEntries(dataObject, collector, (key, child) => {
        if (properties !== undefined && Object.hasOwn(properties, key)) return;
        scanSchemaValue(child, additional, collector);
      });
    }
  }
  for (const variantKey of SCHEMA_VARIANT_KEYS) {
    const variants = candidate[variantKey];
    if (!Array.isArray(variants)) continue;
    for (let index = 0; index < variants.length; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(variants, String(index));
      if (descriptor !== undefined && 'value' in descriptor) {
        scanSchemaValue(value, descriptor.value as JsonSchema, collector);
      }
    }
  }
}

function newSecretCollector(root: JsonSchema): SecretCollector {
  const schema = buildSchemaSensitivity(root);
  const state: SecretScanState = {
    active: new WeakSet<object>(),
    nodes: 0,
    incomplete: schema.incomplete,
  };
  return {
    schema,
    secrets: new Set<string>(),
    state,
    visitedPairs: new WeakMap<object, WeakSet<object>>(),
  };
}

function freezeSecrets(collector: SecretCollector): SecretScanResult {
  return {
    recognizedSecrets: Object.freeze([...collector.secrets]),
    complete: !collector.state.incomplete && !collector.schema.incomplete,
  };
}

function requestArgumentSecrets(input: Record<string, unknown>, collector: SecretCollector): void {
  for (const key of ARGUMENT_KEYS) {
    if (hasOwn(input, key) && input[key] !== undefined) {
      scanSchemaValue(input[key], collector.schema.root, collector);
    }
  }
}

function emptySecretScan(complete: boolean): SecretScanResult {
  return { recognizedSecrets: Object.freeze([]), complete };
}

function recognizedSecretsForRequest(
  registry: Registry,
  input: unknown,
  operationId: unknown,
): SecretScanResult {
  try {
    const record = objectRecord(input);
    const operation = lookupOperation(registry, operationId);
    if (record === undefined || operation === undefined) return emptySecretScan(true);
    const collector = newSecretCollector(operation.request.inputSchema);
    requestArgumentSecrets(record, collector);
    return freezeSecrets(collector);
  } catch {
    return emptySecretScan(false);
  }
}

function recognizedSecretsForBatch(registry: Registry, input: unknown): SecretScanResult {
  try {
    const record = objectRecord(input);
    const operation = lookupOperation(registry, record?.['operationId']);
    if (record === undefined || operation === undefined) return emptySecretScan(true);
    const collector = newSecretCollector(operation.request.inputSchema);
    for (const batchKey of BATCH_KEYS) {
      if (!hasOwn(record, batchKey)) continue;
      const value = record[batchKey];
      if (!Array.isArray(value)) {
        scanSchemaValue(value, collector.schema.root, collector);
        continue;
      }
      let index = 0;
      for (; index < value.length && !collector.state.incomplete; index += 1) {
        if (!consumeScanNode(collector.state)) break;
        const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
        if (descriptor === undefined || !('value' in descriptor)) continue;
        const item = descriptor.value as unknown;
        const itemRecord = plainDataObject(item);
        if (itemRecord !== undefined && hasOwn(itemRecord, 'operationId')) {
          requestArgumentSecrets(itemRecord, collector);
        } else {
          scanSchemaValue(item, collector.schema.root, collector);
        }
      }
      if (index < value.length) collector.state.incomplete = true;
    }
    return freezeSecrets(collector);
  } catch {
    return emptySecretScan(false);
  }
}

function resultRedactionSecrets(secrets: readonly string[]): readonly string[] {
  return secrets.slice(0, MAX_RECOGNIZED_SECRETS);
}

function auditRedactionSecrets(secrets: readonly string[]): readonly string[] {
  return secrets.slice(0, MAX_RECOGNIZED_SECRETS);
}

function operationIdFor(value: unknown): OperationId {
  const parsed = OperationIdSchema.safeParse(value);
  return parsed.success ? parsed.data : INVALID_OPERATION_ID;
}

function safeNow(now: () => number): number {
  const value = now();
  return Number.isFinite(value) && value >= 0 ? value : Date.now();
}

function safeTimestamp(nowMs: number): string {
  try {
    return new Date(Math.max(0, Math.floor(nowMs))).toISOString();
  } catch {
    return new Date(0).toISOString();
  }
}

function auditOperationId(operationId: OperationId): OperationId {
  return redactAuditText(operationId) === operationId ? operationId : INVALID_OPERATION_ID;
}

function isAbortSignal(value: unknown): value is AbortSignal {
  return typeof AbortSignal !== 'undefined' && value instanceof AbortSignal;
}

function parseDeadline(value: unknown): Deadline | undefined {
  if (value === undefined) return undefined;
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value) || value < 0)
      throw new ExecutorValidationError('deadline is invalid');
    return DeadlineSchema.parse({ deadlineAt: value });
  }
  const parsed = DeadlineSchema.safeParse(value);
  if (!parsed.success) throw new ExecutorValidationError('deadline is invalid');
  return parsed.data;
}

function parseExecutionRequest(input: unknown): ParsedRequest {
  if (!isObject(input)) throw new ExecutorValidationError('execution request is invalid');
  if (
    !hasOwn(input, 'operationId') ||
    Object.keys(input).some((key) => !EXECUTOR_REQUEST_KEYS.has(key))
  ) {
    throw new ExecutorValidationError('execution request is invalid');
  }
  const argumentKeys = ARGUMENT_KEYS.filter((key) => hasOwn(input, key));
  if (argumentKeys.length > 1)
    throw new ExecutorValidationError('execution arguments are ambiguous');
  const argumentKey = argumentKeys[0];
  const argumentsValue = argumentKey === undefined ? {} : input[argumentKey];
  if (argumentKey !== undefined && argumentsValue === undefined) {
    throw new ExecutorValidationError('execution arguments are invalid');
  }
  if (hasOwn(input, 'dryRun') && typeof input['dryRun'] !== 'boolean') {
    throw new ExecutorValidationError('dry-run flag is invalid');
  }
  if (hasOwn(input, 'confirmationProvided') && typeof input['confirmationProvided'] !== 'boolean') {
    throw new ExecutorValidationError('confirmation flag is invalid');
  }
  if (hasOwn(input, 'correlationId') && typeof input['correlationId'] !== 'string') {
    throw new ExecutorValidationError('correlation ID is invalid');
  }
  if (
    typeof input['correlationId'] === 'string' &&
    (input['correlationId'].length === 0 || input['correlationId'].length > 128)
  ) {
    throw new ExecutorValidationError('correlation ID is invalid');
  }
  if (hasOwn(input, 'signal') && !isAbortSignal(input['signal'])) {
    throw new ExecutorValidationError('cancellation signal is invalid');
  }
  if (input['accountId'] !== undefined && !AccountIdSchema.safeParse(input['accountId']).success) {
    throw new ExecutorValidationError('account ID is invalid');
  }
  const deadline = input['deadline'] === undefined ? undefined : parseDeadline(input['deadline']);
  const dryRun = input['dryRun'] === undefined ? false : (input['dryRun'] as boolean);
  const confirmationProvided =
    input['confirmationProvided'] === undefined
      ? false
      : (input['confirmationProvided'] as boolean);
  return {
    ...(input['accountId'] === undefined ? {} : { accountId: input['accountId'] }),
    operationId: input['operationId'],
    arguments: argumentsValue,
    dryRun,
    confirmationProvided,
    ...(input['correlationId'] === undefined
      ? {}
      : { correlationId: input['correlationId'] as string }),
    ...(input['signal'] === undefined ? {} : { signal: input['signal'] as AbortSignal }),
    ...(deadline === undefined ? {} : { deadline }),
  };
}

function parseBatchRequest(input: unknown): {
  readonly operationId: unknown;
  readonly requests: readonly unknown[];
  readonly shared: Omit<ParsedRequest, 'operationId' | 'arguments'>;
} {
  if (!isObject(input)) throw new ExecutorValidationError('batch request is invalid');
  if (
    !hasOwn(input, 'operationId') ||
    Object.keys(input).some((key) => !EXECUTOR_BATCH_KEYS.has(key))
  ) {
    throw new ExecutorValidationError('batch request is invalid');
  }
  const keys = BATCH_KEYS.filter((key) => hasOwn(input, key));
  if (keys.length !== 1 || !Array.isArray(input[keys[0]!])) {
    throw new ExecutorValidationError('batch items are invalid');
  }
  if (hasOwn(input, 'dryRun') && typeof input['dryRun'] !== 'boolean') {
    throw new ExecutorValidationError('dry-run flag is invalid');
  }
  if (hasOwn(input, 'confirmationProvided') && typeof input['confirmationProvided'] !== 'boolean') {
    throw new ExecutorValidationError('confirmation flag is invalid');
  }
  if (hasOwn(input, 'correlationId') && typeof input['correlationId'] !== 'string') {
    throw new ExecutorValidationError('correlation ID is invalid');
  }
  if (
    typeof input['correlationId'] === 'string' &&
    (input['correlationId'].length === 0 || input['correlationId'].length > 128)
  ) {
    throw new ExecutorValidationError('correlation ID is invalid');
  }
  if (hasOwn(input, 'signal') && !isAbortSignal(input['signal'])) {
    throw new ExecutorValidationError('cancellation signal is invalid');
  }
  if (input['accountId'] !== undefined && !AccountIdSchema.safeParse(input['accountId']).success) {
    throw new ExecutorValidationError('account ID is invalid');
  }
  const deadline = input['deadline'] === undefined ? undefined : parseDeadline(input['deadline']);
  const dryRun = input['dryRun'] === undefined ? false : (input['dryRun'] as boolean);
  const confirmationProvided =
    input['confirmationProvided'] === undefined
      ? false
      : (input['confirmationProvided'] as boolean);
  return {
    operationId: input['operationId'],
    requests: input[keys[0]!] as readonly unknown[],
    shared: {
      ...(input['accountId'] === undefined ? {} : { accountId: input['accountId'] }),
      dryRun,
      confirmationProvided,
      ...(input['correlationId'] === undefined
        ? {}
        : { correlationId: input['correlationId'] as string }),
      ...(input['signal'] === undefined ? {} : { signal: input['signal'] as AbortSignal }),
      ...(deadline === undefined ? {} : { deadline }),
    },
  };
}

function correlationFor(request: ParsedRequest, createCorrelationId: () => string): string {
  if (request.correlationId !== undefined) return request.correlationId;
  const generated = createCorrelationId();
  return typeof generated === 'string' && generated.length > 0 && generated.length <= 128
    ? generated
    : randomUUID();
}

function correlationFromUnknown(input: unknown): string {
  if (!isObject(input)) return randomUUID();
  const value = input['correlationId'];
  return typeof value === 'string' && value.length > 0 && value.length <= 128
    ? value
    : randomUUID();
}

function scalarText(value: unknown, label: string): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value === 'boolean') return String(value);
  throw new ExecutorValidationError(`${label} must be a scalar`);
}

function argumentsObject(value: unknown): Record<string, unknown> {
  if (!isObject(value)) throw new ExecutorValidationError('execution arguments must be an object');
  return value;
}

function jsonMediaType(mediaType: string | null | undefined): boolean {
  if (mediaType === undefined || mediaType === null) return false;
  const value = mediaType.toLowerCase().split(';', 1)[0] ?? '';
  return value === 'application/json' || value.endsWith('+json');
}

function safeHeaderName(name: string): boolean {
  return /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/u.test(name);
}

function safeHeaderValue(value: string): boolean {
  return ![...value].some((character) => {
    const codePoint = character.codePointAt(0);
    return codePoint !== undefined && (codePoint <= 0x1f || codePoint === 0x7f);
  });
}

function pathValue(value: unknown, name: string): string {
  return encodeURIComponent(scalarText(value, `path parameter ${name}`));
}

function queryValues(value: unknown, name: string, repeated: boolean, nullable: boolean): string[] {
  if (value === null) {
    if (!nullable) throw new ExecutorValidationError(`query parameter ${name} cannot be null`);
    return [''];
  }
  if (Array.isArray(value)) {
    if (!repeated) throw new ExecutorValidationError(`query parameter ${name} cannot repeat`);
    return value.map((item) => scalarText(item, `query parameter ${name}`));
  }
  return [scalarText(value, `query parameter ${name}`)];
}

function compiledPath(operation: RegistryOperation, args: Record<string, unknown>): string {
  let path = operation.metadata.path;
  for (const parameter of operation.request.parameters) {
    if (parameter.location !== 'path') continue;
    if (!hasOwn(args, parameter.name) || args[parameter.name] === undefined) {
      throw new ExecutorValidationError(`path parameter ${parameter.name} is missing`);
    }
    const marker = `{${parameter.name}}`;
    if (!path.includes(marker)) {
      throw new ExecutorValidationError(
        `path parameter ${parameter.name} is not in the operation path`,
      );
    }
    path = path.split(marker).join(pathValue(args[parameter.name], parameter.name));
  }
  if (path.includes('{') || path.includes('}')) {
    throw new ExecutorValidationError('operation path contains an unresolved parameter');
  }
  return path;
}

function formBody(value: unknown): URLSearchParams {
  const body = argumentsObject(value);
  const result = new URLSearchParams();
  for (const name of Object.keys(body).sort()) {
    const item = body[name];
    if (item === undefined) continue;
    if (Array.isArray(item)) {
      for (const repeated of item) result.append(name, scalarText(repeated, `body field ${name}`));
    } else {
      result.append(name, scalarText(item, `body field ${name}`));
    }
  }
  return result;
}

function appendPart(chunks: Uint8Array[], value: string | Uint8Array): void {
  chunks.push(typeof value === 'string' ? new TextEncoder().encode(value) : value);
}

function multipartBody(
  operationId: string,
  value: unknown,
  declaredMediaType: string,
): { readonly body: Uint8Array; readonly mediaType: string } {
  const body = argumentsObject(value);
  const boundary = `amocli-${createHash('sha256').update(operationId).digest('hex').slice(0, 24)}`;
  const chunks: Uint8Array[] = [];
  for (const name of Object.keys(body).sort()) {
    if (!safeHeaderName(name))
      throw new ExecutorValidationError(`multipart field ${name} is invalid`);
    const values = Array.isArray(body[name]) ? (body[name] as readonly unknown[]) : [body[name]];
    for (const item of values) {
      appendPart(chunks, `--${boundary}\r\n`);
      if (isObject(item) && item['bytes'] instanceof Uint8Array) {
        const filename = scalarText(item['filename'], `file field ${name} filename`);
        const mediaType = scalarText(item['mediaType'], `file field ${name} media type`);
        if (!safeHeaderValue(filename) || filename.includes('"') || !safeHeaderValue(mediaType)) {
          throw new ExecutorValidationError(`file field ${name} is invalid`);
        }
        appendPart(
          chunks,
          `Content-Disposition: form-data; name="${name}"; filename="${filename}"\r\n`,
        );
        appendPart(chunks, `Content-Type: ${mediaType}\r\n\r\n`);
        appendPart(chunks, item['bytes']);
      } else {
        appendPart(chunks, `Content-Disposition: form-data; name="${name}"\r\n\r\n`);
        appendPart(chunks, item === null ? 'null' : scalarText(item, `body field ${name}`));
      }
      appendPart(chunks, '\r\n');
    }
  }
  appendPart(chunks, `--${boundary}--\r\n`);
  const size = chunks.reduce((total, chunk) => total + chunk.byteLength, 0);
  const result = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { body: result, mediaType: `${declaredMediaType.split(';', 1)[0]}; boundary=${boundary}` };
}

function compileRequest(
  operation: RegistryOperation,
  value: unknown,
  accountId: AccountId,
  signal: AbortSignal,
  retryPolicy: RetryPolicy | undefined,
): TransportRequest {
  const args = argumentsObject(value);
  const query: Record<string, string | readonly string[]> = {};
  const headers: Record<string, string> = {};
  for (const parameter of operation.request.parameters) {
    if (parameter.location === 'path') continue;
    if (!hasOwn(args, parameter.name) || args[parameter.name] === undefined) {
      if (parameter.required) {
        throw new ExecutorValidationError(
          `${parameter.location} parameter ${parameter.name} is missing`,
        );
      }
      continue;
    }
    if (parameter.location === 'query') {
      const values = queryValues(
        args[parameter.name],
        parameter.name,
        parameter.repeated,
        parameter.nullable,
      );
      query[parameter.name] = parameter.repeated ? values : values[0]!;
      continue;
    }
    if (
      !safeHeaderName(parameter.name) ||
      parameter.name.toLowerCase() === 'authorization' ||
      parameter.name.toLowerCase() === 'host'
    ) {
      throw new ExecutorValidationError(
        `header parameter ${parameter.name} is not caller-controlled`,
      );
    }
    const headerValue = scalarText(args[parameter.name], `header parameter ${parameter.name}`);
    if (!safeHeaderValue(headerValue))
      throw new ExecutorValidationError(`header parameter ${parameter.name} is invalid`);
    headers[parameter.name] = headerValue;
  }
  const requestBody = operation.request.body;
  if (
    requestBody !== null &&
    requestBody.required &&
    (!hasOwn(args, 'body') || args['body'] === undefined)
  ) {
    throw new ExecutorValidationError('request body is missing');
  }
  let body: string | Uint8Array | URLSearchParams | undefined;
  let contentType: string | undefined;
  if (requestBody !== null && hasOwn(args, 'body') && args['body'] !== undefined) {
    contentType = requestBody.mediaType;
    const mediaType = requestBody.mediaType.toLowerCase();
    if (jsonMediaType(requestBody.mediaType)) {
      let serialized: string | undefined;
      try {
        serialized = JSON.stringify(args['body']);
      } catch {
        throw new ExecutorValidationError('request body cannot be serialized');
      }
      if (serialized === undefined)
        throw new ExecutorValidationError('request body cannot be serialized');
      body = serialized;
    } else if (mediaType.startsWith('application/x-www-form-urlencoded')) {
      body = formBody(args['body']);
    } else if (mediaType.startsWith('multipart/form-data')) {
      const multipart = multipartBody(operation.metadata.id, args['body'], requestBody.mediaType);
      body = multipart.body;
      contentType = multipart.mediaType;
    } else if (args['body'] instanceof Uint8Array) {
      body = args['body'];
    } else {
      let serialized: string | undefined;
      try {
        serialized = JSON.stringify(args['body']);
      } catch {
        throw new ExecutorValidationError('request body cannot be serialized');
      }
      if (serialized === undefined)
        throw new ExecutorValidationError('request body cannot be serialized');
      body = serialized;
    }
  }
  if (contentType !== undefined) headers['content-type'] = contentType;
  if (operation.response !== null) headers['accept'] = operation.response.mediaType;
  const method = operation.metadata.method;
  if (method === 'ANY') throw new ExecutorValidationError('operation method is not callable');
  return {
    accountId,
    method,
    path: compiledPath(operation, args),
    effect: operation.metadata.risk.effect,
    operationId: operation.metadata.id,
    signal,
    ...(Object.keys(query).length === 0 ? {} : { query }),
    ...(Object.keys(headers).length === 0 ? {} : { headers }),
    ...(body === undefined ? {} : { body }),
    ...(retryPolicy === undefined ? {} : { retryPolicy }),
  };
}

function responseError(response: BoundedHttpResponse, read: boolean): NormalizedError | undefined {
  if (response.status >= 200 && response.status < 300) return undefined;
  if (response.status === 401 || response.status === 403) {
    return executorError(
      ERROR_CODES.AUTHENTICATION_ERROR,
      'never',
      response.status,
      'upstream-authentication',
    );
  }
  if (response.status === 402) return unavailableResultError('upstream-feature-unavailable');
  if (response.status === 408) {
    return executorError(
      ERROR_CODES.TIMEOUT,
      read ? 'safe' : 'never',
      response.status,
      'upstream-timeout',
    );
  }
  if (response.status === 429) {
    return executorError(
      ERROR_CODES.THROTTLED,
      read ? 'safe' : 'never',
      response.status,
      'upstream-throttled',
    );
  }
  return executorError(ERROR_CODES.UPSTREAM_FAILURE, 'never', response.status, 'upstream-status');
}

function normalizeResponse(
  operation: RegistryOperation,
  response: BoundedHttpResponse,
): ResultEnvelope {
  const error = responseError(response, operation.metadata.risk.effect === 'read');
  if (error !== undefined) return errorResult(operation.metadata.id, error);
  if (response.body.byteLength === 0) return successResult(operation.metadata.id);
  const contentType = response.headers.get('content-type');
  if (!jsonMediaType(contentType) && !jsonMediaType(operation.response?.mediaType)) {
    return successResult(operation.metadata.id, response.text().slice(0, 16_384));
  }
  let value: unknown;
  try {
    value = response.json();
  } catch {
    return errorResult(
      operation.metadata.id,
      executorError(
        ERROR_CODES.UPSTREAM_FAILURE,
        'never',
        response.status,
        'response-json-invalid',
      ),
    );
  }
  if (operation.response !== null && !validateJsonValue(value, operation.response.schema).success) {
    return errorResult(
      operation.metadata.id,
      executorError(
        ERROR_CODES.UPSTREAM_FAILURE,
        'never',
        response.status,
        'response-schema-invalid',
      ),
    );
  }
  const parsedValue = JsonValueSchema.safeParse(value);
  if (!parsedValue.success) {
    return errorResult(
      operation.metadata.id,
      executorError(
        ERROR_CODES.UPSTREAM_FAILURE,
        'never',
        response.status,
        'response-value-invalid',
      ),
    );
  }
  return successResult(operation.metadata.id, parsedValue.data);
}

function normalizeThrownError(
  error: unknown,
  mutation: boolean,
  dispatched: boolean,
): NormalizedError {
  const code = errorCodeFromUnknown(error);
  if (code !== undefined) {
    const rawStatus =
      error instanceof Error ? (error as Error & { status?: unknown }).status : undefined;
    const status =
      typeof rawStatus === 'number' && rawStatus >= 0 && rawStatus <= 599 ? rawStatus : undefined;
    if (code === ERROR_CODES.PARTIAL_BATCH) {
      return transportResultError(ERROR_CODES.UPSTREAM_FAILURE, mutation, status);
    }
    if (
      mutation &&
      dispatched &&
      (code === ERROR_CODES.TIMEOUT || code === ERROR_CODES.UPSTREAM_FAILURE)
    ) {
      return transportResultError(
        ERROR_CODES.UNKNOWN_OUTCOME,
        true,
        status,
        'mutation-dispatch-failure',
      );
    }
    return transportResultError(code, mutation, status);
  }
  if (error instanceof ExecutorValidationError)
    return validationResultError('transport-request-invalid');
  if (
    error instanceof Error &&
    (error.name === 'CredentialConfigurationError' || error.name === 'AuthenticationError')
  ) {
    return transportResultError(
      ERROR_CODES.AUTHENTICATION_ERROR,
      mutation,
      undefined,
      'credential-provider-failure',
    );
  }
  if (dispatched && mutation) {
    return transportResultError(
      ERROR_CODES.UNKNOWN_OUTCOME,
      true,
      undefined,
      'mutation-dispatch-failure',
    );
  }
  if (
    error instanceof DOMException &&
    (error.name === 'AbortError' || error.name === 'TimeoutError')
  ) {
    return transportResultError(ERROR_CODES.TIMEOUT, false, undefined, 'request-cancelled');
  }
  return transportResultError(
    ERROR_CODES.UPSTREAM_FAILURE,
    mutation,
    undefined,
    'transport-failure',
  );
}

function signalControl(
  parent: AbortSignal | undefined,
  deadline: Deadline | undefined,
  now: () => number,
): SignalControl {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const abortFromParent = (): void => {
    controller.abort(parent?.reason ?? new DOMException('aborted', 'AbortError'));
  };
  if (parent?.aborted) abortFromParent();
  else parent?.addEventListener('abort', abortFromParent, { once: true });
  if (deadline !== undefined) {
    const remaining = deadline.deadlineAt - safeNow(now);
    if (remaining <= 0) controller.abort(new DOMException('deadline exceeded', 'TimeoutError'));
    else
      timer = setTimeout(
        () => controller.abort(new DOMException('deadline exceeded', 'TimeoutError')),
        Math.min(remaining, 2_147_483_647),
      );
  }
  return {
    signal: controller.signal,
    close: () => {
      if (timer !== undefined) clearTimeout(timer);
      parent?.removeEventListener('abort', abortFromParent);
    },
  };
}

function mutation(operation: RegistryOperation): boolean {
  return operation.metadata.method !== 'GET' || operation.metadata.risk.effect !== 'read';
}

function validatedBodyHasMutatingFields(value: unknown): boolean {
  if (!isObject(value) || !hasOwn(value, 'body') || value['body'] === undefined) return false;
  try {
    return extractMutatedFieldPaths({ body: value['body'] }).length > 0;
  } catch {
    return true;
  }
}

function isTransportMap(
  value: ExecutorTransportResolver,
): value is ReadonlyMap<ServiceOrigin, ExecutorTransport> {
  return (
    typeof value === 'object' && value !== null && 'get' in value && typeof value.get === 'function'
  );
}

function isHandlerMap(
  value: CustomWorkflowHandlers,
): value is ReadonlyMap<OperationId, CustomWorkflowHandler> {
  return (
    typeof value === 'object' && value !== null && 'get' in value && typeof value.get === 'function'
  );
}

function batchItem(result: ResultEnvelope, index: number): BatchItem {
  if (result.outcome === 'success') {
    return result.value === undefined
      ? { index, outcome: 'success' }
      : { index, outcome: 'success', value: result.value };
  }
  if (result.error.code === ERROR_CODES.UNKNOWN_OUTCOME) {
    return {
      index,
      outcome: 'unknown-outcome',
      error: executorError(
        ERROR_CODES.UNKNOWN_OUTCOME,
        'after-reconciliation',
        undefined,
        'batch-item-unknown',
      ),
    };
  }
  switch (result.error.code) {
    case ERROR_CODES.POLICY_DENIED:
      return {
        index,
        outcome: 'error',
        error: executorError(
          ERROR_CODES.POLICY_DENIED,
          'never',
          result.error.status,
          'batch-item-denied',
        ),
      };
    case ERROR_CODES.VALIDATION_ERROR:
      return {
        index,
        outcome: 'error',
        error: executorError(
          ERROR_CODES.VALIDATION_ERROR,
          'never',
          result.error.status,
          'batch-item-invalid',
        ),
      };
    case ERROR_CODES.AUTHENTICATION_ERROR:
      return {
        index,
        outcome: 'error',
        error: executorError(
          ERROR_CODES.AUTHENTICATION_ERROR,
          'never',
          result.error.status,
          'batch-item-authentication',
        ),
      };
    case ERROR_CODES.FEATURE_UNAVAILABLE:
      return {
        index,
        outcome: 'error',
        error: executorError(
          ERROR_CODES.FEATURE_UNAVAILABLE,
          'never',
          result.error.status,
          'batch-item-unavailable',
        ),
      };
    case ERROR_CODES.THROTTLED:
      return {
        index,
        outcome: 'error',
        error: executorError(
          ERROR_CODES.THROTTLED,
          'safe',
          result.error.status,
          'batch-item-throttled',
        ),
      };
    case ERROR_CODES.TIMEOUT:
      return {
        index,
        outcome: 'error',
        error: executorError(
          ERROR_CODES.TIMEOUT,
          'safe',
          result.error.status,
          'batch-item-timeout',
        ),
      };
    case ERROR_CODES.UPSTREAM_FAILURE:
      return {
        index,
        outcome: 'error',
        error: executorError(
          ERROR_CODES.UPSTREAM_FAILURE,
          'never',
          result.error.status,
          'batch-item-upstream',
        ),
      };
    default:
      return {
        index,
        outcome: 'error',
        error: executorError(ERROR_CODES.UPSTREAM_FAILURE, 'never', undefined, 'batch-item-failed'),
      };
  }
}

function resultError(result: ResultEnvelope | undefined): NormalizedError | undefined {
  return result === undefined || result.outcome === 'success' ? undefined : result.error;
}

function freezePrepared(item: PreparedItem): PreparedItem {
  if (item.transportRequest !== undefined) {
    if (item.transportRequest.headers !== undefined) Object.freeze(item.transportRequest.headers);
    if (item.transportRequest.query !== undefined) Object.freeze(item.transportRequest.query);
    Object.freeze(item.transportRequest);
  }
  return Object.freeze(item);
}

function isUnknownOutcome(result: ResultEnvelope): boolean {
  return result.outcome !== 'success' && result.error.code === ERROR_CODES.UNKNOWN_OUTCOME;
}

function aggregateAuditOutcome(
  results: readonly ItemExecution[],
  dispatchedCount: number,
  dryRun: boolean,
): AuditMetadata['outcome'] {
  if (dryRun) return 'allowed';
  if (results.some((item) => isUnknownOutcome(item.result))) {
    return 'dispatched';
  }
  if (dispatchedCount > 0 && results.every((item) => item.result.outcome === 'success')) {
    return 'completed';
  }
  if (dispatchedCount > 0) return 'failed';
  if (
    results.length > 0 &&
    results.every((item) => {
      if (item.result.outcome !== 'error') return false;
      return new Set<string>([
        ERROR_CODES.POLICY_DENIED,
        ERROR_CODES.VALIDATION_ERROR,
        ERROR_CODES.FEATURE_UNAVAILABLE,
      ]).has(item.result.error.code);
    })
  ) {
    return 'denied';
  }
  return 'failed';
}

function aggregateResult(
  operationId: OperationId,
  executions: readonly ItemExecution[],
): ResultEnvelope {
  const successful = executions.filter((item) => item.result.outcome === 'success').length;
  if (successful === executions.length) {
    return successResult(operationId, {
      items: executions.map((item) =>
        item.result.outcome === 'success' ? (item.result.value ?? null) : null,
      ),
    });
  }
  if (successful === 0) {
    const unknown = executions.find((item) => isUnknownOutcome(item.result));
    return errorResult(
      operationId,
      resultError(unknown?.result) ??
        resultError(executions[0]?.result) ??
        validationResultError('batch-failed'),
    );
  }
  return partialResult(
    operationId,
    executions.map((item, index) => batchItem(item.result, index)),
  );
}

function normalizeFeatureGatedError(
  operation: RegistryOperation,
  error: NormalizedError,
): NormalizedError {
  if (
    operation.metadata.availability === 'feature-gated' &&
    (error.status === 402 || error.status === 403) &&
    error.code !== ERROR_CODES.FEATURE_UNAVAILABLE
  ) {
    return executorError(
      ERROR_CODES.FEATURE_UNAVAILABLE,
      'never',
      error.status,
      'upstream-feature-unavailable',
    );
  }
  return error;
}

function customFailure(
  operation: RegistryOperation,
  error: unknown,
  observedDispatch: boolean,
): NormalizedError {
  const normalized = normalizeFeatureGatedError(
    operation,
    normalizeThrownError(error, mutation(operation), observedDispatch),
  );
  if (observedDispatch && mutation(operation) && normalized.code !== ERROR_CODES.UNKNOWN_OUTCOME) {
    return executorError(
      ERROR_CODES.UNKNOWN_OUTCOME,
      'after-reconciliation',
      undefined,
      'custom-workflow-dispatch-failure',
    );
  }
  return normalized;
}

function customWorkflowResult(
  operation: RegistryOperation,
  result: ResultEnvelope,
): ResultEnvelope {
  if (result.outcome === 'success') return result;
  const normalizedError = normalizeFeatureGatedError(operation, result.error);
  return normalizedError === result.error
    ? result
    : errorResult(operation.metadata.id, normalizedError);
}

function customResult(
  operation: RegistryOperation,
  output: CustomWorkflowExecution | ResultEnvelope,
  observedDispatch: boolean,
): ItemExecution {
  const objectOutput = objectRecord(output);
  const candidate =
    objectOutput !== undefined && hasOwn(objectOutput, 'result') ? objectOutput['result'] : output;
  const indicatedDispatch =
    objectOutput !== undefined && hasOwn(objectOutput, 'dispatched')
      ? objectOutput['dispatched']
      : undefined;
  const reportedDispatch = indicatedDispatch === true;
  const dispatched = observedDispatch || reportedDispatch;
  const parsed = ResultEnvelopeSchema.safeParse(candidate);
  if (!parsed.success || parsed.data.operationId !== operation.metadata.id) {
    return {
      result: errorResult(
        operation.metadata.id,
        dispatched && mutation(operation)
          ? executorError(
              ERROR_CODES.UNKNOWN_OUTCOME,
              'after-reconciliation',
              undefined,
              'custom-workflow-dispatch-failure',
            )
          : validationResultError('custom-workflow-result-invalid'),
      ),
      dispatched,
    };
  }
  const normalizedResult = redactResult(customWorkflowResult(operation, parsed.data));
  return { result: normalizedResult, dispatched };
}

export class OperationExecutorService implements OperationExecutorApi {
  readonly #registry: Registry;
  readonly #account: AccountConfig;
  readonly #credentialProvider: AccountSetup['credentialProvider'] | undefined;
  readonly #transport: ExecutorTransportResolver;
  readonly #customWorkflowHandlers: CustomWorkflowHandlers | undefined;
  readonly #mutationFieldExtractors: ReadonlyMap<OperationId, MutationFieldExtractor>;
  readonly #authorUserId: number | undefined;
  readonly #audit: AuditEventSink;
  readonly #rateLimiter: RateLimiter;
  readonly #retryPolicy: RetryPolicy;
  readonly #now: () => number;
  readonly #createCorrelationId: () => string;

  constructor(options: OperationExecutorOptions) {
    if (options.transport !== undefined && options.transportResolver !== undefined) {
      throw new ExecutorConfigurationError('transport resolver is configured more than once');
    }
    if (options.audit !== undefined && options.auditSink !== undefined) {
      throw new ExecutorConfigurationError('audit sink is configured more than once');
    }
    const accountInput = options.accountSetup ?? options.account;
    if (accountInput === undefined) throw new ExecutorConfigurationError('account is required');
    const account = this.trustedAccount(accountInput);
    this.#account = account.config;
    this.#credentialProvider = account.credentialProvider;
    validateRegistry(options.registry);
    this.#registry = deepFreeze(options.registry);
    this.#rateLimiter = options.rateLimiter ?? createRateLimiter();
    this.#retryPolicy =
      options.retryPolicy === undefined
        ? DEFAULT_READ_RETRY_POLICY
        : deepFreeze(RetryPolicySchema.parse(options.retryPolicy));
    this.#customWorkflowHandlers = options.customWorkflowHandlers;
    this.#mutationFieldExtractors = normalizeMutationFieldExtractors(
      options.mutationFieldExtractors,
    );
    this.#authorUserId = options.authorUserId;
    this.#audit = options.audit ?? options.auditSink ?? createMemoryAuditSink({ maxEvents: 2_048 });
    this.#now = options.now ?? Date.now;
    this.#createCorrelationId = options.createCorrelationId ?? randomUUID;
    const resolver = options.transportResolver ?? options.transport;
    if (resolver === undefined) {
      if (this.#credentialProvider === undefined) {
        throw new ExecutorConfigurationError('transport is required');
      }
      this.#transport = createSafeHttpTransport({
        account: this.#account,
        credentials: this.#credentialProvider,
      });
    } else {
      this.#transport = resolver;
    }
  }

  private trustedAccount(input: ExecutorAccount): TrustedAccount {
    if (
      isObject(input) &&
      hasOwn(input, 'config') &&
      hasOwn(input, 'binding') &&
      hasOwn(input, 'credentialProvider')
    ) {
      const setup = input as unknown as AccountSetup;
      const config = parseAccountConfig(setup.config);
      setup.binding.assert(config.identity.accountId);
      return { config, binding: setup.binding, credentialProvider: setup.credentialProvider };
    }
    const config = parseAccountConfig(input);
    return { config, binding: bindAccountId(config.identity.accountId) };
  }

  private transportFor(serviceOrigin: ServiceOrigin): ExecutorTransport {
    if (typeof this.#transport === 'function') {
      const transport = this.#transport(serviceOrigin);
      if (transport === undefined)
        throw new ExecutorValidationError('service transport is unavailable');
      return transport;
    }
    if (isTransportMap(this.#transport)) {
      const transport = this.#transport.get(serviceOrigin);
      if (transport === undefined)
        throw new ExecutorValidationError('service transport is unavailable');
      return transport;
    }
    if (
      this.#transport.hostPolicy !== undefined &&
      this.#transport.hostPolicy.serviceOrigin !== serviceOrigin
    ) {
      throw new ExecutorValidationError('transport service origin does not match the registry');
    }
    return this.#transport;
  }

  private customWorkflow(operationId: OperationId): CustomWorkflowHandler | undefined {
    const handlers = this.#customWorkflowHandlers;
    if (handlers === undefined) return undefined;
    const handler = isHandlerMap(handlers)
      ? handlers.get(operationId)
      : Object.hasOwn(handlers, operationId)
        ? handlers[operationId]
        : undefined;
    return typeof handler === 'function' ? handler : undefined;
  }

  private unavailable(
    operation: RegistryOperation,
    handler: CustomWorkflowHandler | undefined,
  ): NormalizedError | undefined {
    const implementation = operation.metadata.implementation;
    const hasCustomWorkflow = implementation === 'custom-workflow' && handler !== undefined;
    const reason = !operation.dispatchable
      ? 'operation-not-dispatchable'
      : operation.metadata.scope !== 'included'
        ? 'operation-out-of-scope'
        : operation.metadata.availability === 'feature-gated' && !hasCustomWorkflow
          ? 'availability-feature-gated'
          : operation.metadata.availability === 'unknown'
            ? 'availability-unknown'
            : operation.metadata.risk.effect === 'unknown'
              ? 'risk-classification-unknown'
              : implementation !== 'implemented' && !hasCustomWorkflow
                ? 'operation-unavailable'
                : undefined;
    if (reason === undefined) return undefined;
    return unavailableResultError(reason, {
      implementation,
      availability: operation.metadata.availability,
      scope: operation.metadata.scope,
      verification: operation.metadata.verification,
    });
  }

  private async finish(result: ResultEnvelope, context: AuditContext): Promise<ResultEnvelope> {
    const safeResult = redactResult(result, {
      recognizedSecrets: resultRedactionSecrets(context.recognizedSecrets),
    });
    const completedAt = safeNow(this.#now);
    const error = resultError(safeResult);
    const event: AuditMetadata = {
      version: 1,
      timestamp: safeTimestamp(completedAt),
      correlationId: context.correlationId,
      accountId: context.accountId,
      operationId: auditOperationId(context.operationId),
      outcome: context.auditOutcome,
      ...(error === undefined ? {} : { errorCode: error.code }),
      ...(context.response === undefined
        ? {}
        : {
            httpStatus: context.response.status,
            attempt: context.response.attempts,
            byteCount: context.response.body.byteLength,
          }),
      durationMs: Math.max(0, Math.floor(completedAt - context.startedAt)),
      itemCount: context.itemCount,
    };
    await appendAuditEvent(this.#audit, event, {
      recognizedSecrets: auditRedactionSecrets(context.recognizedSecrets),
    });
    return safeResult;
  }

  private prepare(request: ParsedRequest, startedAt: number): PreparedItem | PreflightFailure {
    const operationId = operationIdFor(request.operationId);
    const operation = lookupOperation(this.#registry, request.operationId);
    if (operation === undefined) {
      return {
        operationId,
        result: errorResult(operationId, validationResultError('unknown-operation')),
      };
    }
    if (!isSafeDataTree(request.arguments)) {
      return {
        operationId: operation.metadata.id,
        result: errorResult(operation.metadata.id, validationResultError('arguments-invalid')),
      };
    }
    const requestedArguments = cloneSafeDataTree(request.arguments);
    const safeArguments = deepFreeze(
      this.#authorUserId === undefined
        ? requestedArguments
        : recordAuthor(operation.metadata.id, requestedArguments, this.#authorUserId),
    );
    const validation = validateOperationInput(this.#registry, operation.metadata.id, safeArguments);
    if (!validation.success) {
      return {
        operationId: operation.metadata.id,
        result: errorResult(operation.metadata.id, validationResultError('arguments-invalid')),
      };
    }
    const handler = this.customWorkflow(operation.metadata.id);
    const preparedRequest = Object.freeze({ ...request, arguments: safeArguments });
    let selectedFields: readonly string[] | undefined;
    if (operation.dispatchable && mutation(operation)) {
      const fieldExtractor = this.#mutationFieldExtractors.get(operation.metadata.id);
      if (fieldExtractor === undefined) {
        return {
          operationId: operation.metadata.id,
          result: errorResult(
            operation.metadata.id,
            validationResultError('mutation-fields-extractor-required'),
          ),
        };
      }
      try {
        selectedFields = normalizeMutatedFieldPaths(fieldExtractor(safeArguments, operation));
      } catch {
        return {
          operationId: operation.metadata.id,
          result: errorResult(
            operation.metadata.id,
            validationResultError('mutation-fields-invalid'),
          ),
        };
      }
      if (
        selectedFields.length === 0 &&
        (operation.request.body === null || validatedBodyHasMutatingFields(safeArguments))
      ) {
        return {
          operationId: operation.metadata.id,
          result: errorResult(
            operation.metadata.id,
            validationResultError('mutation-fields-empty'),
          ),
        };
      }
    }
    const accountId = request.accountId ?? this.#account.identity.accountId;
    if (accountId !== this.#account.identity.accountId) {
      return {
        operationId: operation.metadata.id,
        result: errorResult(
          operation.metadata.id,
          validationResultError('account-binding-mismatch'),
        ),
      };
    }
    const confirmation = classifyConfirmation(operation);
    const unavailable = this.unavailable(operation, handler);
    if (unavailable !== undefined) {
      return {
        operationId: operation.metadata.id,
        result: errorResult(operation.metadata.id, unavailable),
      };
    }
    if (confirmation.required && !request.confirmationProvided && !request.dryRun) {
      return {
        operationId: operation.metadata.id,
        result: errorResult(operation.metadata.id, confirmationRequiredError()),
      };
    }
    const rateLimitKey = `${accountId}\u0000${operation.metadata.id}\u0000${confirmation.externalEffect}`;
    if (!this.#rateLimiter.check(rateLimitKey, confirmation.rateLimit, startedAt, false)) {
      return {
        operationId: operation.metadata.id,
        result: errorResult(
          operation.metadata.id,
          executorError(ERROR_CODES.THROTTLED, 'never', 429, 'server-rate-limit-exceeded'),
        ),
      };
    }
    if (
      request.signal?.aborted ||
      (request.deadline !== undefined && request.deadline.deadlineAt <= startedAt)
    ) {
      return {
        operationId: operation.metadata.id,
        result: errorResult(
          operation.metadata.id,
          executorError(
            ERROR_CODES.TIMEOUT,
            mutation(operation) ? 'never' : 'safe',
            undefined,
            'pre-dispatch-cancellation',
          ),
        ),
      };
    }
    if (request.dryRun) {
      return freezePrepared({
        request: preparedRequest,
        operation,
        operationId: operation.metadata.id,
        confirmation,
        rateLimitKey,
        ...(handler === undefined ? {} : { customWorkflow: handler }),
      });
    }
    if (handler !== undefined) {
      return freezePrepared({
        request: preparedRequest,
        operation,
        operationId: operation.metadata.id,
        confirmation,
        rateLimitKey,
        customWorkflow: handler,
      });
    }
    const transport = this.transportFor(operation.metadata.auth.serviceOrigin);
    const preflightSignal = new AbortController().signal;
    const transportRequest = compileRequest(
      operation,
      safeArguments,
      this.#account.identity.accountId,
      preflightSignal,
      operation.metadata.method === 'GET' && operation.metadata.risk.effect === 'read'
        ? this.#retryPolicy
        : undefined,
    );
    return freezePrepared({
      request: preparedRequest,
      operation,
      operationId: operation.metadata.id,
      confirmation,
      rateLimitKey,
      transport,
      transportRequest,
    });
  }

  private commit(prepared: PreparedItem, startedAt: number): NormalizedError | undefined {
    return this.#rateLimiter.check(
      prepared.rateLimitKey,
      prepared.confirmation.rateLimit,
      startedAt,
      true,
    )
      ? undefined
      : executorError(ERROR_CODES.THROTTLED, 'never', 429, 'server-rate-limit-exceeded');
  }

  private async dispatchPrepared(
    prepared: PreparedItem,
    startedAt: number,
  ): Promise<ItemExecution> {
    if (prepared.request.dryRun) {
      return {
        result: successResult(prepared.operationId, {
          dryRun: true,
          wouldDispatch: false,
          readsPerformed: false,
        }),
        dispatched: false,
      };
    }
    const committedError = this.commit(prepared, startedAt);
    if (committedError !== undefined) {
      return { result: errorResult(prepared.operationId, committedError), dispatched: false };
    }
    const signals = signalControl(prepared.request.signal, prepared.request.deadline, this.#now);
    try {
      if (signals.signal.aborted) {
        return {
          result: errorResult(
            prepared.operationId,
            executorError(
              ERROR_CODES.TIMEOUT,
              mutation(prepared.operation) ? 'never' : 'safe',
              undefined,
              'pre-dispatch-cancellation',
            ),
          ),
          dispatched: false,
        };
      }
      let observedDispatch = false;
      const observer: TransportDispatchObserver = {
        onDispatch: () => {
          observedDispatch = true;
        },
      };
      if (prepared.customWorkflow !== undefined) {
        try {
          const output = await prepared.customWorkflow({
            operation: prepared.operation,
            arguments: prepared.request.arguments,
            accountId: this.#account.identity.accountId,
            signal: signals.signal,
            observer,
          });
          return customResult(prepared.operation, output, observedDispatch);
        } catch (error) {
          const normalized = customFailure(prepared.operation, error, observedDispatch);
          return {
            result: errorResult(prepared.operationId, normalized),
            dispatched: observedDispatch,
          };
        }
      }
      if (prepared.transport === undefined || prepared.transportRequest === undefined) {
        return {
          result: errorResult(
            prepared.operationId,
            unavailableResultError('transport-unavailable'),
          ),
          dispatched: false,
        };
      }
      try {
        const response = await prepared.transport.request(
          { ...prepared.transportRequest, signal: signals.signal },
          observer,
        );
        observedDispatch = true;
        if (signals.signal.aborted) {
          const normalized = normalizeThrownError(
            signals.signal.reason,
            mutation(prepared.operation),
            observedDispatch,
          );
          return { result: errorResult(prepared.operationId, normalized), dispatched: true };
        }
        return {
          result: normalizeResponse(prepared.operation, response),
          dispatched: true,
          response,
        };
      } catch (error) {
        const code = errorCodeFromUnknown(error);
        const dispatched = observedDispatch || code === ERROR_CODES.UNKNOWN_OUTCOME;
        return {
          result: errorResult(
            prepared.operationId,
            normalizeThrownError(error, mutation(prepared.operation), dispatched),
          ),
          dispatched,
        };
      }
    } finally {
      signals.close();
    }
  }

  async execute(input: unknown): Promise<ResultEnvelope> {
    const startedAt = safeNow(this.#now);
    const rawOperationId = isObject(input) ? input['operationId'] : undefined;
    const initialOperationId = operationIdFor(rawOperationId);
    const secretScan = recognizedSecretsForRequest(this.#registry, input, rawOperationId);
    const recognizedSecrets = secretScan.recognizedSecrets;
    if (!secretScan.complete) {
      return this.finish(
        errorResult(initialOperationId, validationResultError('request-invalid')),
        {
          startedAt,
          accountId: this.#account.identity.accountId,
          operationId: initialOperationId,
          correlationId: randomUUID(),
          itemCount: 0,
          auditOutcome: 'denied',
          recognizedSecrets: [],
        },
      );
    }
    try {
      const request = parseExecutionRequest(input);
      const prepared = this.prepare(request, startedAt);
      if ('result' in prepared) {
        return this.finish(prepared.result, {
          startedAt,
          accountId: this.#account.identity.accountId,
          operationId: prepared.operationId,
          correlationId: correlationFor(request, this.#createCorrelationId),
          itemCount: 0,
          auditOutcome: 'denied',
          recognizedSecrets,
        });
      }
      const execution = await this.dispatchPrepared(prepared, startedAt);
      return this.finish(execution.result, {
        startedAt,
        accountId: this.#account.identity.accountId,
        operationId: prepared.operationId,
        correlationId: correlationFor(request, this.#createCorrelationId),
        itemCount: execution.dispatched ? 1 : 0,
        ...(execution.response === undefined ? {} : { response: execution.response }),
        auditOutcome: request.dryRun
          ? 'allowed'
          : execution.dispatched && execution.result.outcome === 'success'
            ? 'completed'
            : execution.dispatched && isUnknownOutcome(execution.result)
              ? 'dispatched'
              : 'failed',
        recognizedSecrets,
      });
    } catch (error) {
      return this.finish(
        errorResult(
          initialOperationId,
          validationResultError(
            error instanceof ExecutorValidationError ? 'request-invalid' : 'executor-failure',
          ),
        ),
        {
          startedAt,
          accountId: this.#account.identity.accountId,
          operationId: initialOperationId,
          correlationId: correlationFromUnknown(input),
          itemCount: 0,
          auditOutcome: 'denied',
          recognizedSecrets,
        },
      );
    }
  }

  async executeBatch(input: unknown): Promise<ResultEnvelope> {
    const startedAt = safeNow(this.#now);
    const initialOperationId = operationIdFor(isObject(input) ? input['operationId'] : undefined);
    const secretScan = recognizedSecretsForBatch(this.#registry, input);
    const recognizedSecrets = secretScan.recognizedSecrets;
    if (!secretScan.complete) {
      return this.finish(errorResult(initialOperationId, validationResultError('batch-invalid')), {
        startedAt,
        accountId: this.#account.identity.accountId,
        operationId: initialOperationId,
        correlationId: randomUUID(),
        itemCount: 0,
        auditOutcome: 'denied',
        recognizedSecrets: [],
      });
    }
    let executions: ItemExecution[] | undefined;
    try {
      const batch = parseBatchRequest(input);
      const operationId = operationIdFor(batch.operationId);
      const shared = batch.shared;
      const correlationId = correlationFor(
        { operationId: batch.operationId, arguments: {}, ...shared },
        this.#createCorrelationId,
      );
      if (batch.requests.length === 0 || batch.requests.length > 1000) {
        return this.finish(
          errorResult(
            operationId,
            validationResultError(batch.requests.length === 0 ? 'batch-empty' : 'batch-too-large'),
          ),
          {
            startedAt,
            accountId: this.#account.identity.accountId,
            operationId,
            correlationId,
            itemCount: 0,
            auditOutcome: 'denied',
            recognizedSecrets,
          },
        );
      }
      const preparedItems: Array<PreparedItem | PreflightFailure> = [];
      for (const item of batch.requests) {
        const itemRequest =
          isObject(item) && hasOwn(item, 'operationId')
            ? { ...item, ...shared }
            : { operationId: batch.operationId, arguments: item, ...shared };
        if (
          isObject(item) &&
          hasOwn(item, 'operationId') &&
          item['operationId'] !== batch.operationId
        ) {
          preparedItems.push({
            operationId,
            result: errorResult(operationId, validationResultError('batch-operation-mismatch')),
          });
          continue;
        }
        try {
          const parsed = parseExecutionRequest(itemRequest);
          preparedItems.push(this.prepare(parsed, startedAt));
        } catch {
          preparedItems.push({
            operationId,
            result: errorResult(operationId, validationResultError('batch-item-invalid')),
          });
        }
      }
      const preflightFailure = preparedItems.find(
        (item): item is PreflightFailure => 'result' in item,
      );
      if (preflightFailure !== undefined) {
        return this.finish(preflightFailure.result, {
          startedAt,
          accountId: this.#account.identity.accountId,
          operationId: preflightFailure.operationId,
          correlationId,
          itemCount: 0,
          auditOutcome: 'denied',
          recognizedSecrets,
        });
      }
      const prepared = Object.freeze(preparedItems as PreparedItem[]);
      if (shared.dryRun) {
        const dryRunResult = successResult(operationId, {
          dryRun: true,
          wouldDispatch: false,
          readsPerformed: false,
        });
        return this.finish(dryRunResult, {
          startedAt,
          accountId: this.#account.identity.accountId,
          operationId,
          correlationId,
          itemCount: 0,
          auditOutcome: 'allowed',
          recognizedSecrets,
        });
      }
      executions = [];
      for (const item of prepared) {
        try {
          executions.push(await this.dispatchPrepared(item, startedAt));
        } catch (error) {
          const normalized = normalizeThrownError(error, mutation(item.operation), false);
          executions.push({ result: errorResult(item.operationId, normalized), dispatched: false });
        }
      }
      const completedExecutions = executions;
      const dispatchedCount = completedExecutions.filter((item) => item.dispatched).length;
      const result = aggregateResult(operationId, completedExecutions);
      return this.finish(result, {
        startedAt,
        accountId: this.#account.identity.accountId,
        operationId,
        correlationId,
        itemCount: dispatchedCount,
        auditOutcome: aggregateAuditOutcome(completedExecutions, dispatchedCount, false),
        recognizedSecrets,
      });
    } catch {
      if (executions !== undefined && executions.length > 0) {
        const dispatchedCount = executions.filter((item) => item.dispatched).length;
        const result = aggregateResult(initialOperationId, executions);
        return this.finish(result, {
          startedAt,
          accountId: this.#account.identity.accountId,
          operationId: initialOperationId,
          correlationId: correlationFromUnknown(input),
          itemCount: dispatchedCount,
          auditOutcome: aggregateAuditOutcome(executions, dispatchedCount, false),
          recognizedSecrets,
        });
      }
      return this.finish(errorResult(initialOperationId, validationResultError('batch-invalid')), {
        startedAt,
        accountId: this.#account.identity.accountId,
        operationId: initialOperationId,
        correlationId: correlationFromUnknown(input),
        itemCount: 0,
        auditOutcome: 'denied',
        recognizedSecrets,
      });
    }
  }
}

export function createOperationExecutor(
  options: OperationExecutorOptions,
): OperationExecutorService {
  return new OperationExecutorService(options);
}

export async function executeOperation(
  options: OperationExecutorOptions,
  request: unknown,
): Promise<ResultEnvelope> {
  return createOperationExecutor(options).execute(request);
}

export async function executeOperationBatch(
  options: OperationExecutorOptions,
  request: unknown,
): Promise<ResultEnvelope> {
  return createOperationExecutor(options).executeBatch(request);
}

export type {
  CustomWorkflowExecution,
  CustomWorkflowHandler,
  CustomWorkflowHandlers,
  ExecutorBatchRequest,
  ExecutorRequest,
  OperationExecutorOptions,
  ExecutorTransport,
  ExecutorTransportResolver,
  MutationFieldExtractor,
  MutationFieldExtractors,
} from './types.js';
export { ExecutorConfigurationError, ExecutorValidationError } from './errors.js';
