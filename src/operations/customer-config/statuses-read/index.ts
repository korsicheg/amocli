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
import {
  customerStatusesGetByIdId,
  customerStatusesListId,
  customerStatusesReadOverlayProjection,
} from './overlay.js';

export {
  CUSTOMER_STATUS_BY_ID_PATH,
  CUSTOMER_STATUS_GET_BY_ID_PATH,
  CUSTOMER_STATUS_PATH,
  CUSTOMER_STATUSES_PATH,
  CUSTOMER_STATUSES_GET_BY_ID_PATH,
  CUSTOMER_STATUSES_LIST_PATH,
  CustomerStatuses_getById,
  CustomerStatuses_list,
  customerStatusGetByIdId,
  customerStatusListId,
  customerStatusOperationIds,
  customerStatusOverlayOperations,
  customerStatusOverlayProjection,
  customerStatusReadOperationIds,
  customerStatusReadOverlayOperations,
  customerStatusReadOverlayProjection,
  customerStatusReadOverlayOperationIds,
  customerStatusesReadOverlayOperationIds,
  customerStatusesGetByIdId,
  customerStatusesListId,
  customerStatusesOperationIds,
  customerStatusesOverlayOperations,
  customerStatusesOverlayProjection,
  customerStatusesReadOperationIds,
  customerStatusesReadOverlayOperations,
  customerStatusesReadOverlayProjection,
  customerStatusesReadOperationIdsMap,
  statusesReadOperationIds,
} from './overlay.js';

export const CUSTOMER_STATUSES_MAX_RESPONSE_ITEMS = 250;
export const CUSTOMER_STATUSES_MAX_TEXT_LENGTH = 4096;
export const CUSTOMER_STATUSES_MAX_LINK_PROPERTIES = 64;
export const CUSTOMER_STATUSES_MAX_PROPERTIES = 64;
export const CUSTOMER_STATUSES_MAX_OPAQUE_DEPTH = 8;
export const CUSTOMER_STATUS_MAX_RESPONSE_ITEMS = CUSTOMER_STATUSES_MAX_RESPONSE_ITEMS;
export const CUSTOMER_STATUS_MAX_TEXT_LENGTH = CUSTOMER_STATUSES_MAX_TEXT_LENGTH;
export const customerStatusesListOperationId = customerStatusesListId;
export const customerStatusesGetByIdOperationId = customerStatusesGetByIdId;
export const customerStatusListOperationId = customerStatusesListId;
export const customerStatusGetByIdOperationId = customerStatusesGetByIdId;

const MAX_SAFE_ID = Number.MAX_SAFE_INTEGER;
const MAX_RESPONSE_ITEMS = CUSTOMER_STATUSES_MAX_RESPONSE_ITEMS;
const MAX_TEXT_LENGTH = CUSTOMER_STATUSES_MAX_TEXT_LENGTH;
const MAX_LINK_PROPERTIES = CUSTOMER_STATUSES_MAX_LINK_PROPERTIES;
const MAX_PROPERTIES = CUSTOMER_STATUSES_MAX_PROPERTIES;
const MAX_OPAQUE_DEPTH = CUSTOMER_STATUSES_MAX_OPAQUE_DEPTH;
const HAL_JSON_MEDIA_TYPE = 'application/hal+json';

export type CustomerStatusesReadQueryStyle = 'scalar';
export type CustomerStatusReadQueryStyle = CustomerStatusesReadQueryStyle;

