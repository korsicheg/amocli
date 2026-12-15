import {
  OperationIdSchema,
  operationIdentityFromId,
  RetryPolicySchema,
  type OperationId,
  type RetryPolicy,
} from '../../../contracts/index.js';
import { JsonValueSchema } from '../../../contracts/request.js';
import {
  ERROR_CODES,
  errorResult,
  successResult,
  type NormalizedError,
  type ResultEnvelope,
} from '../../../contracts/result.js';
import type { AccountId } from '../../../contracts/account.js';
import {
  errorCodeFromUnknown,
  executorError,
  transportResultError,
} from '../../../executor/errors.js';
import type { CustomWorkflowHandler, ExecutorTransport } from '../../../executor/types.js';
import { normalizeOverlay, type NormalizedOverlay } from '../../../registry/overlay.js';
import type {
  JsonSchema,
  Registry,
  RegistryOperation,
  RegistryParameter,
  RegistryResponseProjection,
  ValidationResult,
} from '../../../registry/types.js';
import { validateJsonValue } from '../../../registry/validator.js';
import type { BoundedHttpResponse, TransportRequest } from '../../../transport/client.js';
import { sourcesGetByIdId, sourcesListId, sourcesReadOverlayProjection } from './overlay.js';

export {
  SOURCES_PATH,
  Sources_getById,
  Sources_list,
  sourceGetByIdId,
  sourceListId,
  sourceOperationIds,
  sourceOverlay,
  sourceOverlayOperationIds,
  sourceOverlayOperations,
  sourceOverlayProjection,
  sourceReadOperationIds,
  sourceReadOverlayOperationIds,
  sourceReadOverlayOperations,
  sourceReadOverlayProjection,
  sourcesGetByIdId,
  sourcesListId,
  sourcesOperationIds,
  sourcesOverlay,
  sourcesOverlayOperations,
  sourcesOverlayProjection,
  sourcesReadOperationIds,
  sourcesReadOperationIdsMap,
  sourcesReadOverlay,
  sourcesReadOverlayOperationIds,
  sourcesReadOverlayOperations,
  sourcesReadOverlayProjection,
} from './overlay.js';

export const SOURCES_MAX_RESPONSE_ITEMS = 250;
export const SOURCES_MAX_FILTER_ITEMS = SOURCES_MAX_RESPONSE_ITEMS;
export const SOURCES_MAX_TEXT_LENGTH = 4096;
export const SOURCES_MAX_LINK_PROPERTIES = 64;
export const SOURCES_MAX_OPAQUE_PROPERTIES = 128;
export const SOURCES_MAX_OPAQUE_DEPTH = 8;

const MAX_SAFE_ID = Number.MAX_SAFE_INTEGER;
const MAX_INT32 = 2_147_483_647;
const MAX_RESPONSE_ITEMS = SOURCES_MAX_RESPONSE_ITEMS;
const MAX_FILTER_ITEMS = SOURCES_MAX_FILTER_ITEMS;
const MAX_TEXT_LENGTH = SOURCES_MAX_TEXT_LENGTH;
const MAX_LINK_PROPERTIES = SOURCES_MAX_LINK_PROPERTIES;
const MAX_OPAQUE_PROPERTIES = SOURCES_MAX_OPAQUE_PROPERTIES;
const MAX_OPAQUE_DEPTH = SOURCES_MAX_OPAQUE_DEPTH;
const JSON_MEDIA_TYPE = 'application/json';

export type SourcesReadQueryStyle = 'deep-object' | 'scalar';

export type SourceOperationDefinition = {
  readonly id: OperationId;
  readonly request: {
    readonly parameters: readonly RegistryParameter[];
    readonly body: null;
    readonly inputSchema: JsonSchema;
    readonly queryStyle: SourcesReadQueryStyle;
  };
  readonly response: RegistryResponseProjection;
};

export type SourcesReadOperationDefinition = SourceOperationDefinition;
export type SourcesOperationDefinition = SourceOperationDefinition;
export type SourceResponseValidator = (value: unknown) => ValidationResult;
export type SourcesReadResponseValidator = SourceResponseValidator;
export type SourcesResponseValidator = SourceResponseValidator;
export type SourceWorkflowHandlers = Readonly<Record<string, CustomWorkflowHandler>>;
export type SourcesReadWorkflowHandlers = SourceWorkflowHandlers;
export type SourcesWorkflowHandlers = SourceWorkflowHandlers;
export type SourceHandlerOptions = Record<never, never>;
export type SourcesReadHandlerOptions = SourceHandlerOptions;
export type SourcesHandlerOptions = SourceHandlerOptions;

