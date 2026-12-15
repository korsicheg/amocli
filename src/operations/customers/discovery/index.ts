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
import { customerOverlayProjection, customersGetByIdId, customersListId } from './overlay.js';

export { customerOperationIds, customersGetByIdId, customersListId } from './overlay.js';

const MAX_SAFE_ID = Number.MAX_SAFE_INTEGER;
const MAX_INT32 = 2_147_483_647;
const MAX_LIST_LIMIT = 250;
const MAX_QUERY_LENGTH = 256;
const MAX_TEXT_LENGTH = 4096;
const MAX_FILTER_ITEMS = 100;
const MAX_RESPONSE_ITEMS = MAX_LIST_LIMIT;
const MAX_CUSTOM_FIELDS = 100;
const MAX_LINK_PROPERTIES = 64;
const JSON_MEDIA_TYPE = 'application/json';

export type CustomerQueryStyle = 'scalar' | 'deep-object';

export type CustomerOperationDefinition = {
  readonly id: OperationId;
  readonly request: {
    readonly parameters: readonly RegistryParameter[];
    readonly body: null;
    readonly inputSchema: JsonSchema;
    readonly queryStyle: CustomerQueryStyle;
  };
  readonly response: RegistryResponseProjection;
};

export type CustomersOperationDefinition = CustomerOperationDefinition;
export type CustomerResponseValidator = (value: unknown) => ValidationResult;
export type CustomerWorkflowHandlers = Readonly<Record<string, CustomWorkflowHandler>>;
export type CustomersWorkflowHandlers = CustomerWorkflowHandlers;
export type CustomerHandlerOptions = Record<never, never>;
export type CustomersHandlerOptions = CustomerHandlerOptions;

const positiveIdSchema: JsonSchema = {
  type: 'integer',
  format: 'int64',
  minimum: 1,
  maximum: MAX_SAFE_ID,
};

const nonNegativeIdSchema: JsonSchema = {
  type: 'integer',
  format: 'int64',
  minimum: 0,
  maximum: MAX_SAFE_ID,
};

const timestampSchema: JsonSchema = {
  type: 'integer',
  format: 'int64',
  minimum: 0,
  maximum: MAX_SAFE_ID,
};

const pageSchema: JsonSchema = {
  type: 'integer',
  format: 'int32',
  minimum: 1,
  maximum: MAX_INT32,
};

const limitSchema: JsonSchema = {
  type: 'integer',
  format: 'int32',
  minimum: 1,
  maximum: MAX_LIST_LIMIT,
};

const queryTextSchema: JsonSchema = {
  type: 'string',
  minLength: 1,
  maxLength: MAX_QUERY_LENGTH,
};

const withSchema = queryTextSchema;
const filterTextSchema: JsonSchema = {
  type: 'string',
  minLength: 1,
  maxLength: MAX_TEXT_LENGTH,
};

function nullable(schema: JsonSchema): JsonSchema {
  return { anyOf: [schema, { type: 'null' }] };
}

function objectSchema(
  properties: Readonly<Record<string, JsonSchema>>,
  required: readonly string[] = [],
  additionalProperties = false,
): JsonSchema {
  return {
    type: 'object',
    properties,
    required,
    additionalProperties,
  };
}

