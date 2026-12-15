import {
  OperationIdSchema,
  operationIdentityFromId,
  type OperationId,
} from '../../../contracts/operation.js';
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
  executorError,
  errorCodeFromUnknown,
  transportResultError,
} from '../../../executor/errors.js';
import {
  collectBodyMutatedFieldPaths,
  normalizeMutatedFieldPaths,
} from '../../../executor/mutated-fields.js';
import type {
  CustomWorkflowHandler,
  ExecutorTransport,
  MutationFieldExtractor,
  MutationFieldExtractors,
} from '../../../executor/types.js';
import { normalizeOverlay, type NormalizedOverlay } from '../../../registry/overlay.js';
import type {
  JsonSchema,
  Registry,
  RegistryOperation,
  RegistryParameter,
  RegistryRequestBody,
  RegistryResponseProjection,
  ValidationResult,
} from '../../../registry/types.js';
import { validateJsonValue } from '../../../registry/validator.js';
import type { BoundedHttpResponse, TransportRequest } from '../../../transport/client.js';
import {
  CUSTOMER_TRANSACTIONS_BATCH_MAX,
  customerTransactionsCreateId,
  customerTransactionsDeleteByIdId,
  customerTransactionsWriteOverlayProjection,
} from './overlay.js';

export {
  CUSTOMER_TRANSACTION_CREATE_PATH,
  CUSTOMER_TRANSACTION_DELETE_PATH,
  CUSTOMER_TRANSACTIONS_BATCH_MAX,
  CUSTOMER_TRANSACTIONS_CREATE_PATH,
  CUSTOMER_TRANSACTIONS_DELETE_BY_ID_PATH,
  CUSTOMER_TRANSACTIONS_DELETE_PATH,
  CustomerTransactions_create,
  CustomerTransactions_deleteById,
  customerTransactionCreate,
  customerTransactionCreateBodySchema,
  customerTransactionCreateItemSchema,
  customerTransactionCreateOperationId,
  customerTransactionDeleteById,
  customerTransactionDeleteByIdId,
  customerTransactionDeleteByIdOperationId,
  customerTransactionOperationIds,
  customerTransactionOverlay,
  customerTransactionOverlayProjection,
  customerTransactionsCreate,
  customerTransactionsCreateBodySchema,
  customerTransactionsCreateItemSchema,
  customerTransactionsCreateId,
  customerTransactionsCreateOperationId,
  customerTransactionsDeleteById,
  customerTransactionsDeleteByIdId,
  customerTransactionsDeleteByIdOperationId,
  customerTransactionsOperationIds,
  customerTransactionsWriteOperationIds,
  customerTransactionsWriteOverlayOperations,
  customerTransactionsWriteOverlayProjection,
  transactionCreate,
  transactionCreateItemSchema,
  transactionCreateOperationId,
  transactionDeleteByIdOperationId,
  transactionOperationIds,
  transactionWriteOverlay,
  transactionWriteOverlayProjection,
  transactionsCreateOperationId,
  transactionsDeleteByIdOperationId,
  transactionsOperationIds,
  transactionsWriteOverlay,
  transactionsWriteOverlayProjection,
} from './overlay.js';

const MAX_SAFE_ID = Number.MAX_SAFE_INTEGER;
const MAX_LINK_PROPERTIES = 64;
const JSON_MEDIA_TYPE = 'application/json';
const HAL_JSON_MEDIA_TYPE = 'application/hal+json';
const GENERATED_REQUEST_ID_PREFIX = 'amocli-t16d-';

export type CustomerTransactionsWriteOperationDefinition = {
  readonly id: OperationId;
  readonly request: {
    readonly parameters: readonly RegistryParameter[];
    readonly body: RegistryRequestBody | null;
    readonly inputSchema: JsonSchema;
  };
  readonly response: RegistryResponseProjection;
};

export type CustomerTransactionWriteOperationDefinition =
  CustomerTransactionsWriteOperationDefinition;