export const sourcePositiveIdSchema: JsonSchema = {
  type: 'integer',
  format: 'int64',
  minimum: 1,
  maximum: MAX_SAFE_ID,
};

export const sourceNonNegativeInt32Schema: JsonSchema = {
  type: 'integer',
  format: 'int32',
  minimum: 0,
  maximum: MAX_INT32,
};

export const sourceOpaqueTextSchema: JsonSchema = {
  type: 'string',
  maxLength: MAX_TEXT_LENGTH,
};

export const sourceOpaqueIntegerSchema: JsonSchema = {
  type: 'integer',
  format: 'int64',
  minimum: -MAX_SAFE_ID,
  maximum: MAX_SAFE_ID,
};

export const sourceExternalIdScalarSchema: JsonSchema = {
  anyOf: [sourceOpaqueTextSchema, sourceOpaqueIntegerSchema, { type: 'boolean' }],
};

export const sourceExternalIdSchema: JsonSchema = {
  anyOf: [
    sourceExternalIdScalarSchema,
    {
      type: 'array',
      maxItems: MAX_FILTER_ITEMS,
      items: sourceExternalIdScalarSchema,
    },
  ],
};

export const sourceExternalIdFilterSchema = sourceExternalIdSchema;

function objectSchema(
  properties: Readonly<Record<string, JsonSchema>>,
  required: readonly string[] = [],
  additionalProperties: JsonSchema = false,
  maxProperties?: number,
): JsonSchema {
  return {
    type: 'object',
    properties,
    required,
    additionalProperties,
    ...(maxProperties === undefined ? {} : { maxProperties }),
  };
}

function arraySchema(item: JsonSchema, minItems = 0, maxItems = MAX_RESPONSE_ITEMS): JsonSchema {
  return { type: 'array', minItems, maxItems, items: item };
}

function nullable(schema: JsonSchema): JsonSchema {
  return { anyOf: [schema, { type: 'null' }] };
}

function queryParameter(name: string, schema: JsonSchema): RegistryParameter {
  return {
    name,
    location: 'query',
    required: false,
    repeated: false,
    nullable: false,
    schema,
  };
}

function pathParameter(name: string, schema: JsonSchema): RegistryParameter {
  return {
    name,
    location: 'path',
    required: true,
    repeated: false,
    nullable: false,
    schema,
  };
}

function boundedJsonValueSchema(depth: number): JsonSchema {
  const scalar: JsonSchema = {
    anyOf: [sourceOpaqueTextSchema, { type: 'number' }, { type: 'boolean' }, { type: 'null' }],
  };
  if (depth === 0) return scalar;
  const nested = boundedJsonValueSchema(depth - 1);
  return {
    anyOf: [
      scalar,
      {
        type: 'array',
        maxItems: MAX_OPAQUE_PROPERTIES,
        items: nested,
      },
      {
        type: 'object',
        maxProperties: MAX_OPAQUE_PROPERTIES,
        propertyNames: { type: 'string', maxLength: MAX_TEXT_LENGTH },
        additionalProperties: nested,
      },
    ],
  };
}

export const sourceOpaqueJsonValueSchema = boundedJsonValueSchema(MAX_OPAQUE_DEPTH);

export const sourceFilterSchema: JsonSchema = objectSchema(
  { external_id: sourceExternalIdSchema },
  [],
  false,
  1,
);

export const sourceHalLinksSchema: JsonSchema = {
  type: 'object',
  maxProperties: MAX_LINK_PROPERTIES,
  additionalProperties: sourceOpaqueJsonValueSchema,
};

export const sourceServicesObjectSchema: JsonSchema = {
  type: 'object',
  maxProperties: MAX_OPAQUE_PROPERTIES,
  propertyNames: { type: 'string', maxLength: MAX_TEXT_LENGTH },
  additionalProperties: sourceOpaqueJsonValueSchema,
};

export const sourceServicesSchema: JsonSchema = {
  anyOf: [arraySchema(sourceServicesObjectSchema), arraySchema(sourceOpaqueTextSchema)],
};

const sourceResponseSchemaProperties: Readonly<Record<string, JsonSchema>> = {
  _links: sourceHalLinksSchema,
  default: { type: 'boolean' },
  external_id: sourceExternalIdScalarSchema,
  id: sourcePositiveIdSchema,
  name: sourceOpaqueTextSchema,
  origin_code: nullable(sourceOpaqueTextSchema),
  pipeline_id: nullable(sourcePositiveIdSchema),
  services: sourceServicesSchema,
};

