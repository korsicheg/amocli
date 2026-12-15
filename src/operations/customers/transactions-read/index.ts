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
  customerTransactionsListByCustomerId,
  customerTransactionsListId,
  customerTransactionsReadOverlayProjection,
} from './overlay.js';

export {
  CUSTOMER_TRANSACTIONS_BY_CUSTOMER_PATH,
  CUSTOMER_TRANSACTIONS_LIST_PATH,
  CustomerTransactions_list,
  CustomerTransactions_listByCustomer,
  customerTransactionList,
  customerTransactionListByCustomer,
  customerTransactionListByCustomerId,
  customerTransactionListId,
  customerTransactionsList,
  customerTransactionsListByCustomer,
  customerTransactionsListByCustomerId,
  customerTransactionsListId,
  customerTransactionsOperationIds,
  customerTransactionsReadOperationIds,
  customerTransactionsReadOverlayOperations,
  customerTransactionsReadOverlayProjection,
  customerTransactionsOverlayOperations,
  customerTransactionsOverlayProjection,
  transactionReadOverlayOperations,
  transactionReadOverlayProjection,
  transactionList,
  transactionListByCustomer,
  transactionListByCustomerId,
  transactionListId,
  transactionOperationIds,
  transactionReadOperationIds,
  transactionOverlayOperations,
  transactionOverlayProjection,
  transactionsOperationIds,
  transactionsReadOperationIds,
  transactionsReadOverlayOperations,
  transactionsReadOverlayProjection,
  transactionsOverlayProjection,
} from './overlay.js';

const MAX_SAFE_ID = Number.MAX_SAFE_INTEGER;
const MAX_INT32 = 2_147_483_647;
const MAX_LIST_LIMIT = 250;
const MAX_FILTER_ITEMS = 100;
const MAX_FILTER_PROPERTIES = 100;
const MAX_FILTER_DEPTH = 8;
const MAX_RESPONSE_ITEMS = MAX_LIST_LIMIT;
const MAX_LINK_PROPERTIES = 64;
const MAX_TEXT_LENGTH = 4096;
const JSON_MEDIA_TYPE = 'application/json';
const HAL_JSON_MEDIA_TYPE = 'application/hal+json';

export type CustomerTransactionsReadQueryStyle = 'scalar' | 'deep-object';
export type TransactionReadQueryStyle = CustomerTransactionsReadQueryStyle;

export type CustomerTransactionsReadOperationDefinition = {
  readonly id: OperationId;
  readonly request: {
    readonly parameters: readonly RegistryParameter[];
    readonly body: null;
    readonly inputSchema: JsonSchema;
    readonly queryStyle: CustomerTransactionsReadQueryStyle;
  };
  readonly response: RegistryResponseProjection;
};

export type CustomerTransactionOperationDefinition = CustomerTransactionsReadOperationDefinition;
export type CustomerTransactionsOperationDefinition = CustomerTransactionsReadOperationDefinition;
export type TransactionOperationDefinition = CustomerTransactionsReadOperationDefinition;
export type CustomerTransactionsReadResponseValidator = (value: unknown) => ValidationResult;
export type CustomerTransactionResponseValidator = CustomerTransactionsReadResponseValidator;
export type CustomerTransactionsResponseValidator = CustomerTransactionsReadResponseValidator;
export type TransactionResponseValidator = CustomerTransactionsReadResponseValidator;
export type CustomerTransactionsReadWorkflowHandlers = Readonly<
  Record<string, CustomWorkflowHandler>
>;
export type CustomerTransactionWorkflowHandlers = CustomerTransactionsReadWorkflowHandlers;
export type CustomerTransactionsWorkflowHandlers = CustomerTransactionsReadWorkflowHandlers;
export type TransactionWorkflowHandlers = CustomerTransactionsReadWorkflowHandlers;
export type CustomerTransactionsReadHandlerOptions = Record<never, never>;
export type CustomerTransactionHandlerOptions = CustomerTransactionsReadHandlerOptions;
export type CustomerTransactionsHandlerOptions = CustomerTransactionsReadHandlerOptions;
export type TransactionHandlerOptions = CustomerTransactionsReadHandlerOptions;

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