export type TransactionWriteOperationDefinition = CustomerTransactionsWriteOperationDefinition;
export type CustomerTransactionsWriteResponseValidator = (value: unknown) => ValidationResult;
export type CustomerTransactionWriteResponseValidator = CustomerTransactionsWriteResponseValidator;
export type TransactionWriteResponseValidator = CustomerTransactionsWriteResponseValidator;
export type CustomerTransactionsWriteWorkflowHandlers = Readonly<
  Record<string, CustomWorkflowHandler>
>;
export type CustomerTransactionWriteWorkflowHandlers = CustomerTransactionsWriteWorkflowHandlers;
export type TransactionWriteWorkflowHandlers = CustomerTransactionsWriteWorkflowHandlers;
export type CustomerTransactionsWriteHandlerOptions = { readonly maxBatchSize?: number };
export type CustomerTransactionWriteHandlerOptions = CustomerTransactionsWriteHandlerOptions;
export type TransactionWriteHandlerOptions = CustomerTransactionsWriteHandlerOptions;

const positiveIdSchema: JsonSchema = {
  type: 'integer',
  format: 'int64',
  minimum: 1,
  maximum: MAX_SAFE_ID,
};

const linksSchema: JsonSchema = {
  type: 'object',
  maxProperties: MAX_LINK_PROPERTIES,
  additionalProperties: true,
};

const transactionCreateResponseItemSchema: JsonSchema = {
  type: 'object',
  properties: {
    id: positiveIdSchema,
    request_id: {
      type: 'string',
      minLength: 1,
      maxLength: 128,
    },
    _links: linksSchema,
  },
  required: ['id'],
  additionalProperties: true,
};

const transactionCreateResponseSchema: JsonSchema = {
  type: 'object',
  properties: {
    _embedded: {
      type: 'object',
      properties: {
        transactions: {
          type: 'array',
          minItems: 1,
          maxItems: CUSTOMER_TRANSACTIONS_BATCH_MAX,
          items: transactionCreateResponseItemSchema,
        },
      },
      required: ['transactions'],
      additionalProperties: true,
    },
    _links: linksSchema,
  },
  required: ['_embedded'],
  additionalProperties: true,
};

const emptyResponseSchema: JsonSchema = {
  type: 'object',
  maxProperties: MAX_LINK_PROPERTIES,
  additionalProperties: true,
};

export const customerTransactionsCreateResponseSchema = transactionCreateResponseSchema;
export const customerTransactionCreateResponseSchema = transactionCreateResponseSchema;
export const transactionCreateResponseSchemaProjection = transactionCreateResponseSchema;
export const transactionsCreateResponseSchema = transactionCreateResponseSchema;
export const customerTransactionsDeleteResponseSchema = emptyResponseSchema;
export const customerTransactionDeleteResponseSchema = emptyResponseSchema;
export const transactionDeleteResponseSchema = emptyResponseSchema;
export const transactionsDeleteResponseSchema = emptyResponseSchema;

function objectSchema(
  properties: Readonly<Record<string, JsonSchema>>,
  required: readonly string[] = [],
): JsonSchema {
  return { type: 'object', properties, required, additionalProperties: false };
}

function jsonBody(schema: JsonSchema): RegistryRequestBody {
  return {
    required: true,
    mediaType: JSON_MEDIA_TYPE,
    schema,
    rawBodyUnwrapped: false,
  };
}

function pathParameter(name: string): RegistryParameter {
  return {
    name,
    location: 'path',
    required: true,
    repeated: false,
    nullable: false,
    schema: positiveIdSchema,
  };
}

const customerIdParameter = pathParameter('customer_id');
const transactionIdParameter = pathParameter('transaction_id');
const accrueBonusParameter: RegistryParameter = {
  name: 'accrue_bonus',
  location: 'query',
  required: false,
  repeated: false,
  nullable: false,
  schema: { type: 'boolean' },
};

