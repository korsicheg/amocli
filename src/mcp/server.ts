import { McpServer, type CallToolResult, type ServerContext } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import { APP_NAME, APP_VERSION } from '../app/constants.js';
import { getAppStatus } from '../app/status.js';
import {
  canonicalOperationId,
  ERROR_CODES,
  errorResult,
  OperationIdSchema,
  redactResult,
  ResultEnvelopeSchema,
  serializeResult,
  successResult,
  type JsonValue,
  type OperationId,
  type ResultEnvelope,
} from '../contracts/index.js';
import {
  executorError,
  unavailableResultError,
  validationResultError,
} from '../executor/errors.js';
import {
  createRuntimeFactory,
  type Runtime,
  type RuntimeFactory,
  type RuntimeFactoryOptions,
} from '../runtime/index.js';
import {
  composeCoreReadRegistry,
  coreReadOperationDefinitions,
} from '../operations/core-read/index.js';
import { composeOperationRegistry, hasIntegratedOperationSurface } from '../operations/index.js';
import { generatedRegistry, lookupOperation, validateRegistry } from '../registry/index.js';
import type { Registry, RegistryOperation } from '../registry/types.js';

const MAX_SEARCH_QUERY_LENGTH = 256;
const MAX_SEARCH_RESULTS = 50;
const MAX_TEXT_LENGTH = 2048;
const MAX_SCHEMA_DEPTH = 6;
const MAX_SCHEMA_ENTRIES = 64;
const MAX_ARGUMENT_DEPTH = 8;
const MAX_ARGUMENT_NODES = 4096;
const MAX_ARGUMENT_KEYS = 128;
const MAX_ARGUMENT_ARRAY_ITEMS = 128;
const MAX_ARGUMENT_STRING_LENGTH = 8192;
const MAX_ARGUMENT_KEY_LENGTH = 256;
const MAX_ARGUMENT_BYTES = 64 * 1024;
const DEFAULT_SEARCH_LIMIT = 20;
const PROTOTYPE_KEYS = new Set(['__proto__', 'prototype', 'constructor']);

type JsonBounds = {
  readonly maxDepth: number;
  readonly maxNodes: number;
  readonly maxKeys: number;
  readonly maxArrayItems: number;
  readonly maxStringLength: number;
  readonly maxKeyLength: number;
  readonly maxBytes: number;
};

const ARGUMENT_BOUNDS: JsonBounds = {
  maxDepth: MAX_ARGUMENT_DEPTH,
  maxNodes: MAX_ARGUMENT_NODES,
  maxKeys: MAX_ARGUMENT_KEYS,
  maxArrayItems: MAX_ARGUMENT_ARRAY_ITEMS,
  maxStringLength: MAX_ARGUMENT_STRING_LENGTH,
  maxKeyLength: MAX_ARGUMENT_KEY_LENGTH,
  maxBytes: MAX_ARGUMENT_BYTES,
};

const RESULT_BOUNDS: JsonBounds = {
  maxDepth: 8,
  maxNodes: 20_000,
  maxKeys: 128,
  maxArrayItems: 1000,
  maxStringLength: 8192,
  maxKeyLength: 256,
  maxBytes: 64 * 1024,
};

const MCP_SEARCH_OPERATION_ID = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'GET',
  path: '/__mcp/operations/search',
});
const COMPOSED_GENERATED_REGISTRY = composeOperationRegistry(generatedRegistry);
const CORE_READ_OPERATION_IDS = Object.keys(coreReadOperationDefinitions);

const BoundedJsonValueSchema: z.ZodType<JsonValue> = z.lazy(() =>
  z.union([
    z.string().max(MAX_ARGUMENT_STRING_LENGTH),
    z.number().finite(),
    z.boolean(),
    z.null(),
    z.array(BoundedJsonValueSchema).max(MAX_ARGUMENT_ARRAY_ITEMS),
    z.record(z.string().max(MAX_ARGUMENT_KEY_LENGTH), BoundedJsonValueSchema),
  ]),
);