const signedMoneySchema: JsonSchema = {
  type: 'integer',
  format: 'int64',
  minimum: -MAX_SAFE_ID,
  maximum: MAX_SAFE_ID,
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

function deepFilterValueSchema(depth: number): JsonSchema {
  const scalar: JsonSchema = {
    anyOf: [
      { type: 'string', maxLength: MAX_TEXT_LENGTH },
      { type: 'number' },
      { type: 'boolean' },
      { type: 'null' },
    ],
  };
  if (depth === 0) return scalar;
  return {
    anyOf: [
      scalar,
      {
        type: 'array',
        maxItems: MAX_FILTER_ITEMS,
        items: deepFilterValueSchema(depth - 1),
      },
      {
        type: 'object',
        maxProperties: MAX_FILTER_PROPERTIES,
        additionalProperties: deepFilterValueSchema(depth - 1),
      },
    ],
  };
}

const transactionFilterSchema: JsonSchema = {
  type: 'object',
  maxProperties: MAX_FILTER_PROPERTIES,
  additionalProperties: deepFilterValueSchema(MAX_FILTER_DEPTH),
};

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

const halLinksSchema: JsonSchema = {
  type: 'object',
  maxProperties: MAX_LINK_PROPERTIES,
  additionalProperties: true,
};

const transactionEmbeddedSchema: JsonSchema = {
  type: 'object',
  maxProperties: MAX_LINK_PROPERTIES,
  additionalProperties: true,
};

const transactionResponseProperties: Readonly<Record<string, JsonSchema>> = {
  _embedded: transactionEmbeddedSchema,
  _links: halLinksSchema,
  comment: { type: 'string', maxLength: MAX_TEXT_LENGTH },
  created_at: timestampSchema,
  created_by: nonNegativeIdSchema,
  customer_id: positiveIdSchema,
  id: positiveIdSchema,
  price: signedMoneySchema,
};

const transactionResponseItemSchema: JsonSchema = objectSchema(
  transactionResponseProperties,
  ['id'],
  true,
);

const transactionCollectionSchema: JsonSchema = objectSchema(
  {
    _embedded: objectSchema(
      {
        transactions: arraySchema(transactionResponseItemSchema, 0, MAX_RESPONSE_ITEMS),
      },
      ['transactions'],
      true,
    ),
    _links: halLinksSchema,
    _page: nullable(pageSchema),
  },
  ['_embedded'],
  true,
);

export const customerTransactionItemResponseSchema = transactionResponseItemSchema;
export const customerTransactionResponseSchema = transactionResponseItemSchema;
export const customerTransactionCollectionResponseSchema = transactionCollectionSchema;
export const customerTransactionsResponseSchema = transactionCollectionSchema;
export const transactionItemResponseSchema = transactionResponseItemSchema;
export const transactionResponseSchema = transactionCollectionSchema;
export const transactionCollectionResponseSchema = transactionCollectionSchema;

const listParameters: readonly RegistryParameter[] = [
  queryParameter('filter', transactionFilterSchema),
  queryParameter('limit', limitSchema),
  queryParameter('page', pageSchema),
];

const listInputSchema = objectSchema({
  filter: transactionFilterSchema,
  limit: limitSchema,
  page: pageSchema,
});

const listByCustomerParameters: readonly RegistryParameter[] = [
  pathParameter('customer_id', positiveIdSchema),
  ...listParameters,
];

const listByCustomerInputSchema = objectSchema(
  {
    customer_id: positiveIdSchema,
    filter: transactionFilterSchema,
    limit: limitSchema,
    page: pageSchema,
  },
  ['customer_id'],
);

const definitions: readonly CustomerTransactionsReadOperationDefinition[] = [
  {
    id: customerTransactionsListId,
    request: {
      parameters: listParameters,
      body: null,
      inputSchema: listInputSchema,
      queryStyle: 'deep-object',
    },
    response: { mediaType: JSON_MEDIA_TYPE, schema: transactionCollectionResponseSchema },
  },
  {
    id: customerTransactionsListByCustomerId,
    request: {
      parameters: listByCustomerParameters,
      body: null,
      inputSchema: listByCustomerInputSchema,
      queryStyle: 'deep-object',
    },
    response: { mediaType: JSON_MEDIA_TYPE, schema: transactionCollectionResponseSchema },
  },
];

function keyed<T extends { readonly id: string }>(
  items: readonly T[],
): Readonly<Record<string, T>> {
  const result: Record<string, T> = {};
  for (const item of items) result[item.id] = item;
  return Object.freeze(result);
}

export const customerTransactionsReadOperationDefinitions = keyed(definitions);
export const customerTransactionsOperationDefinitions =
  customerTransactionsReadOperationDefinitions;
export const customerTransactionOperationDefinitions = customerTransactionsReadOperationDefinitions;
export const transactionReadOperationDefinitions = customerTransactionsReadOperationDefinitions;
export const transactionOperationDefinitions = customerTransactionsReadOperationDefinitions;
export const transactionsReadOperationDefinitions = customerTransactionsReadOperationDefinitions;
export const transactionsOperationDefinitions = customerTransactionsReadOperationDefinitions;

export const customerTransactionsReadArgumentSchemas = Object.freeze(
  Object.fromEntries(
    definitions.map((definition) => [definition.id, definition.request.inputSchema]),
  ),
) as Readonly<Record<string, JsonSchema>>;
export const customerTransactionsArgumentSchemas = customerTransactionsReadArgumentSchemas;
export const customerTransactionArgumentSchemas = customerTransactionsReadArgumentSchemas;
export const transactionReadArgumentSchemas = customerTransactionsReadArgumentSchemas;
export const transactionArgumentSchemas = customerTransactionsReadArgumentSchemas;
export const transactionsReadArgumentSchemas = customerTransactionsReadArgumentSchemas;
export const transactionsArgumentSchemas = customerTransactionsReadArgumentSchemas;

export const customerTransactionsReadResponseValidators = Object.freeze(
  Object.fromEntries(
    definitions.map((definition) => [
      definition.id,
      (value: unknown) => validateJsonValue(value, definition.response.schema),
    ]),
  ),
) as Readonly<Record<string, CustomerTransactionsReadResponseValidator>>;
export const customerTransactionsResponseValidators = customerTransactionsReadResponseValidators;
export const customerTransactionResponseValidators = customerTransactionsReadResponseValidators;
export const transactionReadResponseValidators = customerTransactionsReadResponseValidators;
export const transactionResponseValidators = customerTransactionsReadResponseValidators;
export const transactionsReadResponseValidators = customerTransactionsReadResponseValidators;
export const transactionsResponseValidators = customerTransactionsReadResponseValidators;

export function customerTransactionsReadOperationDefinition(
  operationId: unknown,
): CustomerTransactionsReadOperationDefinition {
  const parsed = OperationIdSchema.safeParse(operationId);
  if (!parsed.success) throw new TypeError('customer transaction operation ID is invalid');
  const definition = customerTransactionsReadOperationDefinitions[parsed.data];
  if (definition === undefined) {
    throw new TypeError(`customer transaction operation is not defined: ${parsed.data}`);
  }
  return definition;
}

export const customerTransactionsOperationDefinition = customerTransactionsReadOperationDefinition;
export const customerTransactionOperationDefinition = customerTransactionsReadOperationDefinition;
export const transactionReadOperationDefinition = customerTransactionsReadOperationDefinition;
export const transactionOperationDefinition = customerTransactionsReadOperationDefinition;
export const transactionsReadOperationDefinition = customerTransactionsReadOperationDefinition;
export const transactionsOperationDefinition = customerTransactionsReadOperationDefinition;

function definitionPath(definition: CustomerTransactionsReadOperationDefinition): string {
  return operationIdentityFromId(definition.id).path;
}

export function composeCustomerTransactionsReadOperation(
  operation: RegistryOperation,
  definition: CustomerTransactionsReadOperationDefinition,
): RegistryOperation {
  if (operation.metadata.id !== definition.id) {
    throw new Error(
      `customer transaction operation definition does not match ${operation.metadata.id}`,
    );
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
    operation.metadata.risk.effect !== 'read' ||
    operation.metadata.risk.level !== 'high' ||
    operation.metadata.risk.blastRadius !== 'customer' ||
    operation.metadata.risk.externalEffect !== 'financial-record-change' ||
    operation.metadata.risk.confirmation !== 'always'
  ) {
    throw new Error(
      `customer transaction operation is not an owned feature-gated high-sensitivity read: ${definition.id}`,
    );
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

export const composeCustomerTransactionOperation = composeCustomerTransactionsReadOperation;
export const composeCustomerTransactionsOperation = composeCustomerTransactionsReadOperation;
export const composeTransactionOperation = composeCustomerTransactionsReadOperation;
export const composeTransactionsReadOperation = composeCustomerTransactionsReadOperation;

export function normalizeCustomerTransactionsReadOverlay(
  input: unknown = customerTransactionsReadOverlayProjection,
): NormalizedOverlay {
  const normalized = normalizeOverlay(input, 't16c-customers-transactions-read');
  const actual = Object.keys(normalized.operations).sort();
  const expected = definitions.map((definition) => definition.id).sort();
  if (actual.length !== expected.length || actual.some((id, index) => id !== expected[index])) {
    throw new Error('customer transaction overlay must contain exactly the operations');
  }
  for (const definition of definitions) {
    const operation = normalized.operations[definition.id];
    if (operation?.rawBody !== false || operation.requestBodySchema !== undefined) {
      throw new Error(`customer transaction overlay projection is invalid: ${definition.id}`);
    }
  }
  return normalized;
}

export const normalizeCustomerTransactionOverlay = normalizeCustomerTransactionsReadOverlay;
export const normalizeCustomerTransactionsOverlay = normalizeCustomerTransactionsReadOverlay;
export const normalizeTransactionReadOverlay = normalizeCustomerTransactionsReadOverlay;
export const normalizeTransactionOverlay = normalizeCustomerTransactionsReadOverlay;
export const normalizeTransactionsReadOverlay = normalizeCustomerTransactionsReadOverlay;

const defaultOverlay = normalizeCustomerTransactionsReadOverlay();

export function composeCustomerTransactionsReadRegistry(
  registry: Registry,
  overlayInput: unknown = customerTransactionsReadOverlayProjection,
): Registry {
  const overlay = normalizeCustomerTransactionsReadOverlay(overlayInput);
  const operations: Record<string, RegistryOperation> = { ...registry.operations };
  for (const definition of definitions) {
    if (overlay.operations[definition.id] === undefined) {
      throw new Error(`customer transaction overlay operation is missing: ${definition.id}`);
    }
    const operation = operations[definition.id];
    if (operation === undefined) {
      throw new Error(`customer transaction operation is missing: ${definition.id}`);
    }
    operations[definition.id] = composeCustomerTransactionsReadOperation(operation, definition);
  }
  return { ...registry, operations };
}

export const composeCustomerTransactionsRegistry = composeCustomerTransactionsReadRegistry;
export const composeTransactionsReadRegistry = composeCustomerTransactionsReadRegistry;
export const composeTransactionReadRegistry = composeCustomerTransactionsReadRegistry;
export const composeTransactionRegistry = composeCustomerTransactionsReadRegistry;
export const composeTransactionsRegistry = composeCustomerTransactionsReadRegistry;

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

function assertSafeCustomerId(value: unknown, name: string): number {
  if (
    typeof value !== 'number' ||
    !Number.isSafeInteger(value) ||
    value < 1 ||
    value > MAX_SAFE_ID
  ) {
    throw new TypeError(`customer transaction ${name} must be a positive safe integer`);
  }
  return value;
}

function compilePath(
  definition: CustomerTransactionsReadOperationDefinition,
  args: Record<string, unknown>,
): string {
  let path = definitionPath(definition);
  for (const parameter of definition.request.parameters) {
    if (parameter.location !== 'path') continue;
    if (!Object.hasOwn(args, parameter.name) || args[parameter.name] === undefined) {
      throw new TypeError(`customer transaction path parameter ${parameter.name} is missing`);
    }
    path = path.replaceAll(
      `{${parameter.name}}`,
      encodeURIComponent(String(assertSafeCustomerId(args[parameter.name], parameter.name))),
    );
  }
  if (path.includes('{') || path.includes('}')) {
    throw new TypeError('customer transaction path is unresolved');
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

export const customerTransactionsReadRetryPolicy = readRetryPolicy;
export const customerTransactionsRetryPolicy = readRetryPolicy;
export const transactionReadRetryPolicy = readRetryPolicy;
export const transactionsReadRetryPolicy = readRetryPolicy;

export function compileCustomerTransactionsReadRequest(
  operationId: unknown,
  argumentsValue: unknown,
  accountId: AccountId,
  signal: AbortSignal,
  composedOperation?: RegistryOperation,
): TransportRequest {
  const definition = customerTransactionsReadOperationDefinition(operationId);
  const inputSchema = composedOperation?.request.inputSchema ?? definition.request.inputSchema;
  if (!validateJsonValue(argumentsValue, inputSchema).success || !isRecord(argumentsValue)) {
    throw new TypeError('customer transaction arguments are invalid');
  }
  const query = new URLSearchParams();
  for (const parameter of definition.request.parameters) {
    if (parameter.location !== 'query') continue;
    const value = argumentsValue[parameter.name];
    if (value === undefined) continue;
    appendDeepQuery(query, parameter.name, value);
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

export const compileCustomerTransactionRequest = compileCustomerTransactionsReadRequest;
export const compileCustomerTransactionsRequest = compileCustomerTransactionsReadRequest;
export const compileTransactionReadRequest = compileCustomerTransactionsReadRequest;
export const compileTransactionRequest = compileCustomerTransactionsReadRequest;
export const compileTransactionsReadRequest = compileCustomerTransactionsReadRequest;

function mediaTypeMatches(actual: string | null, expected: string): boolean {
  if (actual === null) return false;
  const normalized = actual.split(';', 1)[0]?.trim().toLowerCase();
  if (normalized === expected.toLowerCase()) return true;
  return expected === JSON_MEDIA_TYPE && normalized === HAL_JSON_MEDIA_TYPE;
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
  if (response.status === 402 || response.status === 403) {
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
  if (status === 402 || status === 403) {
    return transportResultError(
      ERROR_CODES.FEATURE_UNAVAILABLE,
      false,
      status,
      'upstream-feature-unavailable',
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

export function parseCustomerTransactionsReadResponse(
  operationId: unknown,
  response: BoundedHttpResponse,
): ResultEnvelope {
  const definition = customerTransactionsReadOperationDefinition(operationId);
  const error = responseError(response);
  if (error !== undefined) return errorResult(definition.id, error);
  if (response.body.byteLength === 0) return successResult(definition.id);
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
  const validator = customerTransactionsReadResponseValidators[definition.id];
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

export const parseCustomerTransactionResponse = parseCustomerTransactionsReadResponse;
export const parseCustomerTransactionsResponse = parseCustomerTransactionsReadResponse;
export const parseTransactionReadResponse = parseCustomerTransactionsReadResponse;
export const parseTransactionResponse = parseCustomerTransactionsReadResponse;
export const parseTransactionsReadResponse = parseCustomerTransactionsReadResponse;

export function createCustomerTransactionsReadWorkflowHandlers(
  transport: ExecutorTransport,
  _options?: CustomerTransactionsReadHandlerOptions,
  composedRegistry?: Registry,
): CustomerTransactionsReadWorkflowHandlers {
  const handlers: Record<string, CustomWorkflowHandler> = {};
  for (const definition of definitions) {
    handlers[definition.id] = async ({
      arguments: argumentsValue,
      accountId,
      signal,
      observer,
    }) => {
      const composedOperation = composedRegistry?.operations[definition.id];
      const request = compileCustomerTransactionsReadRequest(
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
        dispatched = true;
        return {
          result: parseCustomerTransactionsReadResponse(definition.id, response),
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

export const createCustomerTransactionWorkflowHandlers =
  createCustomerTransactionsReadWorkflowHandlers;
export const createCustomerTransactionsWorkflowHandlers =
  createCustomerTransactionsReadWorkflowHandlers;
export const createTransactionReadWorkflowHandlers = createCustomerTransactionsReadWorkflowHandlers;
export const createTransactionWorkflowHandlers = createCustomerTransactionsReadWorkflowHandlers;
export const createTransactionsReadWorkflowHandlers =
  createCustomerTransactionsReadWorkflowHandlers;

export type CustomerTransactionsReadComposition = {
  readonly registry: Registry;
  readonly customWorkflowHandlers: CustomerTransactionsReadWorkflowHandlers;
};
export type CustomerTransactionsComposition = CustomerTransactionsReadComposition;
export type CustomerTransactionComposition = CustomerTransactionsReadComposition;
export type TransactionComposition = CustomerTransactionsReadComposition;

export function composeCustomerTransactionsRead(
  registry: Registry,
  transport: ExecutorTransport,
  options?: CustomerTransactionsReadHandlerOptions,
  overlayInput: unknown = customerTransactionsReadOverlayProjection,
): CustomerTransactionsReadComposition {
  const composedRegistry = composeCustomerTransactionsReadRegistry(registry, overlayInput);
  return Object.freeze({
    registry: composedRegistry,
    customWorkflowHandlers: createCustomerTransactionsReadWorkflowHandlers(
      transport,
      options,
      composedRegistry,
    ),
  });
}

export const composeCustomerTransactions = composeCustomerTransactionsRead;
export const composeCustomerTransaction = composeCustomerTransactionsRead;
export const composeTransactionRead = composeCustomerTransactionsRead;
export const composeTransactionsRead = composeCustomerTransactionsRead;
export const composeTransactions = composeCustomerTransactionsRead;
export const composeTransaction = composeCustomerTransactionsRead;
export const composeCustomerTransactionReads = composeCustomerTransactionsRead;

export const customerTransactionsReadOverlay = customerTransactionsReadOverlayProjection;
export const customerTransactionsNormalizedOverlay = defaultOverlay;
export const customerTransactionsOverlay = customerTransactionsReadOverlayProjection;
export const transactionOverlay = customerTransactionsReadOverlayProjection;