function definitionsForOverlay(
  overlay: NormalizedOverlay,
): readonly CustomerTransactionsWriteOperationDefinition[] {
  const createBodySchema = overlay.operations[customerTransactionsCreateId]?.requestBodySchema;
  if (createBodySchema === undefined || typeof createBodySchema === 'boolean') {
    throw new Error('customer transaction create overlay body is missing');
  }
  return [
    {
      id: customerTransactionsCreateId,
      request: {
        parameters: [customerIdParameter, accrueBonusParameter],
        body: jsonBody(createBodySchema),
        inputSchema: objectSchema(
          {
            customer_id: positiveIdSchema,
            accrue_bonus: { type: 'boolean' },
            body: createBodySchema,
          },
          ['body', 'customer_id'],
        ),
      },
      response: { mediaType: JSON_MEDIA_TYPE, schema: transactionCreateResponseSchema },
    },
    {
      id: customerTransactionsDeleteByIdId,
      request: {
        parameters: [customerIdParameter, transactionIdParameter],
        body: null,
        inputSchema: objectSchema(
          {
            customer_id: positiveIdSchema,
            transaction_id: positiveIdSchema,
          },
          ['customer_id', 'transaction_id'],
        ),
      },
      response: { mediaType: JSON_MEDIA_TYPE, schema: emptyResponseSchema },
    },
  ];
}

const defaultOverlay = normalizeOverlay(
  customerTransactionsWriteOverlayProjection,
  't16d-customers-transactions-write',
);
const definitions = definitionsForOverlay(defaultOverlay);

function keyed<T extends { readonly id: string }>(
  items: readonly T[],
): Readonly<Record<string, T>> {
  const result: Record<string, T> = {};
  for (const item of items) result[item.id] = item;
  return Object.freeze(result);
}

export const customerTransactionsWriteOperationDefinitions = keyed(definitions);
export const customerTransactionsOperationDefinitions =
  customerTransactionsWriteOperationDefinitions;
export const customerTransactionOperationDefinitions =
  customerTransactionsWriteOperationDefinitions;
export const customerTransactionWriteOperationDefinitions =
  customerTransactionsWriteOperationDefinitions;
export const transactionOperationDefinitions = customerTransactionsWriteOperationDefinitions;
export const transactionWriteOperationDefinitions = customerTransactionsWriteOperationDefinitions;
export const transactionsOperationDefinitions = customerTransactionsWriteOperationDefinitions;
export const transactionsWriteOperationDefinitions = customerTransactionsWriteOperationDefinitions;
export const customerTransactionsMutationOperationDefinitions =
  customerTransactionsWriteOperationDefinitions;

export const customerTransactionsWriteArgumentSchemas = Object.freeze(
  Object.fromEntries(
    definitions.map((definition) => [definition.id, definition.request.inputSchema]),
  ),
) as Readonly<Record<string, JsonSchema>>;
export const customerTransactionsArgumentSchemas = customerTransactionsWriteArgumentSchemas;
export const customerTransactionArgumentSchemas = customerTransactionsWriteArgumentSchemas;
export const transactionArgumentSchemas = customerTransactionsWriteArgumentSchemas;
export const transactionsArgumentSchemas = customerTransactionsWriteArgumentSchemas;
export const customerTransactionWriteArgumentSchemas = customerTransactionsWriteArgumentSchemas;
export const transactionWriteArgumentSchemas = customerTransactionsWriteArgumentSchemas;
export const transactionsWriteArgumentSchemas = customerTransactionsWriteArgumentSchemas;

export const customerTransactionsWriteResponseValidators = Object.freeze(
  Object.fromEntries(
    definitions.map((definition) => [
      definition.id,
      (value: unknown) => validateJsonValue(value, definition.response.schema),
    ]),
  ),
) as Readonly<Record<string, CustomerTransactionsWriteResponseValidator>>;
export const customerTransactionsResponseValidators = customerTransactionsWriteResponseValidators;
export const customerTransactionResponseValidators = customerTransactionsWriteResponseValidators;
export const transactionResponseValidators = customerTransactionsWriteResponseValidators;
export const transactionsResponseValidators = customerTransactionsWriteResponseValidators;
export const customerTransactionWriteResponseValidators =
  customerTransactionsWriteResponseValidators;
export const transactionWriteResponseValidators = customerTransactionsWriteResponseValidators;
export const transactionsWriteResponseValidators = customerTransactionsWriteResponseValidators;

export const CUSTOMER_TRANSACTION_DELETE_ACTION_FIELD_PATH = '/action';
export const CUSTOMER_TRANSACTIONS_DELETE_ACTION_FIELD_PATH =
  CUSTOMER_TRANSACTION_DELETE_ACTION_FIELD_PATH;