function boundedArgumentIssue(input: unknown, bounds: JsonBounds): string | undefined {
  const active = new WeakSet<object>();
  let nodes = 0;

  function visit(value: unknown, depth: number): string | undefined {
    if (value === null || typeof value === 'boolean') return undefined;
    if (typeof value === 'string') {
      return value.length > bounds.maxStringLength
        ? 'arguments contain an oversized string'
        : undefined;
    }
    if (typeof value === 'number') {
      return Number.isFinite(value) ? undefined : 'arguments contain a non-finite number';
    }
    if (typeof value !== 'object') return 'arguments contain a non-JSON value';
    if (depth > bounds.maxDepth) return 'arguments exceed maximum depth';
    if (active.has(value)) return 'arguments contain a cycle';
    nodes += 1;
    if (nodes > bounds.maxNodes) return 'arguments contain too many values';

    let keys: string[];
    try {
      if (Array.isArray(value)) {
        if (Reflect.getPrototypeOf(value) !== Array.prototype) {
          return 'arguments contain an invalid array prototype';
        }
        if (value.length > bounds.maxArrayItems) {
          return 'arguments contain an oversized array';
        }
        keys = Object.keys(value);
        if (keys.some((key) => !/^(0|[1-9][0-9]*)$/u.test(key) || Number(key) >= value.length)) {
          return 'arguments contain non-index array properties';
        }
        active.add(value);
        try {
          for (let index = 0; index < value.length; index += 1) {
            const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
            if (descriptor === undefined || !descriptor.enumerable || !('value' in descriptor)) {
              return 'arguments contain an unserializable array';
            }
            const issue = visit(descriptor.value, depth + 1);
            if (issue !== undefined) return issue;
          }
        } finally {
          active.delete(value);
        }
        return undefined;
      }

      const prototype = Reflect.getPrototypeOf(value);
      if (prototype !== Object.prototype && prototype !== null) {
        return 'arguments contain an invalid object prototype';
      }
      const ownKeys = Reflect.ownKeys(value);
      if (ownKeys.some((key) => typeof key !== 'string')) {
        return 'arguments contain symbol properties';
      }
      keys = ownKeys as string[];
      if (keys.length > bounds.maxKeys) return 'arguments contain too many keys';
      active.add(value);
      try {
        for (const key of keys) {
          if (key.length > bounds.maxKeyLength) {
            return 'arguments contain an oversized key';
          }
          if (PROTOTYPE_KEYS.has(key)) return 'arguments contain a prohibited key';
          const descriptor = Object.getOwnPropertyDescriptor(value, key);
          if (descriptor === undefined || !descriptor.enumerable || !('value' in descriptor)) {
            return 'arguments contain an unserializable property';
          }
          const issue = visit(descriptor.value, depth + 1);
          if (issue !== undefined) return issue;
        }
      } finally {
        active.delete(value);
      }
      return undefined;
    } catch {
      return 'arguments are not safely serializable';
    }
  }

  const issue = visit(input, 0);
  if (issue !== undefined) return issue;
  try {
    const serialized = JSON.stringify(input);
    if (serialized === undefined) return 'arguments are not serializable';
    if (new TextEncoder().encode(serialized).byteLength > bounds.maxBytes) {
      return 'arguments exceed the maximum serialized size';
    }
  } catch {
    return 'arguments are not serializable';
  }
  return undefined;
}

const BoundedArgumentsSchema = z.preprocess(
  (value, context) => {
    const issue = boundedArgumentIssue(value, ARGUMENT_BOUNDS);
    if (issue !== undefined) {
      context.addIssue({ code: 'custom', message: issue });
      return z.NEVER;
    }
    return value;
  },
  z.record(z.string().max(MAX_ARGUMENT_KEY_LENGTH), BoundedJsonValueSchema),
);

const BoundedResultValueSchema = z.preprocess((value, context) => {
  const issue = boundedArgumentIssue(value, RESULT_BOUNDS);
  if (issue !== undefined) {
    context.addIssue({ code: 'custom', message: issue });
    return z.NEVER;
  }
  return value;
}, BoundedJsonValueSchema);

const SearchInputSchema = z
  .object({
    query: z.string().max(MAX_SEARCH_QUERY_LENGTH).optional(),
    service: z.enum(['crm', 'files', 'chats', 'oauth', 'amma']).optional(),
    family: z.string().min(1).max(128).optional(),
    limit: z.number().int().min(1).max(MAX_SEARCH_RESULTS).optional(),
  })
  .strict();

const DescribeInputSchema = z
  .object({
    operationId: OperationIdSchema,
  })
  .strict();

const CallInputSchema = z
  .object({
    operationId: OperationIdSchema,
    arguments: BoundedArgumentsSchema.optional(),
    dryRun: z.boolean().optional(),
    confirmationProvided: z.boolean().optional(),
    correlationId: z.string().min(1).max(128).optional(),
  })
  .strict();