function arraySchema(item: JsonSchema, minItems = 0, maxItems = MAX_FILTER_ITEMS): JsonSchema {
  return { type: 'array', minItems, maxItems, items: item };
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

const refEntitySchema: JsonSchema = objectSchema(
  {
    _links: { type: 'object', maxProperties: MAX_LINK_PROPERTIES, additionalProperties: true },
    id: positiveIdSchema,
  },
  [],
  true,
);

const tagSchema: JsonSchema = objectSchema(
  {
    color: nullable({ type: 'string', maxLength: MAX_TEXT_LENGTH }),
    id: positiveIdSchema,
    name: nullable({ type: 'string', maxLength: MAX_TEXT_LENGTH }),
  },
  [],
  true,
);

const customScalarSchema: JsonSchema = {
  anyOf: [
    { type: 'string', maxLength: MAX_TEXT_LENGTH },
    { type: 'number', minimum: -MAX_SAFE_ID, maximum: MAX_SAFE_ID },
    { type: 'boolean' },
    { type: 'null' },
  ],
};

const customFieldValueSchema: JsonSchema = objectSchema(
  {
    enum_code: { type: 'string', minLength: 1, maxLength: MAX_TEXT_LENGTH },
    enum_id: positiveIdSchema,
    value: customScalarSchema,
  },
  ['value'],
  true,
);

const customFieldSchema: JsonSchema = objectSchema(
  {
    field_code: { type: 'string', minLength: 1, maxLength: MAX_TEXT_LENGTH },
    field_id: positiveIdSchema,
    values: arraySchema(customFieldValueSchema, 0, MAX_CUSTOM_FIELDS),
  },
  ['values'],
  true,
);

const customFieldsValuesSchema: JsonSchema = {
  anyOf: [arraySchema(customFieldSchema, 0, MAX_CUSTOM_FIELDS), { type: 'null' }],
};

const customerEmbeddedSchema: JsonSchema = objectSchema(
  {
    catalog_elements: arraySchema(refEntitySchema, 0, MAX_RESPONSE_ITEMS),
    companies: arraySchema(refEntitySchema, 0, MAX_RESPONSE_ITEMS),
    contacts: arraySchema(refEntitySchema, 0, MAX_RESPONSE_ITEMS),
    segments: arraySchema(refEntitySchema, 0, MAX_RESPONSE_ITEMS),
    tags: arraySchema(tagSchema, 0, MAX_RESPONSE_ITEMS),
  },
  [],
  true,
);

const linksSchema: JsonSchema = {
  type: 'object',
  maxProperties: MAX_LINK_PROPERTIES,
  additionalProperties: true,
};

const nullableStringSchema = nullable({ type: 'string', maxLength: MAX_TEXT_LENGTH });
const nullableIdSchema = nullable(nonNegativeIdSchema);
const nullableTimestampSchema = nullable(timestampSchema);
const nullableIntegerSchema = nullable({
  type: 'integer',
  format: 'int64',
  minimum: 0,
  maximum: MAX_SAFE_ID,
});
const nullableIntegerMoneySchema = nullable({
  type: 'integer',
  format: 'int64',
});
const nullableMinorUnitMoneySchema = nullable({ type: 'number' });

const customerResponseProperties: Readonly<Record<string, JsonSchema>> = {
  _embedded: customerEmbeddedSchema,
  _links: linksSchema,
  account_id: nullableIdSchema,
  average_check: nullableIntegerMoneySchema,
  average_check_with_minor_units: nullableMinorUnitMoneySchema,
  closest_task_at: nullableTimestampSchema,
  created_at: nullableTimestampSchema,
  created_by: nullableIdSchema,
  custom_fields_values: customFieldsValuesSchema,
  group_id: nullableIdSchema,
  id: positiveIdSchema,
  is_deleted: nullable({ type: 'boolean' }),
  ltv: nullableIntegerMoneySchema,
  ltv_with_minor_units: nullableMinorUnitMoneySchema,
  main_user_id: nullableIdSchema,
  name: nullableStringSchema,
  next_date: nullableTimestampSchema,
  next_price: nullableIntegerMoneySchema,
  next_price_with_minor_units: nullableMinorUnitMoneySchema,
  periodicity: nullableIntegerSchema,
  purchases_count: nullableIntegerSchema,
  responsible_user_id: nullableIdSchema,
  status_id: nullableIdSchema,
  updated_at: nullableTimestampSchema,
  updated_by: nullableIdSchema,
};

const customerResponseItemSchema: JsonSchema = objectSchema(
  customerResponseProperties,
  ['id'],
  true,
);

const customerListResponseSchema: JsonSchema = objectSchema(
  {
    _embedded: objectSchema(
      { customers: arraySchema(customerResponseItemSchema, 0, MAX_RESPONSE_ITEMS) },
      ['customers'],
      true,
    ),
    _links: linksSchema,
    _page: nullable(pageSchema),
  },
  ['_embedded'],
  true,
);

const customerEntityResponse: RegistryResponseProjection = {
  mediaType: JSON_MEDIA_TYPE,
  schema: customerResponseItemSchema,
};

const customerListResponse: RegistryResponseProjection = {
  mediaType: JSON_MEDIA_TYPE,
  schema: customerListResponseSchema,
};

const rangeSchema: JsonSchema = {
  type: 'object',
  properties: { from: nonNegativeIdSchema, to: nonNegativeIdSchema },
  required: [],
  additionalProperties: false,
  minProperties: 1,
};

function scalarOrArray(schema: JsonSchema): JsonSchema {
  return { anyOf: [schema, arraySchema(schema, 1, MAX_FILTER_ITEMS)] };
}

const numericFilterSchema = scalarOrArray(nonNegativeIdSchema);
const textFilterSchema = scalarOrArray(filterTextSchema);
const rangeOrNumericFilterSchema: JsonSchema = {
  anyOf: [numericFilterSchema, rangeSchema],
};

const customFilterScalarSchema: JsonSchema = {
  anyOf: [nonNegativeIdSchema, filterTextSchema],
};
const customFilterValueSchema: JsonSchema = {
  anyOf: [
    customFilterScalarSchema,
    arraySchema(customFilterScalarSchema, 1, MAX_FILTER_ITEMS),
    rangeSchema,
  ],
};
const customFieldsFilterSchema: JsonSchema = {
  type: 'object',
  maxProperties: MAX_CUSTOM_FIELDS,
  propertyNames: {
    type: 'string',
    pattern: '^[1-9][0-9]*$',
    maxLength: 20,
  },
  additionalProperties: customFilterValueSchema,
};

const customerFilterSchema: JsonSchema = objectSchema(
  {
    closest_task_at: rangeOrNumericFilterSchema,
    created_at: rangeOrNumericFilterSchema,
    created_by: numericFilterSchema,
    custom_fields_values: customFieldsFilterSchema,
    id: numericFilterSchema,
    name: textFilterSchema,
    responsible_user_id: numericFilterSchema,
    updated_at: rangeOrNumericFilterSchema,
    updated_by: numericFilterSchema,
  },
  [],
  false,
);

const orderFieldNames = [
  'average_check',
  'closest_task_at',
  'created_at',
  'id',
  'ltv',
  'name',
  'next_date',
  'next_price',
  'periodicity',
  'purchases_count',
  'responsible_user_id',
  'status_id',
  'updated_at',
] as const;

const orderSchema: JsonSchema = {
  type: 'object',
  minProperties: 1,
  maxProperties: 1,
  propertyNames: { type: 'string', enum: [...orderFieldNames] },
  additionalProperties: { type: 'string', enum: ['asc', 'desc'] },
};

const listParameters = [
  queryParameter('filter', customerFilterSchema),
  queryParameter('limit', limitSchema),
  queryParameter('order', orderSchema),
  queryParameter('page', pageSchema),
  queryParameter('query', { anyOf: [queryTextSchema, nonNegativeIdSchema] }),
  queryParameter('with', withSchema),
] as const;

const definitions: readonly CustomerOperationDefinition[] = [
  {
    id: customersListId,
    request: {
      parameters: listParameters,
      body: null,
      inputSchema: objectSchema({
        filter: customerFilterSchema,
        limit: limitSchema,
        order: orderSchema,
        page: pageSchema,
        query: { anyOf: [queryTextSchema, nonNegativeIdSchema] },
        with: withSchema,
      }),
      queryStyle: 'deep-object',
    },
    response: customerListResponse,
  },
  {
    id: customersGetByIdId,
    request: {
      parameters: [pathParameter('id', positiveIdSchema), queryParameter('with', withSchema)],
      body: null,
      inputSchema: objectSchema({ id: positiveIdSchema, with: withSchema }, ['id']),
      queryStyle: 'scalar',
    },
    response: customerEntityResponse,
  },
];

function keyed<T extends { readonly id: string }>(
  items: readonly T[],
): Readonly<Record<string, T>> {
  const result: Record<string, T> = {};
  for (const item of items) result[item.id] = item;
  return Object.freeze(result);
}

export const customerOperationDefinitions = keyed(definitions);
export const customersOperationDefinitions = customerOperationDefinitions;

export const customerArgumentSchemas = Object.freeze(
  Object.fromEntries(
    definitions.map((definition) => [definition.id, definition.request.inputSchema]),
  ),
) as Readonly<Record<string, JsonSchema>>;
export const customersArgumentSchemas = customerArgumentSchemas;

export const customerResponseValidators = Object.freeze(
  Object.fromEntries(
    definitions.map((definition) => [
      definition.id,
      (value: unknown) => validateJsonValue(value, definition.response.schema),
    ]),
  ),
) as Readonly<Record<string, CustomerResponseValidator>>;
export const customersResponseValidators = customerResponseValidators;

export function customerOperationDefinition(operationId: unknown): CustomerOperationDefinition {
  const parsed = OperationIdSchema.safeParse(operationId);
  if (!parsed.success) throw new TypeError('customer operation ID is invalid');
  const definition = customerOperationDefinitions[parsed.data];
  if (definition === undefined) {
    throw new TypeError(`customer operation is not defined: ${parsed.data}`);
  }
  return definition;
}

export const customersOperationDefinition = customerOperationDefinition;

function definitionPath(definition: CustomerOperationDefinition): string {
  return operationIdentityFromId(definition.id).path;
}

export function composeCustomerOperation(
  operation: RegistryOperation,
  definition: CustomerOperationDefinition,
): RegistryOperation {
  if (operation.metadata.id !== definition.id) {
    throw new Error(`customer operation definition does not match ${operation.metadata.id}`);
  }
  const identity = operationIdentityFromId(definition.id);
  if (
    identity.product !== 'amocrm' ||
    identity.service !== 'crm' ||
    identity.method !== 'GET' ||
    operation.metadata.method !== 'GET' ||
    operation.metadata.path !== definitionPath(definition) ||
    operation.metadata.family !== 'customers' ||
    operation.metadata.availability !== 'feature-gated' ||
    operation.metadata.risk.effect !== 'read'
  ) {
    throw new Error(`customer operation is not an owned feature-gated read: ${definition.id}`);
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

export const composeCustomersOperation = composeCustomerOperation;

export function normalizeCustomerOverlay(
  input: unknown = customerOverlayProjection,
): NormalizedOverlay {
  const normalized = normalizeOverlay(input, 't16a-customers-discovery');
  const actual = Object.keys(normalized.operations).sort();
  const expected = definitions.map((definition) => definition.id).sort();
  if (actual.length !== expected.length || actual.some((id, index) => id !== expected[index])) {
    throw new Error('customer overlay must contain exactly the operations');
  }
  for (const definition of definitions) {
    const operation = normalized.operations[definition.id];
    if (operation?.rawBody !== false || operation.requestBodySchema !== undefined) {
      throw new Error(`customer overlay projection is invalid: ${definition.id}`);
    }
  }
  return normalized;
}

export const normalizeCustomersOverlay = normalizeCustomerOverlay;

export function composeCustomerRegistry(
  registry: Registry,
  overlayInput: unknown = customerOverlayProjection,
): Registry {
  normalizeCustomerOverlay(overlayInput);
  const operations: Record<string, RegistryOperation> = { ...registry.operations };
  for (const definition of definitions) {
    const operation = operations[definition.id];
    if (operation === undefined) throw new Error(`customer operation is missing: ${definition.id}`);
    operations[definition.id] = composeCustomerOperation(operation, definition);
  }
  return { ...registry, operations };
}

export const composeCustomersRegistry = composeCustomerRegistry;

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
    throw new TypeError(`customer ${name} must be a positive safe integer`);
  }
  return value;
}

function compilePath(
  definition: CustomerOperationDefinition,
  args: Record<string, unknown>,
): string {
  let path = definitionPath(definition);
  for (const parameter of definition.request.parameters) {
    if (parameter.location !== 'path') continue;
    if (!Object.hasOwn(args, parameter.name) || args[parameter.name] === undefined) {
      throw new TypeError(`customer path parameter ${parameter.name} is missing`);
    }
    path = path.replaceAll(
      `{${parameter.name}}`,
      encodeURIComponent(String(assertSafeId(args[parameter.name], parameter.name))),
    );
  }
  if (path.includes('{') || path.includes('}')) throw new TypeError('customer path is unresolved');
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

export const customerReadRetryPolicy = readRetryPolicy;

export function compileCustomerRequest(
  operationId: unknown,
  argumentsValue: unknown,
  accountId: AccountId,
  signal: AbortSignal,
  composedOperation?: RegistryOperation,
): TransportRequest {
  const definition = customerOperationDefinition(operationId);
  const inputSchema = composedOperation?.request.inputSchema ?? definition.request.inputSchema;
  const validation = validateJsonValue(argumentsValue, inputSchema);
  if (!validation.success || !isRecord(argumentsValue)) {
    throw new TypeError('customer arguments are invalid');
  }
  const query = new URLSearchParams();
  for (const parameter of definition.request.parameters) {
    if (parameter.location !== 'query') continue;
    const value = argumentsValue[parameter.name];
    if (value === undefined) continue;
    if (parameter.name === 'filter' || parameter.name === 'order') {
      appendDeepQuery(query, parameter.name, value);
    } else {
      query.append(parameter.name, scalarQueryValue(value, parameter.name));
    }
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

function jsonMediaType(mediaType: string | null | undefined): boolean {
  if (mediaType === null || mediaType === undefined) return false;
  const value = mediaType.toLowerCase().split(';', 1)[0] ?? '';
  return value === 'application/json' || value.endsWith('+json');
}

function responseError(response: BoundedHttpResponse): NormalizedError | undefined {
  if (response.status >= 200 && response.status < 300) return undefined;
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
  if (response.status === 402 || response.status === 403 || response.status === 404) {
    return executorError(
      ERROR_CODES.FEATURE_UNAVAILABLE,
      'never',
      response.status,
      response.status === 404 ? 'upstream-feature-absent' : 'upstream-feature-unavailable',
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

export function parseCustomerResponse(
  operationId: unknown,
  response: BoundedHttpResponse,
): ResultEnvelope {
  const definition = customerOperationDefinition(operationId);
  const error = responseError(response);
  if (error !== undefined) return errorResult(definition.id, error);
  if (response.body.byteLength === 0) return successResult(definition.id);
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
  const validator = customerResponseValidators[definition.id];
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

export const parseCustomersResponse = parseCustomerResponse;

export function createCustomerWorkflowHandlers(
  transport: ExecutorTransport,
  _options?: CustomerHandlerOptions,
  composedRegistry?: Registry,
): CustomerWorkflowHandlers {
  const handlers: Record<string, CustomWorkflowHandler> = {};
  for (const definition of definitions) {
    handlers[definition.id] = async ({
      arguments: argumentsValue,
      accountId,
      signal,
      observer,
    }) => {
      const composedOperation = composedRegistry?.operations[definition.id];
      const request = compileCustomerRequest(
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
          result: parseCustomerResponse(definition.id, response),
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

export const createCustomersWorkflowHandlers = createCustomerWorkflowHandlers;

export type CustomerComposition = {
  readonly registry: Registry;
  readonly customWorkflowHandlers: CustomerWorkflowHandlers;
};
export type CustomersComposition = CustomerComposition;

export function composeCustomers(
  registry: Registry,
  transport: ExecutorTransport,
  options?: CustomerHandlerOptions,
  overlayInput: unknown = customerOverlayProjection,
): CustomerComposition {
  const composedRegistry = composeCustomerRegistry(registry, overlayInput);
  return Object.freeze({
    registry: composedRegistry,
    customWorkflowHandlers: createCustomerWorkflowHandlers(transport, options, composedRegistry),
  });
}

export const composeCustomer = composeCustomers;
export const composeCustomerDiscovery = composeCustomers;
export const composeCustomersDiscovery = composeCustomers;
export const customerOverlay = customerOverlayProjection;