function extractCustomerTransactionsMutationFieldPaths(
  argumentsValue: unknown,
  operation: RegistryOperation,
): readonly string[] {
  if (operation.metadata.id === customerTransactionsDeleteByIdId) {
    return normalizeMutatedFieldPaths([CUSTOMER_TRANSACTION_DELETE_ACTION_FIELD_PATH]);
  }
  return collectBodyMutatedFieldPaths(argumentsValue);
}

export const customerTransactionsWriteMutationFieldExtractors: Readonly<
  Record<string, MutationFieldExtractor>
> = Object.freeze({
  [customerTransactionsCreateId]: extractCustomerTransactionsMutationFieldPaths,
  [customerTransactionsDeleteByIdId]: extractCustomerTransactionsMutationFieldPaths,
});
export const customerTransactionMutationFieldExtractors =
  customerTransactionsWriteMutationFieldExtractors;
export const transactionWriteMutationFieldExtractors =
  customerTransactionsWriteMutationFieldExtractors;
export const transactionsWriteMutationFieldExtractors =
  customerTransactionsWriteMutationFieldExtractors;
export const mutationFieldExtractors: MutationFieldExtractors =
  customerTransactionsWriteMutationFieldExtractors;

export function customerTransactionsWriteOperationDefinition(
  operationId: unknown,
): CustomerTransactionsWriteOperationDefinition {
  const parsed = OperationIdSchema.safeParse(operationId);
  if (!parsed.success) throw new TypeError('customer transaction write operation ID is invalid');
  const definition = customerTransactionsWriteOperationDefinitions[parsed.data];
  if (definition === undefined) {
    throw new TypeError(`customer transaction write operation is not defined: ${parsed.data}`);
  }
  return definition;
}

export const customerTransactionWriteOperationDefinition =
  customerTransactionsWriteOperationDefinition;
export const transactionWriteOperationDefinition = customerTransactionsWriteOperationDefinition;
export const transactionsWriteOperationDefinition = customerTransactionsWriteOperationDefinition;

function definitionPath(definition: CustomerTransactionsWriteOperationDefinition): string {
  return operationIdentityFromId(definition.id).path;
}

export function normalizeCustomerTransactionsWriteOverlay(
  input: unknown = customerTransactionsWriteOverlayProjection,
): NormalizedOverlay {
  const normalized = normalizeOverlay(input, 't16d-customers-transactions-write');
  const actual = Object.keys(normalized.operations).sort();
  const expected = definitions.map((definition) => definition.id).sort();
  if (actual.length !== expected.length || actual.some((id, index) => id !== expected[index])) {
    throw new Error('customer transaction write overlay must contain exactly the operations');
  }
  const createOverlay = normalized.operations[customerTransactionsCreateId];
  if (createOverlay?.rawBody !== false || createOverlay.requestBodySchema === undefined) {
    throw new Error('customer transaction create overlay is invalid');
  }
  const deleteOverlay = normalized.operations[customerTransactionsDeleteByIdId];
  if (deleteOverlay?.rawBody !== false || deleteOverlay.requestBodySchema !== undefined) {
    throw new Error('customer transaction delete overlay is invalid');
  }
  return normalized;
}

export const normalizeCustomerTransactionWriteOverlay = normalizeCustomerTransactionsWriteOverlay;
export const normalizeTransactionWriteOverlay = normalizeCustomerTransactionsWriteOverlay;
export const normalizeTransactionsWriteOverlay = normalizeCustomerTransactionsWriteOverlay;