const ResultErrorCodeSchema = z.enum([
  ERROR_CODES.POLICY_DENIED,
  ERROR_CODES.VALIDATION_ERROR,
  ERROR_CODES.AUTHENTICATION_ERROR,
  ERROR_CODES.FEATURE_UNAVAILABLE,
  ERROR_CODES.THROTTLED,
  ERROR_CODES.TIMEOUT,
  ERROR_CODES.UNKNOWN_OUTCOME,
  ERROR_CODES.UPSTREAM_FAILURE,
]);

const BatchItemErrorCodeSchema = z.enum([
  ERROR_CODES.POLICY_DENIED,
  ERROR_CODES.VALIDATION_ERROR,
  ERROR_CODES.AUTHENTICATION_ERROR,
  ERROR_CODES.FEATURE_UNAVAILABLE,
  ERROR_CODES.THROTTLED,
  ERROR_CODES.TIMEOUT,
  ERROR_CODES.UPSTREAM_FAILURE,
]);

const BoundedNormalizedErrorSchema = z
  .object({
    code: z.enum([...ResultErrorCodeSchema.options, ERROR_CODES.PARTIAL_BATCH] as unknown as [
      string,
      ...string[],
    ]),
    message: z.string().min(1).max(2048),
    retryability: z.enum(['never', 'safe', 'after-reconciliation']),
    status: z.number().int().min(0).max(599).optional(),
    details: BoundedResultValueSchema.optional(),
  })
  .strict();

const BoundedBatchItemSchema = z.discriminatedUnion('outcome', [
  z
    .object({
      index: z.number().int().nonnegative(),
      outcome: z.literal('success'),
      value: BoundedResultValueSchema.optional(),
    })
    .strict(),
  z
    .object({
      index: z.number().int().nonnegative(),
      outcome: z.literal('error'),
      error: BoundedNormalizedErrorSchema.extend({ code: BatchItemErrorCodeSchema }).strict(),
    })
    .strict(),
  z
    .object({
      index: z.number().int().nonnegative(),
      outcome: z.literal('unknown-outcome'),
      error: BoundedNormalizedErrorSchema.extend({
        code: z.literal(ERROR_CODES.UNKNOWN_OUTCOME),
      }).strict(),
    })
    .strict(),
]);

const BoundedPartialOutputSchema = z
  .object({
    version: z.literal(1),
    operationId: OperationIdSchema,
    outcome: z.literal('partial'),
    error: BoundedNormalizedErrorSchema.extend({
      code: z.literal(ERROR_CODES.PARTIAL_BATCH),
    }).strict(),
    items: z.array(BoundedBatchItemSchema).min(1).max(1000),
  })
  .strict()
  .superRefine((result, context) => {
    const successfulItems = result.items.filter((item) => item.outcome === 'success').length;
    if (successfulItems === 0) {
      context.addIssue({
        code: 'custom',
        path: ['items'],
        message: 'partial results require at least one successful item',
      });
    }
    if (successfulItems === result.items.length) {
      context.addIssue({
        code: 'custom',
        path: ['items'],
        message: 'all-success batches must use a success result',
      });
    }
  });

const NormalizedOutputSchema = z.discriminatedUnion('outcome', [
  z
    .object({
      version: z.literal(1),
      operationId: OperationIdSchema,
      outcome: z.literal('success'),
      value: BoundedResultValueSchema.optional(),
    })
    .strict(),
  z
    .object({
      version: z.literal(1),
      operationId: OperationIdSchema,
      outcome: z.literal('error'),
      error: BoundedNormalizedErrorSchema.extend({ code: ResultErrorCodeSchema }).strict(),
    })
    .strict(),
  BoundedPartialOutputSchema,
]);

export interface McpExecutor {
  execute(request: unknown): Promise<unknown>;
}

export interface McpServerOptions {
  readonly executor: McpExecutor;
  readonly registry: Registry;
}

export type McpServerDependencies = McpServerOptions;

export type McpDefaultDependenciesOptions = {
  readonly registry?: Registry;
  readonly runtimeFactory?: RuntimeFactory;
  readonly runtimeOptions?: RuntimeFactoryOptions;
};