export const sourceResponseSchema: JsonSchema = objectSchema(
  sourceResponseSchemaProperties,
  ['id'],
  sourceOpaqueJsonValueSchema,
  MAX_OPAQUE_PROPERTIES,
);
export const sourceResponseItemSchema = sourceResponseSchema;
export const sourcesResponseSchema = sourceResponseSchema;
export const sourcesResponseItemSchema = sourceResponseSchema;

export const sourcesListResponseSchema: JsonSchema = objectSchema(
  {
    _embedded: objectSchema(
      { sources: arraySchema(sourceResponseSchema, 0, MAX_RESPONSE_ITEMS) },
      ['sources'],
      sourceOpaqueJsonValueSchema,
      MAX_OPAQUE_PROPERTIES,
    ),
    _links: sourceHalLinksSchema,
    _total_items: sourceNonNegativeInt32Schema,
  },
  ['_embedded'],
  sourceOpaqueJsonValueSchema,
  MAX_OPAQUE_PROPERTIES,
);
export const sourceListResponseSchema = sourcesListResponseSchema;
export const sourceCollectionResponseSchema = sourcesListResponseSchema;

const sourceEntityResponse: RegistryResponseProjection = {
  mediaType: JSON_MEDIA_TYPE,
  schema: sourceResponseSchema,
};

const sourcesListResponse: RegistryResponseProjection = {
  mediaType: JSON_MEDIA_TYPE,
  schema: sourcesListResponseSchema,
};

const listParameters = [queryParameter('filter', sourceFilterSchema)] as const;

const definitions: readonly SourceOperationDefinition[] = [
  {
    id: sourcesListId,
    request: {
      parameters: listParameters,
      body: null,
      inputSchema: objectSchema({ filter: sourceFilterSchema }),
      queryStyle: 'deep-object',
    },
    response: sourcesListResponse,
  },
  {
    id: sourcesGetByIdId,
    request: {
      parameters: [pathParameter('id', sourcePositiveIdSchema)],
      body: null,
      inputSchema: objectSchema({ id: sourcePositiveIdSchema }, ['id']),
      queryStyle: 'scalar',
    },
    response: sourceEntityResponse,
  },
];

function keyed<T extends { readonly id: string }>(
  items: readonly T[],
): Readonly<Record<string, T>> {
  const result: Record<string, T> = {};
  for (const item of items) result[item.id] = item;
  return Object.freeze(result);
}

export const sourceOperationDefinitions = keyed(definitions);
export const sourcesReadOperationDefinitions = sourceOperationDefinitions;
export const sourcesOperationDefinitions = sourceOperationDefinitions;

export const sourceArgumentSchemas = Object.freeze(
  Object.fromEntries(
    definitions.map((definition) => [definition.id, definition.request.inputSchema]),
  ),
) as Readonly<Record<string, JsonSchema>>;
export const sourcesReadArgumentSchemas = sourceArgumentSchemas;
export const sourcesArgumentSchemas = sourceArgumentSchemas;

export const sourceResponseValidators = Object.freeze(
  Object.fromEntries(
    definitions.map((definition) => [
      definition.id,
      (value: unknown) => validateJsonValue(value, definition.response.schema),
    ]),
  ),
) as Readonly<Record<string, SourceResponseValidator>>;
export const sourcesReadResponseValidators = sourceResponseValidators;
export const sourcesResponseValidators = sourceResponseValidators;

export function sourceOperationDefinition(operationId: unknown): SourceOperationDefinition {
  const parsed = OperationIdSchema.safeParse(operationId);
  if (!parsed.success) throw new TypeError('source operation ID is invalid');
  const definition = sourceOperationDefinitions[parsed.data];
  if (definition === undefined) {
    throw new TypeError(`source operation is not defined: ${parsed.data}`);
  }
  return definition;
}

export const sourcesReadOperationDefinition = sourceOperationDefinition;
export const sourcesOperationDefinition = sourceOperationDefinition;

function definitionPath(definition: SourceOperationDefinition): string {
  return operationIdentityFromId(definition.id).path;
}