export function composeCustomerTransactionsWriteOperation(
  operation: RegistryOperation,
  definition: CustomerTransactionsWriteOperationDefinition,
): RegistryOperation {
  if (operation.metadata.id !== definition.id) {
    throw new Error(
      `customer transaction write operation definition does not match ${operation.metadata.id}`,
    );
  }
  const identity = operationIdentityFromId(definition.id);
  if (
    identity.product !== 'amocrm' ||
    identity.service !== 'crm' ||
    identity.method !== operation.metadata.method ||
    operation.metadata.path !== definitionPath(definition) ||
    operation.metadata.family !== 'customers' ||
    operation.metadata.availability !== 'feature-gated' ||
    operation.metadata.risk.level !== 'high' ||
    operation.metadata.risk.blastRadius !== 'customer' ||
    operation.metadata.risk.externalEffect !== 'financial-record-change' ||
    operation.metadata.risk.confirmation !== 'always' ||
    operation.metadata.risk.effect !==
      (identity.method === 'POST' ? 'create-or-action' : 'delete-or-unlink')
  ) {
    throw new Error(
      `customer transaction write operation is not an owned feature-gated financial mutation: ${definition.id}`,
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
      body: definition.request.body,
      inputSchema: definition.request.inputSchema,
    },
    response: definition.response,
  };
}

export const composeCustomerTransactionWriteOperation = composeCustomerTransactionsWriteOperation;
export const composeTransactionWriteOperation = composeCustomerTransactionsWriteOperation;
export const composeTransactionsWriteOperation = composeCustomerTransactionsWriteOperation;

export function composeCustomerTransactionsWriteRegistry(
  registry: Registry,
  overlayInput: unknown = customerTransactionsWriteOverlayProjection,
): Registry {
  const overlay = normalizeCustomerTransactionsWriteOverlay(overlayInput);
  const definitionsWithOverlay = definitionsForOverlay(overlay);
  const operations: Record<string, RegistryOperation> = { ...registry.operations };
  for (const definition of definitionsWithOverlay) {
    const operation = operations[definition.id];
    if (operation === undefined) {
      throw new Error(`customer transaction write operation is missing: ${definition.id}`);
    }
    operations[definition.id] = composeCustomerTransactionsWriteOperation(operation, definition);
  }
  return { ...registry, operations };
}

export const composeCustomerTransactionWriteRegistry = composeCustomerTransactionsWriteRegistry;
export const composeTransactionWriteRegistry = composeCustomerTransactionsWriteRegistry;
export const composeTransactionsWriteRegistry = composeCustomerTransactionsWriteRegistry;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function assertArguments(
  argumentsValue: unknown,
  inputSchema: JsonSchema,
): Record<string, unknown> {
  if (!validateJsonValue(argumentsValue, inputSchema).success || !isRecord(argumentsValue)) {
    throw new TypeError('customer transaction write arguments are invalid');
  }
  return argumentsValue;
}

function assertSafeId(value: unknown, name: string): number {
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
  definition: CustomerTransactionsWriteOperationDefinition,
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
      encodeURIComponent(String(assertSafeId(args[parameter.name], parameter.name))),
    );
  }
  if (path.includes('{') || path.includes('}')) {
    throw new TypeError('customer transaction path is unresolved');
  }
  return path;
}

function serializeBody(value: unknown): string {
  let serialized: string | undefined;
  try {
    serialized = JSON.stringify(value);
  } catch {
    throw new TypeError('customer transaction request body cannot be serialized');
  }
  if (serialized === undefined) {
    throw new TypeError('customer transaction request body cannot be serialized');
  }
  return serialized;
}

export type CustomerTransactionRequestIdCorrelation = {
  readonly requestId: string;
  readonly provided: boolean;
};

export type CustomerTransactionResponseCorrelation = {
  readonly responseShape: 'collection';
  readonly count: number;
  readonly requestIds: readonly CustomerTransactionRequestIdCorrelation[];
};

function assertUnique(values: readonly (string | number)[], label: string): void {
  if (new Set(values).size !== values.length) throw new TypeError(`${label} must be unique`);
}