export type CustomerStatusesReadOperationDefinition = {
  readonly id: OperationId;
  readonly request: {
    readonly parameters: readonly RegistryParameter[];
    readonly body: null;
    readonly inputSchema: JsonSchema;
    readonly queryStyle: CustomerStatusesReadQueryStyle;
  };
  readonly response: RegistryResponseProjection;
};
export type CustomerStatusReadOperationDefinition = CustomerStatusesReadOperationDefinition;
export type CustomerStatusesOperationDefinition = CustomerStatusesReadOperationDefinition;
export type CustomerStatusResponseValidator = (value: unknown) => ValidationResult;
export type CustomerStatusesReadResponseValidator = CustomerStatusResponseValidator;
export type CustomerStatusesResponseValidator = CustomerStatusResponseValidator;
export type CustomerStatusesReadWorkflowHandlers = Readonly<Record<string, CustomWorkflowHandler>>;
export type CustomerStatusReadWorkflowHandlers = CustomerStatusesReadWorkflowHandlers;
export type CustomerStatusesWorkflowHandlers = CustomerStatusesReadWorkflowHandlers;
export type CustomerStatusesReadHandlerOptions = Record<never, never>;
export type CustomerStatusHandlerOptions = CustomerStatusesReadHandlerOptions;

export const customerStatusPositiveIdSchema: JsonSchema = {
  type: 'integer',
  format: 'int64',
  minimum: 1,
  maximum: MAX_SAFE_ID,
};

const customerStatusNonNegativeIdSchema: JsonSchema = {
  type: 'integer',
  format: 'int64',
  minimum: 0,
  maximum: MAX_SAFE_ID,
};

export const customerStatusSortSchema: JsonSchema = {
  type: 'integer',
  minimum: -MAX_SAFE_ID,
  maximum: MAX_SAFE_ID,
};

export const customerStatusTextSchema: JsonSchema = {
  type: 'string',
  maxLength: MAX_TEXT_LENGTH,
};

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

function arraySchema(item: JsonSchema, maxItems: number, minItems = 0): JsonSchema {
  return { type: 'array', minItems, maxItems, items: item };
}

function boundedJsonValueSchema(depth: number): JsonSchema {
  const scalar: JsonSchema = {
    anyOf: [
      { type: 'string', maxLength: MAX_TEXT_LENGTH },
      { type: 'number' },
      { type: 'boolean' },
      { type: 'null' },
    ],
  };
  if (depth === 0) return scalar;
  const nested = boundedJsonValueSchema(depth - 1);
  return {
    anyOf: [
      scalar,
      { type: 'array', maxItems: MAX_PROPERTIES, items: nested },
      {
        type: 'object',
        maxProperties: MAX_PROPERTIES,
        propertyNames: { type: 'string', maxLength: MAX_TEXT_LENGTH },
        additionalProperties: nested,
      },
    ],
  };
}

const opaqueJsonValueSchema = boundedJsonValueSchema(MAX_OPAQUE_DEPTH);

export const customerStatusLinksSchema: JsonSchema = {
  type: 'object',
  maxProperties: MAX_LINK_PROPERTIES,
  propertyNames: { type: 'string', maxLength: MAX_TEXT_LENGTH },
  additionalProperties: opaqueJsonValueSchema,
};

const customerStatusTypeSchema: JsonSchema = {
  type: 'integer',
  format: 'int32',
  enum: [0, 1, 2, 3, 4],
};
const customerStatusConditionsSchema: JsonSchema = arraySchema(
  opaqueJsonValueSchema,
  MAX_PROPERTIES,
);
const customerStatusResponseProperties: Readonly<Record<string, JsonSchema>> = {
  _links: customerStatusLinksSchema,
  account_id: customerStatusPositiveIdSchema,
  color: customerStatusTextSchema,
  conditions: customerStatusConditionsSchema,
  id: customerStatusPositiveIdSchema,
  is_default: { type: 'boolean' },
  name: customerStatusTextSchema,
  sort: customerStatusSortSchema,
  type: customerStatusTypeSchema,
};

export const customerStatusResponseSchema: JsonSchema = objectSchema(
  customerStatusResponseProperties,
  ['id'],
  opaqueJsonValueSchema,
  MAX_PROPERTIES,
);
export const customerStatusItemResponseSchema = customerStatusResponseSchema;