type OperationSummary = {
  readonly operationId: OperationId;
  readonly title: string | null;
  readonly service: string;
  readonly family: string;
  readonly method: string;
  readonly path: string;
  readonly effect: string;
  readonly implementation: string;
  readonly availability: string;
  readonly scope: string;
  readonly dispatchable: boolean;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function boundedText(value: string, limit = MAX_TEXT_LENGTH): string {
  const suffix = '[TRUNCATED]';
  return value.length <= limit
    ? value
    : `${value.slice(0, Math.max(0, limit - suffix.length))}${suffix}`;
}

function boundedStrings(values: readonly string[], limit = MAX_SCHEMA_ENTRIES): JsonValue {
  const bounded = values.slice(0, limit).map((value) => boundedText(value, 128));
  if (values.length > limit) bounded.push('[TRUNCATED]');
  return bounded;
}

function boundedValue(value: unknown, depth = 0): JsonValue {
  if (value === null || typeof value === 'boolean') return value;
  if (typeof value === 'string') return boundedText(value);
  if (typeof value === 'number') return Number.isFinite(value) ? value : '[TRUNCATED]';
  if (depth >= MAX_SCHEMA_DEPTH) return '[TRUNCATED]';
  if (Array.isArray(value)) {
    const items = value.slice(0, MAX_SCHEMA_ENTRIES).map((item) => boundedValue(item, depth + 1));
    if (value.length > MAX_SCHEMA_ENTRIES) items.push('[TRUNCATED]');
    return items;
  }
  if (isRecord(value)) {
    const result: Record<string, JsonValue> = {};
    const keys = Object.keys(value).sort();
    for (const key of keys.slice(0, MAX_SCHEMA_ENTRIES)) {
      const nested = value[key];
      if (nested !== undefined) result[boundedText(key, 128)] = boundedValue(nested, depth + 1);
    }
    if (keys.length > MAX_SCHEMA_ENTRIES) result['__truncated'] = true;
    return result;
  }
  return '[TRUNCATED]';
}

function operationSummary(operation: RegistryOperation): OperationSummary {
  const metadata = operation.metadata;
  return {
    operationId: metadata.id,
    title: metadata.title === null ? null : boundedText(metadata.title),
    service: metadata.service,
    family: boundedText(metadata.family, 128),
    method: metadata.method,
    path: boundedText(metadata.path),
    effect: metadata.risk.effect,
    implementation: metadata.implementation,
    availability: metadata.availability,
    scope: metadata.scope,
    dispatchable: operation.dispatchable,
  };
}

function operationDescription(operation: RegistryOperation): JsonValue {
  const metadata = operation.metadata;
  return {
    operationId: metadata.id,
    title: metadata.title === null ? null : boundedText(metadata.title),
    recordKind: metadata.recordKind,
    product: metadata.product,
    service: metadata.service,
    family: boundedText(metadata.family, 128),
    method: metadata.method,
    path: boundedText(metadata.path),
    operationKind: metadata.operationKind,
    scope: metadata.scope,
    implementation: metadata.implementation,
    verification: metadata.verification,
    availability: metadata.availability,
    dispatchable: operation.dispatchable,
    risk: {
      effect: metadata.risk.effect,
      level: metadata.risk.level,
      reversible: metadata.risk.reversible,
      blastRadius: boundedText(metadata.risk.blastRadius, 128),
      externalEffect: metadata.risk.externalEffect,
      confirmation: metadata.risk.confirmation,
    },
    auth: {
      mechanism: boundedText(metadata.auth.mechanism, 128),
      requiredScopes:
        metadata.auth.requiredScopes === null
          ? null
          : boundedStrings(metadata.auth.requiredScopes, MAX_SCHEMA_ENTRIES),
      serviceOrigin: metadata.auth.serviceOrigin,
      credentialAudience: metadata.auth.credentialAudience,
      scopeStatus: boundedText(metadata.auth.scopeStatus, 128),
    },
    request: {
      parameters: operation.request.parameters.slice(0, MAX_SCHEMA_ENTRIES).map((parameter) => ({
        name: parameter.name,
        location: parameter.location,
        required: parameter.required,
        repeated: parameter.repeated,
        nullable: parameter.nullable,
        schema: boundedValue(parameter.schema),
      })),
      body:
        operation.request.body === null
          ? null
          : {
              required: operation.request.body.required,
              mediaType: boundedText(operation.request.body.mediaType, 128),
              rawBodyUnwrapped: operation.request.body.rawBodyUnwrapped,
              schema: boundedValue(operation.request.body.schema),
            },
      inputSchema: boundedValue(operation.request.inputSchema),
    },
    response:
      operation.response === null
        ? null
        : {
            mediaType: boundedText(operation.response.mediaType, 128),
            schema: boundedValue(operation.response.schema),
          },
    schemaSourceIds: boundedStrings(operation.schemaSourceIds, MAX_SCHEMA_ENTRIES),
  };
}

function operationMatches(operation: RegistryOperation, query: string): boolean {
  if (query.length === 0) return true;
  const metadata = operation.metadata;
  return [
    metadata.id,
    metadata.title ?? '',
    metadata.service,
    metadata.family,
    metadata.method,
    metadata.path,
  ].some((value) => value.toLowerCase().includes(query));
}

function searchResult(
  registry: Registry,
  input: z.infer<typeof SearchInputSchema>,
): ResultEnvelope {
  const query = input.query?.toLowerCase() ?? '';
  const limit = input.limit ?? DEFAULT_SEARCH_LIMIT;
  const matches = Object.values(registry.operations)
    .filter(
      (operation) => input.service === undefined || operation.metadata.service === input.service,
    )
    .filter((operation) => input.family === undefined || operation.metadata.family === input.family)
    .filter((operation) => operationMatches(operation, query))
    .sort((left, right) => left.metadata.id.localeCompare(right.metadata.id));
  return successResult(MCP_SEARCH_OPERATION_ID, {
    operations: matches.slice(0, limit).map(operationSummary),
    count: matches.length,
    limit,
    truncated: matches.length > limit,
  });
}

function fallbackOperationId(input: unknown): OperationId {
  const parsed = OperationIdSchema.safeParse(input);
  return parsed.success ? parsed.data : MCP_SEARCH_OPERATION_ID;
}

function malformedResult(operationId: OperationId): ResultEnvelope {
  return errorResult(
    operationId,
    executorError(ERROR_CODES.UPSTREAM_FAILURE, 'never', undefined, 'executor-result-invalid'),
  );
}

function normalizeExecutorResult(operationId: OperationId, value: unknown): ResultEnvelope {
  try {
    if (boundedArgumentIssue(value, RESULT_BOUNDS) !== undefined) {
      return malformedResult(operationId);
    }
    const parsed = ResultEnvelopeSchema.safeParse(value);
    if (!parsed.success || parsed.data.operationId !== operationId) {
      return malformedResult(operationId);
    }
    return redactResult(parsed.data);
  } catch {
    return malformedResult(operationId);
  }
}

function failureResult(operationId: OperationId, reason: string): ResultEnvelope {
  return errorResult(operationId, validationResultError(reason));
}

function renderResult(result: ResultEnvelope): CallToolResult {
  const safeResult = redactResult(result);
  let text: string;
  try {
    text = serializeResult(safeResult);
  } catch {
    const fallback = malformedResult(safeResult.operationId);
    text = serializeResult(fallback);
    return {
      content: [{ type: 'text', text }],
      structuredContent: fallback,
      isError: true,
    };
  }
  return {
    content: [{ type: 'text', text }],
    structuredContent: safeResult,
    ...(safeResult.outcome === 'success' ? {} : { isError: true }),
  };
}

function requestSignal(request: unknown): AbortSignal | undefined {
  const signal = isRecord(request) ? request['signal'] : undefined;
  return signal instanceof AbortSignal ? signal : undefined;
}

function abortReason(signal: AbortSignal): Error {
  return signal.reason instanceof Error ? signal.reason : new DOMException('aborted', 'AbortError');
}

function waitForRuntime(runtimePromise: Promise<Runtime>, signal: AbortSignal): Promise<Runtime> {
  if (signal.aborted) return Promise.reject(abortReason(signal));
  return new Promise<Runtime>((resolve, reject) => {
    let settled = false;
    const cleanup = (): void => signal.removeEventListener('abort', onAbort);
    const onAbort = (): void => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(abortReason(signal));
    };
    signal.addEventListener('abort', onAbort, { once: true });
    if (signal.aborted) {
      onAbort();
      return;
    }
    runtimePromise.then(
      (runtime) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(runtime);
      },
      (error: unknown) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(error instanceof Error ? error : new Error('runtime initialization failed'));
      },
    );
  });
}