function correlateCreateArguments(
  argumentsValue: unknown,
  inputSchema: JsonSchema,
): {
  readonly arguments: Record<string, unknown>;
  readonly requestIds: readonly CustomerTransactionRequestIdCorrelation[];
} {
  const args = assertArguments(argumentsValue, inputSchema);
  if (!Array.isArray(args['body']))
    throw new TypeError('customer transaction create body is invalid');
  const seen = new Set<string>();
  const requestIds: CustomerTransactionRequestIdCorrelation[] = [];
  const correlatedBody = args['body'].map((item, index) => {
    if (!isRecord(item)) throw new TypeError('customer transaction create item is invalid');
    const provided = item['request_id'] !== undefined;
    const requestId = provided ? item['request_id'] : `${GENERATED_REQUEST_ID_PREFIX}${index + 1}`;
    if (
      typeof requestId !== 'string' ||
      requestId.length === 0 ||
      requestId.length > 128 ||
      seen.has(requestId)
    ) {
      throw new TypeError('customer transaction request_id values must be unique and valid');
    }
    seen.add(requestId);
    requestIds.push({ requestId, provided });
    return provided ? item : { ...item, request_id: requestId };
  });
  return { arguments: { ...args, body: correlatedBody }, requestIds };
}

export function compileCustomerTransactionsWriteRequest(
  operationId: unknown,
  argumentsValue: unknown,
  accountId: AccountId,
  signal: AbortSignal,
  composedOperation?: RegistryOperation,
): TransportRequest {
  const definition = customerTransactionsWriteOperationDefinition(operationId);
  const inputSchema = composedOperation?.request.inputSchema ?? definition.request.inputSchema;
  const requestBody = composedOperation?.request.body ?? definition.request.body;
  const identity = operationIdentityFromId(definition.id);
  if (identity.method !== 'POST' && identity.method !== 'DELETE') {
    throw new TypeError('customer transaction write operation method is not callable');
  }
  const validated = assertArguments(argumentsValue, inputSchema);
  const args =
    identity.method === 'POST'
      ? correlateCreateArguments(validated, inputSchema).arguments
      : validated;
  const query = new URLSearchParams();
  if (identity.method === 'POST' && args['accrue_bonus'] !== undefined) {
    const accrueBonus = args['accrue_bonus'];
    if (typeof accrueBonus !== 'boolean') throw new TypeError('accrue_bonus must be boolean');
    query.set('accrue_bonus', accrueBonus ? 'true' : 'false');
  }
  const body = identity.method === 'POST' ? serializeBody(args['body']) : undefined;
  return {
    accountId,
    method: identity.method,
    path: compilePath(definition, args),
    effect:
      composedOperation?.metadata.risk.effect ??
      (identity.method === 'POST' ? 'create-or-action' : 'delete-or-unlink'),
    operationId: definition.id,
    headers: {
      accept: composedOperation?.response?.mediaType ?? definition.response.mediaType,
      ...(body === undefined ? {} : { 'content-type': requestBody?.mediaType ?? JSON_MEDIA_TYPE }),
    },
    ...(body === undefined ? {} : { body }),
    ...(query.size === 0 ? {} : { query }),
    signal,
  };
}

export const compileCustomerTransactionWriteRequest = compileCustomerTransactionsWriteRequest;
export const compileTransactionWriteRequest = compileCustomerTransactionsWriteRequest;
export const compileTransactionsWriteRequest = compileCustomerTransactionsWriteRequest;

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
    return executorError(
      ERROR_CODES.TIMEOUT,
      'after-reconciliation',
      response.status,
      'upstream-timeout',
    );
  }
  if (response.status === 429) {
    return executorError(ERROR_CODES.THROTTLED, 'never', response.status, 'upstream-throttled');
  }
  return executorError(ERROR_CODES.UPSTREAM_FAILURE, 'never', response.status, 'upstream-status');
}

function invalidMutationResponse(
  operationId: OperationId,
  response: BoundedHttpResponse,
  reason: string,
): ResultEnvelope {
  return errorResult(
    operationId,
    executorError(ERROR_CODES.UNKNOWN_OUTCOME, 'after-reconciliation', response.status, reason),
  );
}

function transactionResponseItems(value: unknown): readonly Record<string, unknown>[] {
  if (!isRecord(value)) return [];
  const embedded = value['_embedded'];
  if (!isRecord(embedded) || !Array.isArray(embedded['transactions'])) return [];
  return embedded['transactions'].filter(isRecord);
}