export function composeSourceOperation(
  operation: RegistryOperation,
  definition: SourceOperationDefinition,
): RegistryOperation {
  if (operation.metadata.id !== definition.id) {
    throw new Error(`source operation definition does not match ${operation.metadata.id}`);
  }
  const identity = operationIdentityFromId(definition.id);
  const risk = operation.metadata.risk;
  if (
    !operation.dispatchable ||
    identity.product !== 'amocrm' ||
    identity.service !== 'crm' ||
    identity.method !== 'GET' ||
    operation.metadata.method !== 'GET' ||
    operation.metadata.path !== definitionPath(definition) ||
    operation.metadata.family !== 'sources' ||
    operation.metadata.availability !== 'documented' ||
    operation.metadata.scope !== 'included' ||
    risk.effect !== 'read' ||
    risk.level !== 'low' ||
    risk.confirmation !== 'never' ||
    risk.blastRadius !== 'single' ||
    risk.externalEffect !== 'none' ||
    risk.reversible !== true
  ) {
    throw new Error(`source operation is not an owned documented read: ${definition.id}`);
  }
  return {
    ...operation,
    metadata: {
      ...operation.metadata,
      implementation: 'custom-workflow',
      verification: 'wire-tested',
    },
    request: {
      ...operation.request,
      parameters: definition.request.parameters,
      body: null,
      inputSchema: definition.request.inputSchema,
    },
    response: definition.response,
  };
}

export const composeSourcesReadOperation = composeSourceOperation;
export const composeSourcesOperation = composeSourceOperation;

export function normalizeSourcesReadOverlay(
  input: unknown = sourcesReadOverlayProjection,
): NormalizedOverlay {
  const normalized = normalizeOverlay(input, 't18e-sources-read');
  const actual = Object.keys(normalized.operations).sort();
  const expected = definitions.map((definition) => definition.id).sort();
  if (actual.length !== expected.length || actual.some((id, index) => id !== expected[index])) {
    throw new Error('sources-read overlay must contain exactly the operations');
  }
  for (const definition of definitions) {
    const operation = normalized.operations[definition.id];
    if (operation?.rawBody !== false || operation.requestBodySchema !== undefined) {
      throw new Error(`sources-read overlay projection is invalid: ${definition.id}`);
    }
  }
  return normalized;
}

export const normalizeSourceReadOverlay = normalizeSourcesReadOverlay;
export const normalizeSourcesOverlay = normalizeSourcesReadOverlay;
export const normalizeSourceOverlay = normalizeSourcesReadOverlay;

export function composeSourcesReadRegistry(
  registry: Registry,
  overlayInput: unknown = sourcesReadOverlayProjection,
): Registry {
  normalizeSourcesReadOverlay(overlayInput);
  const operations: Record<string, RegistryOperation> = { ...registry.operations };
  for (const definition of definitions) {
    const operation = operations[definition.id];
    if (operation === undefined) throw new Error(`source operation is missing: ${definition.id}`);
    operations[definition.id] = composeSourceOperation(operation, definition);
  }
  return { ...registry, operations };
}

export const composeSourceRegistry = composeSourcesReadRegistry;
export const composeSourcesRegistry = composeSourcesReadRegistry;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function scalarQueryValue(value: unknown, name: string): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value === 'boolean') return String(value);
  throw new TypeError(`query parameter ${name} must be scalar`);
}

function appendDeepQuery(search: URLSearchParams, name: string, value: unknown): void {
  if (Array.isArray(value)) {
    for (const item of value) appendDeepQuery(search, `${name}[]`, item);
    return;
  }
  if (isRecord(value)) {
    for (const key of Object.keys(value).sort()) {
      appendDeepQuery(search, `${name}[${key}]`, value[key]);
    }
    return;
  }
  if (value === null) {
    search.append(name, '');
    return;
  }
  search.append(name, scalarQueryValue(value, name));
}

function assertSafeId(value: unknown, name: string): number {
  if (
    typeof value !== 'number' ||
    !Number.isSafeInteger(value) ||
    value < 1 ||
    value > MAX_SAFE_ID
  ) {
    throw new TypeError(`source ${name} must be a positive safe integer`);
  }
  return value;
}

function compilePath(definition: SourceOperationDefinition, args: Record<string, unknown>): string {
  let path = definitionPath(definition);
  for (const parameter of definition.request.parameters) {
    if (parameter.location !== 'path') continue;
    if (!Object.hasOwn(args, parameter.name) || args[parameter.name] === undefined) {
      throw new TypeError(`source path parameter ${parameter.name} is missing`);
    }
    path = path.replaceAll(
      `{${parameter.name}}`,
      encodeURIComponent(String(assertSafeId(args[parameter.name], parameter.name))),
    );
  }
  if (path.includes('{') || path.includes('}')) throw new TypeError('source path is unresolved');
  return path;
}