function composeDiscoveryRegistry(registry: Registry): Registry {
  if (registry === generatedRegistry) return COMPOSED_GENERATED_REGISTRY;
  if (hasIntegratedOperationSurface(registry)) return composeOperationRegistry(registry);
  if (CORE_READ_OPERATION_IDS.every((id) => Object.hasOwn(registry.operations, id))) {
    return composeCoreReadRegistry(registry);
  }
  return registry;
}

function createLazyRuntimeExecutor(
  registry: Registry,
  runtimeFactory: RuntimeFactory,
): McpExecutor {
  let runtimePromise: Promise<Runtime> | undefined;

  const getRuntime = (): Promise<Runtime> => {
    if (runtimePromise !== undefined) return runtimePromise;
    const initialized = Promise.resolve().then(() => runtimeFactory({ registry }));
    const tracked = initialized.catch((error: unknown) => {
      runtimePromise = undefined;
      throw error;
    });
    runtimePromise = tracked;
    return tracked;
  };

  return {
    async execute(request: unknown): Promise<ResultEnvelope> {
      const operationId = fallbackOperationId(
        isRecord(request) ? request['operationId'] : undefined,
      );
      const signal = requestSignal(request) ?? new AbortController().signal;
      let runtime: Runtime;
      try {
        runtime = await waitForRuntime(getRuntime(), signal);
      } catch (error) {
        if (signal.aborted) throw error;
        return errorResult(
          operationId,
          unavailableResultError('runtime-configuration-unavailable'),
        );
      }
      return runtime.executor.execute(request);
    },
  };
}