function assertResponseCorrelation(
  value: unknown,
  correlation: CustomerTransactionResponseCorrelation | undefined,
): void {
  if (correlation === undefined) return;
  if (correlation.responseShape !== 'collection') {
    throw new TypeError('customer transaction response shape is invalid');
  }
  const items = transactionResponseItems(value);
  if (items.length !== correlation.count) {
    throw new TypeError('customer transaction response count does not match submitted batch');
  }
  const responseIds = items.map((item) => assertSafeId(item['id'], 'response id'));
  assertUnique(responseIds, 'customer transaction response IDs');
  const responseRequestIds = items.map((item) => item['request_id']);
  if (responseRequestIds.some((value) => typeof value !== 'string' || value.length === 0)) {
    throw new TypeError('customer transaction response request ID is missing');
  }
  const actualRequestIds = responseRequestIds as string[];
  assertUnique(actualRequestIds, 'customer transaction response request IDs');
  correlation.requestIds.forEach((expected, index) => {
    const actual = actualRequestIds[index];
    if (actual === undefined)
      throw new TypeError('customer transaction response correlation is incomplete');
    if (expected.provided && actual !== expected.requestId) {
      throw new TypeError('customer transaction response request IDs do not match submitted order');
    }
    if (!expected.provided && actual !== expected.requestId && actual !== String(index)) {
      throw new TypeError(
        'customer transaction response ordinal correlation does not match submitted order',
      );
    }
  });
}

export function parseCustomerTransactionsWriteResponse(
  operationId: unknown,
  response: BoundedHttpResponse,
  correlation?: CustomerTransactionResponseCorrelation,
): ResultEnvelope {
  const definition = customerTransactionsWriteOperationDefinition(operationId);
  const identity = operationIdentityFromId(definition.id);
  const error = responseError(response);
  if (error !== undefined) return errorResult(definition.id, error);
  if (identity.method === 'DELETE') {
    if (response.status === 204 && response.body.byteLength === 0) {
      return successResult(definition.id);
    }
    return invalidMutationResponse(definition.id, response, 'delete-response-invalid');
  }
  if (response.body.byteLength === 0) {
    return invalidMutationResponse(definition.id, response, 'response-schema-invalid');
  }
  if (!mediaTypeMatches(response.headers.get('content-type'), definition.response.mediaType)) {
    return invalidMutationResponse(definition.id, response, 'response-media-type-invalid');
  }
  let value: unknown;
  try {
    value = response.json();
  } catch {
    return invalidMutationResponse(definition.id, response, 'response-json-invalid');
  }
  const validator = customerTransactionsWriteResponseValidators[definition.id];
  if (validator === undefined || !validator(value).success) {
    return invalidMutationResponse(definition.id, response, 'response-schema-invalid');
  }
  try {
    assertResponseCorrelation(value, correlation);
  } catch {
    return invalidMutationResponse(definition.id, response, 'response-correlation-invalid');
  }
  const parsed = JsonValueSchema.safeParse(value);
  if (!parsed.success) {
    return invalidMutationResponse(definition.id, response, 'response-value-invalid');
  }
  return successResult(definition.id, parsed.data);
}

export const parseCustomerTransactionWriteResponse = parseCustomerTransactionsWriteResponse;
export const parseTransactionWriteResponse = parseCustomerTransactionsWriteResponse;
export const parseTransactionsWriteResponse = parseCustomerTransactionsWriteResponse;
export const parseCustomerTransactionsResponse = parseCustomerTransactionsWriteResponse;
export const parseCustomerTransactionResponse = parseCustomerTransactionsWriteResponse;

function transportFailure(error: unknown): NormalizedError {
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
  if (code === ERROR_CODES.FEATURE_UNAVAILABLE) {
    return transportResultError(code, false, status, 'upstream-feature-unavailable');
  }
  return transportResultError(
    ERROR_CODES.UNKNOWN_OUTCOME,
    true,
    status,
    'mutation-dispatch-failure',
  );
}

function validatedMaxBatchSize(
  options: CustomerTransactionsWriteHandlerOptions | undefined,
): number {
  const maximum = options?.maxBatchSize ?? CUSTOMER_TRANSACTIONS_BATCH_MAX;
  if (!Number.isSafeInteger(maximum) || maximum < 1 || maximum > CUSTOMER_TRANSACTIONS_BATCH_MAX) {
    throw new TypeError(
      `customer transaction batch max must be between 1 and ${CUSTOMER_TRANSACTIONS_BATCH_MAX}`,
    );
  }
  return maximum;
}