const readRetryPolicy: RetryPolicy = Object.freeze(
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

export const sourcesReadRetryPolicy = readRetryPolicy;
export const sourceReadRetryPolicy = readRetryPolicy;
export const sourcesRetryPolicy = readRetryPolicy;

export function compileSourcesReadRequest(
  operationId: unknown,
  argumentsValue: unknown,
  accountId: AccountId,
  signal: AbortSignal,
  composedOperation?: RegistryOperation,
): TransportRequest {
  const definition = sourceOperationDefinition(operationId);
  const inputSchema = composedOperation?.request.inputSchema ?? definition.request.inputSchema;
  const validation = validateJsonValue(argumentsValue, inputSchema);
  if (!validation.success || !isRecord(argumentsValue)) {
    throw new TypeError('sources-read arguments are invalid');
  }
  const query = new URLSearchParams();
  for (const parameter of definition.request.parameters) {
    if (parameter.location !== 'query') continue;
    const value = argumentsValue[parameter.name];
    if (value === undefined) continue;
    if (parameter.name === 'filter') appendDeepQuery(query, parameter.name, value);
    else query.append(parameter.name, scalarQueryValue(value, parameter.name));
  }
  return {
    accountId,
    method: 'GET',
    path: compilePath(definition, argumentsValue),
    effect: composedOperation?.metadata.risk.effect ?? 'read',
    operationId: definition.id,
    headers: {
      accept: composedOperation?.response?.mediaType ?? definition.response.mediaType,
    },
    ...(query.size === 0 ? {} : { query }),
    retryPolicy: readRetryPolicy,
    signal,
  };
}

export const compileSourceRequest = compileSourcesReadRequest;
export const compileSourcesRequest = compileSourcesReadRequest;
export const compileSourceReadRequest = compileSourcesReadRequest;

function jsonMediaType(mediaType: string | null | undefined): boolean {
  if (mediaType === null || mediaType === undefined) return false;
  const value = mediaType.toLowerCase().split(';', 1)[0]?.trim() ?? '';
  return value === JSON_MEDIA_TYPE;
}

function responseError(response: BoundedHttpResponse): NormalizedError | undefined {
  if (response.status === 200) return undefined;
  if (response.status >= 200 && response.status < 300) {
    return executorError(
      ERROR_CODES.UPSTREAM_FAILURE,
      'never',
      response.status,
      'response-status-invalid',
    );
  }
  if (response.status === 400 || response.status === 422) {
    return executorError(
      ERROR_CODES.VALIDATION_ERROR,
      'never',
      response.status,
      'upstream-validation',
    );
  }
  if (response.status === 401) {
    return executorError(
      ERROR_CODES.AUTHENTICATION_ERROR,
      'never',
      response.status,
      'upstream-authentication',
    );
  }
  if (response.status === 403) {
    return executorError(
      ERROR_CODES.AUTHENTICATION_ERROR,
      'never',
      response.status,
      'upstream-rights',
    );
  }
  if (response.status === 402) {
    return executorError(
      ERROR_CODES.FEATURE_UNAVAILABLE,
      'never',
      response.status,
      'upstream-feature-unavailable',
    );
  }
  if (response.status === 408) {
    return executorError(ERROR_CODES.TIMEOUT, 'safe', response.status, 'upstream-timeout');
  }
  if (response.status === 429) {
    return executorError(ERROR_CODES.THROTTLED, 'safe', response.status, 'upstream-throttled');
  }
  return executorError(ERROR_CODES.UPSTREAM_FAILURE, 'never', response.status, 'upstream-status');
}

function readTransportFailure(error: unknown): NormalizedError {
  const rawStatus =
    error instanceof Error ? (error as Error & { status?: unknown }).status : undefined;
  const status =
    typeof rawStatus === 'number' && rawStatus >= 0 && rawStatus <= 599 ? rawStatus : undefined;
  const code = errorCodeFromUnknown(error);
  if (code === ERROR_CODES.UNKNOWN_OUTCOME) {
    return transportResultError(
      ERROR_CODES.UPSTREAM_FAILURE,
      false,
      status,
      'read-transport-failure',
    );
  }
  if (code !== undefined)
    return transportResultError(code, false, status, 'read-transport-failure');
  if (error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError')) {
    return transportResultError(ERROR_CODES.TIMEOUT, false, status, 'read-transport-timeout');
  }
  return transportResultError(
    ERROR_CODES.UPSTREAM_FAILURE,
    false,
    status,
    'read-transport-failure',
  );
}

export function parseSourcesReadResponse(
  operationId: unknown,
  response: BoundedHttpResponse,
): ResultEnvelope {
  const definition = sourceOperationDefinition(operationId);
  const error = responseError(response);
  if (error !== undefined) return errorResult(definition.id, error);
  if (response.body.byteLength === 0) {
    return errorResult(
      definition.id,
      executorError(ERROR_CODES.UPSTREAM_FAILURE, 'never', response.status, 'response-body-empty'),
    );
  }
  if (!jsonMediaType(response.headers.get('content-type'))) {
    return errorResult(
      definition.id,
      executorError(
        ERROR_CODES.UPSTREAM_FAILURE,
        'never',
        response.status,
        'response-media-type-invalid',
      ),
    );
  }
  let value: unknown;
  try {
    value = response.json();
  } catch {
    return errorResult(
      definition.id,
      executorError(
        ERROR_CODES.UPSTREAM_FAILURE,
        'never',
        response.status,
        'response-json-invalid',
      ),
    );
  }
  const validator = sourceResponseValidators[definition.id];
  if (validator === undefined || !validator(value).success) {
    return errorResult(
      definition.id,
      executorError(
        ERROR_CODES.UPSTREAM_FAILURE,
        'never',
        response.status,
        'response-schema-invalid',
      ),
    );
  }
  const parsed = JsonValueSchema.safeParse(value);
  if (!parsed.success) {
    return errorResult(
      definition.id,
      executorError(
        ERROR_CODES.UPSTREAM_FAILURE,
        'never',
        response.status,
        'response-value-invalid',
      ),
    );
  }
  return successResult(definition.id, parsed.data);
}

export const parseSourceResponse = parseSourcesReadResponse;
export const parseSourcesResponse = parseSourcesReadResponse;
export const parseSourceReadResponse = parseSourcesReadResponse;

export function createSourcesReadWorkflowHandlers(
  transport: ExecutorTransport,
  _options?: SourceHandlerOptions,
  composedRegistry?: Registry,
): SourcesReadWorkflowHandlers {
  const handlers: Record<string, CustomWorkflowHandler> = {};
  for (const definition of definitions) {
    handlers[definition.id] = async ({
      arguments: argumentsValue,
      accountId,
      signal,
      observer,
    }) => {
      const composedOperation = composedRegistry?.operations[definition.id];
      const request = compileSourcesReadRequest(
        definition.id,
        argumentsValue,
        accountId,
        signal,
        composedOperation,
      );
      let dispatched = false;
      const transportObserver = {
        onDispatch: () => {
          if (dispatched) return;
          dispatched = true;
          observer.onDispatch();
        },
      };
      try {
        const response = await transport.request(request, transportObserver);
        return {
          result: parseSourcesReadResponse(definition.id, response),
          dispatched: true,
        };
      } catch (error) {
        return {
          result: errorResult(definition.id, readTransportFailure(error)),
          dispatched,
        };
      }
    };
  }
  return Object.freeze(handlers);
}

export const createSourceWorkflowHandlers = createSourcesReadWorkflowHandlers;
export const createSourcesWorkflowHandlers = createSourcesReadWorkflowHandlers;
export const createSourceReadWorkflowHandlers = createSourcesReadWorkflowHandlers;

export type SourcesReadComposition = {
  readonly registry: Registry;
  readonly customWorkflowHandlers: SourcesReadWorkflowHandlers;
};
export type SourceComposition = SourcesReadComposition;
export type SourcesComposition = SourcesReadComposition;

export function composeSourcesReadOperations(
  registry: Registry,
  transport: ExecutorTransport,
  options?: SourceHandlerOptions,
  overlayInput: unknown = sourcesReadOverlayProjection,
): SourcesReadComposition {
  const composedRegistry = composeSourcesReadRegistry(registry, overlayInput);
  return Object.freeze({
    registry: composedRegistry,
    customWorkflowHandlers: createSourcesReadWorkflowHandlers(transport, options, composedRegistry),
  });
}

export const composeSourcesRead = composeSourcesReadOperations;
export const composeSourcesReads = composeSourcesReadOperations;
export const composeSources = composeSourcesReadOperations;
export const composeSource = composeSourcesReadOperations;
export const composeSourceReads = composeSourcesReadOperations;
export const composeSourceRead = composeSourcesReadOperations;
export const sourceReadOverlay = sourcesReadOverlayProjection;