export function createDefaultMcpDependencies(
  options: McpDefaultDependenciesOptions = {},
): McpServerDependencies {
  const registry = composeDiscoveryRegistry(options.registry ?? generatedRegistry);
  const runtimeFactory =
    options.runtimeFactory ?? createRuntimeFactory({ ...options.runtimeOptions, registry });
  return { executor: createLazyRuntimeExecutor(registry, runtimeFactory), registry };
}

function registerStatusTool(server: McpServer): void {
  server.registerTool(
    'status',
    {
      description: 'Return local adapter status without contacting amoCRM.',
      inputSchema: z
        .object({
          detail: z.enum(['summary', 'runtime']).optional(),
        })
        .strict(),
    },
    () => ({
      content: [{ type: 'text', text: JSON.stringify(getAppStatus()) }],
    }),
  );
}

export function createMcpServer(
  options: McpServerOptions = createDefaultMcpDependencies(),
): McpServer {
  const registry = composeDiscoveryRegistry(options.registry);
  validateRegistry(registry);
  const server = new McpServer({ name: APP_NAME, version: APP_VERSION });

  registerStatusTool(server);

  server.registerTool(
    'operations_search',
    {
      description: 'Search the bounded operation registry without dispatching a request.',
      inputSchema: SearchInputSchema,
      outputSchema: NormalizedOutputSchema,
    },
    (input) => renderResult(searchResult(registry, input)),
  );

  server.registerTool(
    'operations_describe',
    {
      description: 'Describe one registered operation without dispatching a request.',
      inputSchema: DescribeInputSchema,
      outputSchema: NormalizedOutputSchema,
    },
    (input) => {
      const operation = lookupOperation(registry, input.operationId);
      const result =
        operation === undefined
          ? failureResult(input.operationId, 'unknown-operation')
          : successResult(input.operationId, { operation: operationDescription(operation) });
      return renderResult(result);
    },
  );

  server.registerTool(
    'operation_call',
    {
      description:
        'Validate and execute one registered operation; server-side confirmation is required for classified effects.',
      inputSchema: CallInputSchema,
      outputSchema: NormalizedOutputSchema,
    },
    async (input, context: ServerContext) => {
      const request = {
        operationId: input.operationId,
        arguments: input.arguments ?? {},
        signal: context.mcpReq.signal,
        ...(input.dryRun === undefined ? {} : { dryRun: input.dryRun }),
        ...(input.confirmationProvided === undefined
          ? {}
          : { confirmationProvided: input.confirmationProvided }),
        ...(input.correlationId === undefined ? {} : { correlationId: input.correlationId }),
      };
      try {
        const result = normalizeExecutorResult(
          input.operationId,
          await options.executor.execute(request),
        );
        return renderResult(result);
      } catch {
        const result = context.mcpReq.signal.aborted
          ? errorResult(
              input.operationId,
              executorError(ERROR_CODES.TIMEOUT, 'safe', undefined, 'request-cancelled'),
            )
          : errorResult(
              input.operationId,
              executorError(ERROR_CODES.UPSTREAM_FAILURE, 'never', undefined, 'executor-failure'),
            );
        return renderResult(result);
      }
    },
  );

  return server;
}