const customerStatusesListResponseSchemaInternal: JsonSchema = objectSchema(
  {
    _embedded: objectSchema(
      {
        statuses: arraySchema(customerStatusResponseSchema, MAX_RESPONSE_ITEMS),
      },
      ['statuses'],
      opaqueJsonValueSchema,
      MAX_PROPERTIES,
    ),
    _links: customerStatusLinksSchema,
    _page: customerStatusNonNegativeIdSchema,
    _page_count: customerStatusNonNegativeIdSchema,
    _total_items: customerStatusNonNegativeIdSchema,
  },
  ['_embedded'],
  opaqueJsonValueSchema,
  MAX_PROPERTIES,
);

export const customerStatusesListResponseSchema = customerStatusesListResponseSchemaInternal;
export const customerStatusListResponseSchema = customerStatusesListResponseSchemaInternal;
export const customerStatusesResponseSchema = customerStatusesListResponseSchemaInternal;

const customerStatusEntityResponse: RegistryResponseProjection = {
  mediaType: HAL_JSON_MEDIA_TYPE,
  schema: customerStatusResponseSchema,
};
const customerStatusesListResponse: RegistryResponseProjection = {
  mediaType: HAL_JSON_MEDIA_TYPE,
  schema: customerStatusesListResponseSchemaInternal,
};

const readRisk = Object.freeze({
  effect: 'read' as const,
  level: 'low' as const,
  reversible: true as const,
  blastRadius: 'single' as const,
  externalEffect: 'none' as const,
  confirmation: 'never' as const,
});

export const customerStatusesReadRisk = readRisk;
export const customerStatusReadRisk = readRisk;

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

const definitions: readonly CustomerStatusesReadOperationDefinition[] = [
  {
    id: customerStatusesListId,
    request: {
      parameters: [],
      body: null,
      inputSchema: objectSchema({}),
      queryStyle: 'scalar',
    },
    response: customerStatusesListResponse,
  },
  {
    id: customerStatusesGetByIdId,
    request: {
      parameters: [pathParameter('id', customerStatusPositiveIdSchema)],
      body: null,
      inputSchema: objectSchema({ id: customerStatusPositiveIdSchema }, ['id']),
      queryStyle: 'scalar',
    },
    response: customerStatusEntityResponse,
  },
];

function keyed<T extends { readonly id: string }>(
  items: readonly T[],
): Readonly<Record<string, T>> {
  const result: Record<string, T> = {};
  for (const item of items) result[item.id] = item;
  return Object.freeze(result);
}

export const customerStatusesReadOperationDefinitions = keyed(definitions);
export const customerStatusReadOperationDefinitions = customerStatusesReadOperationDefinitions;
export const customerStatusesOperationDefinitions = customerStatusesReadOperationDefinitions;
export const customerStatusOperationDefinitions = customerStatusesReadOperationDefinitions;

export const customerStatusesReadArgumentSchemas = Object.freeze(
  Object.fromEntries(
    definitions.map((definition) => [definition.id, definition.request.inputSchema]),
  ),
) as Readonly<Record<string, JsonSchema>>;
export const customerStatusReadArgumentSchemas = customerStatusesReadArgumentSchemas;
export const customerStatusesArgumentSchemas = customerStatusesReadArgumentSchemas;
export const customerStatusArgumentSchemas = customerStatusesReadArgumentSchemas;

export const customerStatusesReadResponseValidators = Object.freeze(
  Object.fromEntries(
    definitions.map((definition) => [
      definition.id,
      (value: unknown) => validateJsonValue(value, definition.response.schema),
    ]),
  ),
) as Readonly<Record<string, CustomerStatusResponseValidator>>;
export const customerStatusReadResponseValidators = customerStatusesReadResponseValidators;
export const customerStatusesResponseValidators = customerStatusesReadResponseValidators;
export const customerStatusResponseValidators = customerStatusesReadResponseValidators;

export function customerStatusesReadOperationDefinition(
  operationId: unknown,
): CustomerStatusesReadOperationDefinition {
  const parsed = OperationIdSchema.safeParse(operationId);
  if (!parsed.success) throw new TypeError('customer status operation ID is invalid');
  const definition = customerStatusesReadOperationDefinitions[parsed.data];
  if (definition === undefined) {
    throw new TypeError(`customer status operation is not defined: ${parsed.data}`);
  }
  return definition;
}