export function createCustomerTransactionsWriteWorkflowHandlers(
  transport: ExecutorTransport,
  options?: CustomerTransactionsWriteHandlerOptions,
  composedRegistry?: Registry,
): CustomerTransactionsWriteWorkflowHandlers {
  const maximum = validatedMaxBatchSize(options);
  const handlers: Record<string, CustomWorkflowHandler> = {};
  for (const definition of definitions) {
    handlers[definition.id] = async ({
      arguments: argumentsValue,
      accountId,
      signal,
      observer,
    }) => {
      const composedOperation = composedRegistry?.operations[definition.id];
      const inputSchema = composedOperation?.request.inputSchema ?? definition.request.inputSchema;
      let effectiveArguments = argumentsValue;
      let correlation: CustomerTransactionResponseCorrelation | undefined;
      if (definition.id === customerTransactionsCreateId) {
        const correlated = correlateCreateArguments(argumentsValue, inputSchema);
        if (
          !Array.isArray(correlated.arguments['body']) ||
          correlated.arguments['body'].length > maximum
        ) {
          throw new TypeError(`customer transaction batch contains more than ${maximum} items`);
        }
        effectiveArguments = correlated.arguments;
        correlation = {
          responseShape: 'collection',
          count: correlated.requestIds.length,
          requestIds: correlated.requestIds,
        };
      } else {
        assertArguments(argumentsValue, inputSchema);
      }
      const request = compileCustomerTransactionsWriteRequest(
        definition.id,
        effectiveArguments,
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
          result: parseCustomerTransactionsWriteResponse(definition.id, response, correlation),
          dispatched: true,
        };
      } catch (error) {
        if (!dispatched) throw error;
        return {
          result: errorResult(definition.id, transportFailure(error)),
          dispatched: true,
        };
      }
    };
  }
  return Object.freeze(handlers);
}

export const createCustomerTransactionWriteWorkflowHandlers =
  createCustomerTransactionsWriteWorkflowHandlers;
export const createTransactionWriteWorkflowHandlers =
  createCustomerTransactionsWriteWorkflowHandlers;
export const createTransactionsWriteWorkflowHandlers =
  createCustomerTransactionsWriteWorkflowHandlers;

export type CustomerTransactionsWriteComposition = {
  readonly registry: Registry;
  readonly customWorkflowHandlers: CustomerTransactionsWriteWorkflowHandlers;
  readonly mutationFieldExtractors: MutationFieldExtractors;
};
export type CustomerTransactionWriteComposition = CustomerTransactionsWriteComposition;
export type TransactionWriteComposition = CustomerTransactionsWriteComposition;

export function composeCustomerTransactionsWrite(
  registry: Registry,
  transport: ExecutorTransport,
  options?: CustomerTransactionsWriteHandlerOptions,
  overlayInput: unknown = customerTransactionsWriteOverlayProjection,
): CustomerTransactionsWriteComposition {
  const composedRegistry = composeCustomerTransactionsWriteRegistry(registry, overlayInput);
  return Object.freeze({
    registry: composedRegistry,
    customWorkflowHandlers: createCustomerTransactionsWriteWorkflowHandlers(
      transport,
      options,
      composedRegistry,
    ),
    mutationFieldExtractors: customerTransactionsWriteMutationFieldExtractors,
  });
}

export const composeCustomerTransactionWrite = composeCustomerTransactionsWrite;
export const composeTransactionWrite = composeCustomerTransactionsWrite;
export const composeTransactionsWrite = composeCustomerTransactionsWrite;
export const composeCustomerTransactionsMutation = composeCustomerTransactionsWrite;
export const composeCustomerTransactionMutation = composeCustomerTransactionsWrite;

export const customerTransactionsWriteOverlay = customerTransactionsWriteOverlayProjection;
export const customerTransactionsNormalizedOverlay = normalizeCustomerTransactionsWriteOverlay();
export const customerTransactionsOverlay = customerTransactionsWriteOverlayProjection;
export const transactionOverlay = customerTransactionsWriteOverlayProjection;