export const customerStatusReadOperationDefinition = customerStatusesReadOperationDefinition;
export const customerStatusesOperationDefinition = customerStatusesReadOperationDefinition;
export const customerStatusOperationDefinition = customerStatusesReadOperationDefinition;

function definitionPath(definition: CustomerStatusesReadOperationDefinition): string {
  return operationIdentityFromId(definition.id).path;
}

export function composeCustomerStatusesReadOperation(
  operation: RegistryOperation,
  definition: CustomerStatusesReadOperationDefinition,
): RegistryOperation {
  if (operation.metadata.id !== definition.id) {
    throw new Error(`customer status operation definition does not match ${operation.metadata.id}`);
  }
  const identity = operationIdentityFromId(definition.id);
  const risk = operation.metadata.risk;
  if (
    !operation.dispatchable ||
    identity.product !== 'amocrm' ||
    identity.service !== 'crm' ||
    identity.method !== 'GET' ||
    operation.metadata.product !== 'amocrm' ||
    operation.metadata.service !== 'crm' ||
    operation.metadata.family !== 'customer-statuses-segments' ||
    operation.metadata.method !== 'GET' ||
    operation.metadata.path !== definitionPath(definition) ||
    operation.metadata.scope !== 'included' ||
    operation.metadata.availability !== 'feature-gated' ||
    risk.effect !== readRisk.effect ||
    risk.level !== readRisk.level ||
    risk.reversible !== readRisk.reversible ||
    risk.blastRadius !== readRisk.blastRadius ||
    risk.externalEffect !== readRisk.externalEffect ||
    risk.confirmation !== readRisk.confirmation
  ) {
    throw new Error(
      `customer status operation is not an owned feature-gated read: ${definition.id}`,
    );
  }
  return {
    ...operation,
    metadata: {
      ...operation.metadata,
      implementation: 'custom-workflow',
      verification: 'wire-tested',
      risk: readRisk,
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

export const composeCustomerStatusReadOperation = composeCustomerStatusesReadOperation;
export const composeCustomerStatusOperation = composeCustomerStatusesReadOperation;

export function normalizeCustomerStatusesReadOverlay(
  input: unknown = customerStatusesReadOverlayProjection,
): NormalizedOverlay {
  const normalized = normalizeOverlay(input, 't17c-customer-config-statuses-read');
  const actual = Object.keys(normalized.operations).sort();
  const expected = definitions.map((definition) => definition.id).sort();
  if (actual.length !== expected.length || actual.some((id, index) => id !== expected[index])) {
    throw new Error('customer statuses read overlay must contain exactly the operations');
  }
  for (const definition of definitions) {
    const correction = normalized.operations[definition.id];
    if (correction?.rawBody !== false || correction.requestBodySchema !== undefined) {
      throw new Error(`customer statuses read overlay projection is invalid: ${definition.id}`);
    }
  }
  return normalized;
}

export const normalizeCustomerStatusReadOverlay = normalizeCustomerStatusesReadOverlay;
export const normalizeCustomerStatusesOverlay = normalizeCustomerStatusesReadOverlay;
export const normalizeCustomerStatusOverlay = normalizeCustomerStatusesReadOverlay;

export function composeCustomerStatusesReadRegistry(
  registry: Registry,
  overlayInput: unknown = customerStatusesReadOverlayProjection,
): Registry {
  const overlay = normalizeCustomerStatusesReadOverlay(overlayInput);
  const operations: Record<string, RegistryOperation> = { ...registry.operations };
  for (const definition of definitions) {
    if (overlay.operations[definition.id] === undefined) {
      throw new Error(`customer status overlay operation is missing: ${definition.id}`);
    }
    const operation = operations[definition.id];
    if (operation === undefined) {
      throw new Error(`customer status operation is missing: ${definition.id}`);
    }
    operations[definition.id] = composeCustomerStatusesReadOperation(operation, definition);
  }
  return { ...registry, operations };
}

export const composeCustomerStatusReadRegistry = composeCustomerStatusesReadRegistry;
export const composeCustomerStatusesRegistry = composeCustomerStatusesReadRegistry;
export const composeCustomerStatusRegistry = composeCustomerStatusesReadRegistry;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function assertArguments(value: unknown, schema: JsonSchema): Record<string, unknown> {
  if (!validateJsonValue(value, schema).success || !isRecord(value)) {
    throw new TypeError('customer statuses read arguments are invalid');
  }
  return value;
}

function assertSafeId(value: unknown, name: string): number {
  if (
    typeof value !== 'number' ||
    !Number.isSafeInteger(value) ||
    value < 1 ||
    value > MAX_SAFE_ID
  ) {
    throw new TypeError(`customer status ${name} must be a positive safe integer`);
  }
  return value;
}

function compilePath(
  definition: CustomerStatusesReadOperationDefinition,
  args: Record<string, unknown>,
): string {
  let path = definitionPath(definition);
  for (const parameter of definition.request.parameters) {
    if (parameter.location !== 'path') continue;
    if (!Object.hasOwn(args, parameter.name) || args[parameter.name] === undefined) {
      throw new TypeError(`customer status path parameter ${parameter.name} is missing`);
    }
    path = path.replaceAll(
      `{${parameter.name}}`,
      encodeURIComponent(String(assertSafeId(args[parameter.name], parameter.name))),
    );
  }
  if (path.includes('{') || path.includes('}')) {
    throw new TypeError('customer status operation path is unresolved');
  }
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

export const customerStatusesReadRetryPolicy = readRetryPolicy;
export const customerStatusReadRetryPolicy = readRetryPolicy;
export const customerStatusesRetryPolicy = readRetryPolicy;

export function compileCustomerStatusesReadRequest(
  operationId: unknown,
  argumentsValue: unknown,
  accountId: AccountId,
  signal: AbortSignal,
  composedOperation?: RegistryOperation,
): TransportRequest {
  const definition = customerStatusesReadOperationDefinition(operationId);
  const inputSchema = composedOperation?.request.inputSchema ?? definition.request.inputSchema;
  const args = assertArguments(argumentsValue, inputSchema);
  return {
    accountId,
    method: 'GET',
    path: compilePath(definition, args),
    effect: composedOperation?.metadata.risk.effect ?? 'read',
    operationId: definition.id,
    headers: {
      accept: composedOperation?.response?.mediaType ?? definition.response.mediaType,
    },
    retryPolicy: readRetryPolicy,
    signal,
  };
}

export const compileCustomerStatusReadRequest = compileCustomerStatusesReadRequest;
export const compileCustomerStatusesRequest = compileCustomerStatusesReadRequest;
export const compileCustomerStatusRequest = compileCustomerStatusesReadRequest;

function mediaTypeMatches(actual: string | null, expected: string): boolean {
  if (actual === null) return false;
  return actual.split(';', 1)[0]?.trim().toLowerCase() === expected.toLowerCase();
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
  if (response.status === 400) {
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
      'upstream-tariff-unavailable',
    );
  }
  if (response.status === 422) {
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
  if (status === 401 || status === 403) {
    return transportResultError(
      ERROR_CODES.AUTHENTICATION_ERROR,
      false,
      status,
      status === 403 ? 'upstream-rights' : 'upstream-authentication',
    );
  }
  if (status === 402 || status === 422) {
    return transportResultError(
      ERROR_CODES.FEATURE_UNAVAILABLE,
      false,
      status,
      status === 402 ? 'upstream-tariff-unavailable' : 'upstream-feature-unavailable',
    );
  }
  const code = errorCodeFromUnknown(error);
  if (code === ERROR_CODES.UNKNOWN_OUTCOME) {
    return transportResultError(
      ERROR_CODES.UPSTREAM_FAILURE,
      false,
      status,
      'read-transport-failure',
    );
  }
  if (code !== undefined) {
    return transportResultError(code, false, status, 'read-transport-failure');
  }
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

export function parseCustomerStatusesReadResponse(
  operationId: unknown,
  response: BoundedHttpResponse,
  expectedId?: number,
): ResultEnvelope {
  const definition = customerStatusesReadOperationDefinition(operationId);
  const error = responseError(response);
  if (error !== undefined) return errorResult(definition.id, error);
  if (response.body.byteLength === 0) {
    return errorResult(
      definition.id,
      executorError(ERROR_CODES.UPSTREAM_FAILURE, 'never', response.status, 'response-body-empty'),
    );
  }
  if (!mediaTypeMatches(response.headers.get('content-type'), definition.response.mediaType)) {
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
  const validator = customerStatusesReadResponseValidators[definition.id];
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
  if (
    definition.id === customerStatusesGetByIdId &&
    expectedId !== undefined &&
    (!isRecord(value) || value['id'] !== expectedId)
  ) {
    return errorResult(
      definition.id,
      executorError(
        ERROR_CODES.UPSTREAM_FAILURE,
        'never',
        response.status,
        'response-correlation-invalid',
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

export const parseCustomerStatusReadResponse = parseCustomerStatusesReadResponse;
export const parseCustomerStatusesResponse = parseCustomerStatusesReadResponse;
export const parseCustomerStatusResponse = parseCustomerStatusesReadResponse;

export function createCustomerStatusesReadWorkflowHandlers(
  transport: ExecutorTransport,
  _options?: CustomerStatusesReadHandlerOptions,
  composedRegistry?: Registry,
): CustomerStatusesReadWorkflowHandlers {
  const handlers: Record<string, CustomWorkflowHandler> = {};
  for (const definition of definitions) {
    handlers[definition.id] = async ({
      arguments: argumentsValue,
      accountId,
      signal,
      observer,
    }) => {
      const composedOperation = composedRegistry?.operations[definition.id];
      const request = compileCustomerStatusesReadRequest(
        definition.id,
        argumentsValue,
        accountId,
        signal,
        composedOperation,
      );
      const expectedId =
        definition.id === customerStatusesGetByIdId && isRecord(argumentsValue)
          ? assertSafeId(argumentsValue['id'], 'requested id')
          : undefined;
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
        if (!dispatched) {
          dispatched = true;
          observer.onDispatch();
        }
        return {
          result: parseCustomerStatusesReadResponse(definition.id, response, expectedId),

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

export const createCustomerStatusReadWorkflowHandlers = createCustomerStatusesReadWorkflowHandlers;
export const createCustomerStatusWorkflowHandlers = createCustomerStatusesReadWorkflowHandlers;
export const createCustomerStatusesWorkflowHandlers = createCustomerStatusesReadWorkflowHandlers;

export type CustomerStatusesReadComposition = {
  readonly registry: Registry;
  readonly customWorkflowHandlers: CustomerStatusesReadWorkflowHandlers;
};
export type CustomerStatusReadComposition = CustomerStatusesReadComposition;
export type CustomerStatusesComposition = CustomerStatusesReadComposition;

export function composeCustomerStatusesRead(
  registry: Registry,
  transport: ExecutorTransport,
  options?: CustomerStatusesReadHandlerOptions,
  overlayInput: unknown = customerStatusesReadOverlayProjection,
): CustomerStatusesReadComposition {
  const composedRegistry = composeCustomerStatusesReadRegistry(registry, overlayInput);
  return Object.freeze({
    registry: composedRegistry,
    customWorkflowHandlers: createCustomerStatusesReadWorkflowHandlers(
      transport,
      options,
      composedRegistry,
    ),
  });
}

export const composeCustomerStatusRead = composeCustomerStatusesRead;
export const composeCustomerStatuses = composeCustomerStatusesRead;
export const composeCustomerStatus = composeCustomerStatusesRead;
export const customerStatusesReadOverlay = customerStatusesReadOverlayProjection;
export const customerStatusReadOverlay = customerStatusesReadOverlayProjection;
export const customerStatusesOverlay = customerStatusesReadOverlayProjection;
export const customerStatusOverlay = customerStatusesReadOverlayProjection;
