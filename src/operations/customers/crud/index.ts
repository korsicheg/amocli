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
import { executorError } from '../../../executor/errors.js';
import { collectBodyMutatedFieldPaths } from '../../../executor/mutated-fields.js';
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
  CUSTOMERS_CRUD_BATCH_MAX,
  customersCreateBodySchema,
  customersUpdateBodySchema,
  customersUpdateByIdBodySchema,
  customersOverlayProjection,
  customersCreateId,
  customersUpdateId,
  customersUpdateByIdId,
} from './overlay.js';
import type { customerCrudOperationIds } from './overlay.js';

export {
  CUSTOMERS_CRUD_BATCH_MAX,
  customerCrudOperationIds,
  customersCrudOperationIds,
  customerOperationIds,
  customersOperationIds,
  customerCreateId,
  customerUpdateId,
  customerUpdateByIdId,
  customersCreateId,
  customersUpdateId,
  customersUpdateByIdId,
  Customers_create,
  Customers_update,
  Customers_updateById,
} from './overlay.js';

export const DEFAULT_CUSTOMERS_CRUD_BATCH_MAX = CUSTOMERS_CRUD_BATCH_MAX;
export const PROJECT_CUSTOMERS_CRUD_BATCH_MAX = CUSTOMERS_CRUD_BATCH_MAX;

const MAX_SAFE_ID = Number.MAX_SAFE_INTEGER;
const MAX_LINK_PROPERTIES = 64;
const JSON_MEDIA_TYPE = 'application/json';
const GENERATED_REQUEST_ID_PREFIX = 'amocli-t16b-';

export type CustomerCrudOperationDefinition = {
  readonly id: OperationId;
  readonly request: {
    readonly parameters: readonly RegistryParameter[];
    readonly body: RegistryRequestBody;
    readonly inputSchema: JsonSchema;
  };
  readonly response: RegistryResponseProjection;
};

export type CustomerOperationDefinition = CustomerCrudOperationDefinition;
export type CustomerCrudResponseValidator = (value: unknown) => ValidationResult;
export type CustomerResponseValidator = CustomerCrudResponseValidator;
export type CustomerCrudWorkflowHandlers = Readonly<Record<string, CustomWorkflowHandler>>;
export type CustomerWorkflowHandlers = CustomerCrudWorkflowHandlers;
export type CustomerCrudHandlerOptions = { readonly maxBatchSize?: number };
export type CustomerHandlerOptions = CustomerCrudHandlerOptions;

const positiveIdSchema: JsonSchema = {
  type: 'integer',
  format: 'int64',
  minimum: 1,
  maximum: MAX_SAFE_ID,
};

function objectSchema(
  properties: Readonly<Record<string, JsonSchema>>,
  required: readonly string[] = [],
  additionalProperties = false,
): JsonSchema {
  return { type: 'object', properties, required, additionalProperties };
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

function jsonBody(schema: JsonSchema): RegistryRequestBody {
  return {
    required: true,
    mediaType: JSON_MEDIA_TYPE,
    schema,
    rawBodyUnwrapped: false,
  };
}

const linksSchema: JsonSchema = {
  type: 'object',
  maxProperties: MAX_LINK_PROPERTIES,
  additionalProperties: true,
};

const createResponseItemSchema: JsonSchema = objectSchema(
  {
    _links: linksSchema,
    id: positiveIdSchema,
    request_id: { type: 'string', minLength: 1, maxLength: 128 },
  },
  ['id'],
  true,
);

const updateResponseItemSchema: JsonSchema = objectSchema(
  {
    _links: linksSchema,
    id: positiveIdSchema,
    updated_at: { type: 'integer', format: 'int64', minimum: 0, maximum: MAX_SAFE_ID },
  },
  ['id', 'updated_at'],
  true,
);

function collectionResponse(item: JsonSchema): RegistryResponseProjection {
  return {
    mediaType: JSON_MEDIA_TYPE,
    schema: objectSchema(
      {
        _embedded: objectSchema(
          {
            customers: {
              type: 'array',
              minItems: 1,
              maxItems: CUSTOMERS_CRUD_BATCH_MAX,
              items: item,
            },
          },
          ['customers'],
          true,
        ),
        _links: linksSchema,
      },
      ['_embedded'],
      true,
    ),
  };
}

const definitions: readonly CustomerCrudOperationDefinition[] = [
  {
    id: customersCreateId,
    request: {
      parameters: [],
      body: jsonBody(customersCreateBodySchema),
      inputSchema: objectSchema({ body: customersCreateBodySchema }, ['body']),
    },
    response: collectionResponse(createResponseItemSchema),
  },
  {
    id: customersUpdateId,
    request: {
      parameters: [],
      body: jsonBody(customersUpdateBodySchema),
      inputSchema: objectSchema({ body: customersUpdateBodySchema }, ['body']),
    },
    response: collectionResponse(updateResponseItemSchema),
  },
  {
    id: customersUpdateByIdId,
    request: {
      parameters: [pathParameter('id')],
      body: jsonBody(customersUpdateByIdBodySchema),
      inputSchema: objectSchema({ body: customersUpdateByIdBodySchema, id: positiveIdSchema }, [
        'body',
        'id',
      ]),
    },
    response: collectionResponse(updateResponseItemSchema),
  },
];

function keyed<T extends { readonly id: string }>(
  items: readonly T[],
): Readonly<Record<string, T>> {
  const result: Record<string, T> = {};
  for (const item of items) result[item.id] = item;
  return Object.freeze(result);
}

export const customerCrudOperationDefinitions = keyed(definitions);
export const customersCrudOperationDefinitions = customerCrudOperationDefinitions;
export const customerOperationDefinitions = customerCrudOperationDefinitions;
export const customersOperationDefinitions = customerCrudOperationDefinitions;
export const customerMutationOperationDefinitions = customerCrudOperationDefinitions;

export const customerCrudArgumentSchemas = Object.freeze(
  Object.fromEntries(
    definitions.map((definition) => [definition.id, definition.request.inputSchema]),
  ),
) as Readonly<Record<string, JsonSchema>>;
export const customersCrudArgumentSchemas = customerCrudArgumentSchemas;
export const customerArgumentSchemas = customerCrudArgumentSchemas;
export const customersArgumentSchemas = customerCrudArgumentSchemas;

export const customerCrudResponseValidators = Object.freeze(
  Object.fromEntries(
    definitions.map((definition) => [
      definition.id,
      (value: unknown) => validateJsonValue(value, definition.response.schema),
    ]),
  ),
) as Readonly<Record<string, CustomerCrudResponseValidator>>;
export const customersCrudResponseValidators = customerCrudResponseValidators;
export const customerResponseValidators = customerCrudResponseValidators;
export const customersResponseValidators = customerCrudResponseValidators;

export const customerCrudMutationFieldExtractors: Readonly<Record<string, MutationFieldExtractor>> =
  Object.freeze({
    [customersCreateId]: collectBodyMutatedFieldPaths,
    [customersUpdateId]: collectBodyMutatedFieldPaths,
    [customersUpdateByIdId]: collectBodyMutatedFieldPaths,
  });
export const customersCrudMutationFieldExtractors = customerCrudMutationFieldExtractors;
export const customerMutationFieldExtractors = customerCrudMutationFieldExtractors;
export const customersMutationFieldExtractors = customerCrudMutationFieldExtractors;
export const mutationFieldExtractors: MutationFieldExtractors = customerCrudMutationFieldExtractors;

export type CustomerCrudOperationIds = typeof customerCrudOperationIds;

export function customerCrudOperationDefinition(
  operationId: unknown,
): CustomerCrudOperationDefinition {
  const parsed = OperationIdSchema.safeParse(operationId);
  if (!parsed.success) throw new TypeError('customer CRUD operation ID is invalid');
  const definition = customerCrudOperationDefinitions[parsed.data];
  if (definition === undefined) {
    throw new TypeError(`customer CRUD operation is not defined: ${parsed.data}`);
  }
  return definition;
}

export const customersCrudOperationDefinition = customerCrudOperationDefinition;
export const customerOperationDefinition = customerCrudOperationDefinition;
export const customersOperationDefinition = customerCrudOperationDefinition;

function definitionPath(definition: CustomerCrudOperationDefinition): string {
  return operationIdentityFromId(definition.id).path;
}

function overlayBodySchema(overlay: NormalizedOverlay, operationId: OperationId): JsonSchema {
  const schema = overlay.operations[operationId]?.requestBodySchema;
  if (schema === undefined)
    throw new Error(`customer CRUD overlay body is missing: ${operationId}`);
  return schema;
}

export function normalizeCustomerCrudOverlay(
  input: unknown = customersOverlayProjection,
): NormalizedOverlay {
  const normalized = normalizeOverlay(input, 't16b-customers-crud');
  const actual = Object.keys(normalized.operations).sort();
  const expected = definitions.map((definition) => definition.id).sort();
  if (actual.length !== expected.length || actual.some((id, index) => id !== expected[index])) {
    throw new Error('customer CRUD overlay must contain exactly the operations');
  }
  for (const definition of definitions) {
    const operation = normalized.operations[definition.id];
    if (operation?.rawBody !== false || operation.requestBodySchema === undefined) {
      throw new Error(`customer CRUD overlay is invalid: ${definition.id}`);
    }
  }
  return normalized;
}

export const normalizeCustomersCrudOverlay = normalizeCustomerCrudOverlay;
export const normalizeCustomerOverlay = normalizeCustomerCrudOverlay;

function definitionWithOverlay(
  definition: CustomerCrudOperationDefinition,
  overlay: NormalizedOverlay,
): CustomerCrudOperationDefinition {
  const schema = overlayBodySchema(overlay, definition.id);
  return {
    ...definition,
    request: {
      ...definition.request,
      body: { ...definition.request.body, schema },
      inputSchema: objectSchema(
        {
          body: schema,
          ...Object.fromEntries(
            definition.request.parameters
              .filter((parameter) => parameter.location === 'path')
              .map((parameter) => [parameter.name, parameter.schema]),
          ),
        },
        [
          'body',
          ...definition.request.parameters
            .filter((parameter) => parameter.location === 'path' && parameter.required)
            .map((parameter) => parameter.name),
        ],
      ),
    },
  };
}

export function composeCustomerCrudOperation(
  operation: RegistryOperation,
  definition: CustomerCrudOperationDefinition,
): RegistryOperation {
  if (operation.metadata.id !== definition.id) {
    throw new Error(`customer CRUD operation definition does not match ${operation.metadata.id}`);
  }
  const identity = operationIdentityFromId(definition.id);
  if (
    identity.product !== 'amocrm' ||
    identity.service !== 'crm' ||
    operation.metadata.family !== 'customers' ||
    operation.metadata.method !== identity.method ||
    operation.metadata.path !== definitionPath(definition) ||
    operation.metadata.availability !== 'feature-gated' ||
    operation.metadata.risk.effect === 'read' ||
    operation.metadata.risk.effect === 'unknown'
  ) {
    throw new Error(
      `customer CRUD operation is not an owned feature-gated mutation: ${definition.id}`,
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

export const composeCustomersCrudOperation = composeCustomerCrudOperation;

export function composeCustomerCrudRegistry(
  registry: Registry,
  overlayInput: unknown = customersOverlayProjection,
): Registry {
  const overlay = normalizeCustomerCrudOverlay(overlayInput);
  const operations: Record<string, RegistryOperation> = { ...registry.operations };
  for (const definition of definitions.map((item) => definitionWithOverlay(item, overlay))) {
    const operation = operations[definition.id];
    if (operation === undefined) {
      throw new Error(`customer CRUD operation is missing: ${definition.id}`);
    }
    operations[definition.id] = composeCustomerCrudOperation(operation, definition);
  }
  return { ...registry, operations };
}

export const composeCustomersCrudRegistry = composeCustomerCrudRegistry;
export const composeCustomerRegistry = composeCustomerCrudRegistry;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function assertArguments(
  argumentsValue: unknown,
  inputSchema: JsonSchema,
): Record<string, unknown> {
  if (!validateJsonValue(argumentsValue, inputSchema).success || !isRecord(argumentsValue)) {
    throw new TypeError('customer CRUD arguments are invalid');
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
    throw new TypeError(`customer ${name} must be a positive safe integer`);
  }
  return value;
}

function compilePath(
  definition: CustomerCrudOperationDefinition,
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

function serializeBody(value: unknown): string {
  let serialized: string | undefined;
  try {
    serialized = JSON.stringify(value);
  } catch {
    throw new TypeError('customer request body cannot be serialized');
  }
  if (serialized === undefined) throw new TypeError('customer request body cannot be serialized');
  return serialized;
}

export type CustomerRequestIdCorrelation = {
  readonly requestId: string;
  readonly provided: boolean;
};

export type CustomerResponseCorrelation = {
  readonly responseShape: 'collection';
  readonly count?: number;
  readonly entityIds?: readonly number[];
  readonly requestIds?: readonly (CustomerRequestIdCorrelation | string | undefined)[];
};

function assertUnique(values: readonly (string | number)[], label: string): void {
  if (new Set(values).size !== values.length) throw new TypeError(`${label} must be unique`);
}

function correlateCreateArguments(
  argumentsValue: unknown,
  inputSchema: JsonSchema,
): {
  readonly arguments: Record<string, unknown>;
  readonly requestIds: readonly CustomerRequestIdCorrelation[];
} {
  const args = assertArguments(argumentsValue, inputSchema);
  const body = args['body'];
  if (!Array.isArray(body)) throw new TypeError('customer create body is invalid');
  const seen = new Set<string>();
  const requestIds: CustomerRequestIdCorrelation[] = [];
  const correlatedBody = body.map((item, index) => {
    if (!isRecord(item)) throw new TypeError('customer create item is invalid');
    const provided = item['request_id'] !== undefined;
    const requestId = provided ? item['request_id'] : `${GENERATED_REQUEST_ID_PREFIX}${index + 1}`;
    if (
      typeof requestId !== 'string' ||
      requestId.length === 0 ||
      requestId.length > 128 ||
      seen.has(requestId)
    ) {
      throw new TypeError('customer request_id values must be unique and valid');
    }
    seen.add(requestId);
    requestIds.push({ requestId, provided });
    return provided ? item : { ...item, request_id: requestId };
  });
  return { arguments: { ...args, body: correlatedBody }, requestIds };
}

function assertBatchBody(body: readonly unknown[]): void {
  const ids: number[] = [];
  for (const item of body) {
    if (!isRecord(item)) throw new TypeError('customer update item is invalid');
    ids.push(assertSafeId(item['id'], 'id'));
  }
  assertUnique(ids, 'customer IDs');
}

function requestCorrelation(
  operationId: OperationId,
  argumentsValue: unknown,
): CustomerResponseCorrelation | undefined {
  if (!isRecord(argumentsValue)) return undefined;
  const identity = operationIdentityFromId(operationId);
  const body = argumentsValue['body'];
  if (identity.method === 'POST' && Array.isArray(body)) {
    return {
      responseShape: 'collection',
      count: body.length,
      requestIds: body.map((item) =>
        isRecord(item) && typeof item['request_id'] === 'string'
          ? { requestId: item['request_id'], provided: true }
          : undefined,
      ),
    };
  }
  if (identity.method !== 'PATCH') return undefined;
  if (Array.isArray(body)) {
    return {
      responseShape: 'collection',
      count: body.length,
      entityIds: body.map((item) =>
        isRecord(item) ? assertSafeId(item['id'], 'id') : assertSafeId(undefined, 'id'),
      ),
    };
  }
  if (identity.path.endsWith('/{id}') && typeof argumentsValue['id'] === 'number') {
    return {
      responseShape: 'collection',
      count: 1,
      entityIds: [assertSafeId(argumentsValue['id'], 'id')],
    };
  }
  return undefined;
}

export function compileCustomerRequest(
  operationId: unknown,
  argumentsValue: unknown,
  accountId: AccountId,
  signal: AbortSignal,
  composedOperation?: RegistryOperation,
): TransportRequest {
  const definition = customerCrudOperationDefinition(operationId);
  const inputSchema = composedOperation?.request.inputSchema ?? definition.request.inputSchema;
  const requestBody = composedOperation?.request.body ?? definition.request.body;
  const identity = operationIdentityFromId(definition.id);
  if (identity.method !== 'POST' && identity.method !== 'PATCH') {
    throw new TypeError('customer CRUD operation method is not callable');
  }
  const validatedArguments = assertArguments(argumentsValue, inputSchema);
  const args =
    identity.method === 'POST'
      ? correlateCreateArguments(validatedArguments, inputSchema).arguments
      : validatedArguments;
  if (identity.method === 'PATCH' && Array.isArray(args['body'])) assertBatchBody(args['body']);
  const request: TransportRequest = {
    accountId,
    method: identity.method,
    path: compilePath(definition, args),
    effect:
      composedOperation?.metadata.risk.effect ??
      (identity.method === 'POST' ? 'create-or-action' : 'update'),
    operationId: definition.id,
    headers: { accept: definition.response.mediaType, 'content-type': requestBody.mediaType },
    body: serializeBody(args['body']),
    signal,
  };
  return request;
}

function mediaTypeMatches(actual: string | null, expected: string): boolean {
  if (actual === null) return false;
  return actual.split(';', 1)[0]?.trim().toLowerCase() === expected.toLowerCase();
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

function responseCustomers(value: unknown): readonly Record<string, unknown>[] {
  if (!isRecord(value)) return [];
  const embedded = value['_embedded'];
  if (!isRecord(embedded) || !Array.isArray(embedded['customers'])) return [];
  return embedded['customers'].filter(isRecord);
}

function submittedRequestId(
  value: CustomerRequestIdCorrelation | string | undefined,
  position: number,
): CustomerRequestIdCorrelation {
  if (typeof value === 'string') return { requestId: value, provided: true };
  if (value === undefined) {
    return { requestId: `${GENERATED_REQUEST_ID_PREFIX}${position + 1}`, provided: false };
  }
  if (
    typeof value.requestId !== 'string' ||
    value.requestId.length === 0 ||
    typeof value.provided !== 'boolean'
  ) {
    throw new TypeError('customer request ID correlation is invalid');
  }
  return value;
}

function assertResponseCorrelation(
  value: unknown,
  correlation: CustomerResponseCorrelation | undefined,
  requireRequestIds: boolean,
): void {
  if (correlation === undefined) return;
  if (correlation.responseShape !== 'collection')
    throw new TypeError('customer response shape is invalid');
  const items = responseCustomers(value);
  const responseIds = items.map((item) => assertSafeId(item['id'], 'response id'));
  assertUnique(responseIds, 'customer response IDs');
  const responseRequestIds = items
    .map((item) => item['request_id'])
    .filter((item): item is string => typeof item === 'string');
  assertUnique(responseRequestIds, 'customer response request IDs');
  if (correlation.count !== undefined && items.length !== correlation.count) {
    throw new TypeError('customer response count does not match submitted batch');
  }
  if (correlation.entityIds !== undefined) {
    if (
      responseIds.length !== items.length ||
      responseIds.length !== correlation.entityIds.length ||
      responseIds.some((id, index) => id !== correlation.entityIds?.[index])
    ) {
      throw new TypeError('customer response IDs do not match submitted order');
    }
  }
  if (correlation.requestIds !== undefined) {
    const expected = Array.from({ length: items.length }, (_, position) =>
      submittedRequestId(correlation.requestIds?.[position], position),
    );
    items.forEach((item, position) => {
      const actual = item['request_id'];
      const expectedId = expected[position];
      if (typeof actual !== 'string' || expectedId === undefined) {
        throw new TypeError('customer response request ID is missing');
      }
      if (actual === expectedId.requestId || (!expectedId.provided && actual === String(position)))
        return;
      throw new TypeError('customer response request IDs do not match submitted order');
    });
  } else if (requireRequestIds && items.some((item) => typeof item['request_id'] !== 'string')) {
    throw new TypeError('customer response request ID is missing');
  }
}

export function parseCustomerCrudResponse(
  operationId: unknown,
  response: BoundedHttpResponse,
  correlation?: CustomerResponseCorrelation,
): ResultEnvelope {
  const definition = customerCrudOperationDefinition(operationId);
  const error = responseError(response);
  if (error !== undefined) return errorResult(definition.id, error);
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
  const validation = customerCrudResponseValidators[definition.id]?.(value);
  if (validation === undefined || !validation.success) {
    return invalidMutationResponse(definition.id, response, 'response-schema-invalid');
  }
  try {
    assertResponseCorrelation(
      value,
      correlation,
      operationIdentityFromId(definition.id).method === 'POST',
    );
  } catch {
    return invalidMutationResponse(definition.id, response, 'response-correlation-invalid');
  }
  const parsed = JsonValueSchema.safeParse(value);
  if (!parsed.success)
    return invalidMutationResponse(definition.id, response, 'response-value-invalid');
  return successResult(definition.id, parsed.data);
}

export const parseCustomersCrudResponse = parseCustomerCrudResponse;
export const parseCustomerResponse = parseCustomerCrudResponse;

function validatedMaxBatchSize(options: CustomerCrudHandlerOptions | undefined): number {
  const value = options?.maxBatchSize ?? DEFAULT_CUSTOMERS_CRUD_BATCH_MAX;
  if (!Number.isSafeInteger(value) || value < 1 || value > PROJECT_CUSTOMERS_CRUD_BATCH_MAX) {
    throw new TypeError(
      `customer CRUD batch max must be between 1 and ${PROJECT_CUSTOMERS_CRUD_BATCH_MAX}`,
    );
  }
  return value;
}

export function createCustomerCrudWorkflowHandlers(
  transport: ExecutorTransport,
  options?: CustomerCrudHandlerOptions,
  composedRegistry?: Registry,
): CustomerCrudWorkflowHandlers {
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
      let correlation: CustomerResponseCorrelation | undefined;
      if (definition.id === customersCreateId) {
        const correlated = correlateCreateArguments(argumentsValue, inputSchema);
        if (
          !Array.isArray(correlated.arguments['body']) ||
          correlated.arguments['body'].length > maximum
        ) {
          throw new TypeError(`customer CRUD batch contains more than ${maximum} items`);
        }
        effectiveArguments = correlated.arguments;
        correlation = {
          responseShape: 'collection',
          count: correlated.requestIds.length,
          requestIds: correlated.requestIds,
        };
      } else {
        const validated = assertArguments(argumentsValue, inputSchema);
        if (Array.isArray(validated['body'])) {
          if (validated['body'].length > maximum) {
            throw new TypeError(`customer CRUD batch contains more than ${maximum} items`);
          }
          assertBatchBody(validated['body']);
        }
        correlation = requestCorrelation(definition.id, validated);
      }
      const request = compileCustomerRequest(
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
        return {
          result: parseCustomerCrudResponse(definition.id, response, correlation),
          dispatched,
        };
      } catch (error) {
        if (!dispatched) throw error;
        return {
          result: errorResult(
            definition.id,
            executorError(
              ERROR_CODES.UNKNOWN_OUTCOME,
              'after-reconciliation',
              undefined,
              'mutation-dispatch-failure',
            ),
          ),
          dispatched: true,
        };
      }
    };
  }
  return Object.freeze(handlers);
}

export const createCustomersCrudWorkflowHandlers = createCustomerCrudWorkflowHandlers;
export const createCustomerMutationWorkflowHandlers = createCustomerCrudWorkflowHandlers;
export const createCustomersMutationWorkflowHandlers = createCustomerCrudWorkflowHandlers;
export const createCustomerWorkflowHandlers = createCustomerCrudWorkflowHandlers;

export type CustomerCrudComposition = {
  readonly registry: Registry;
  readonly customWorkflowHandlers: CustomerCrudWorkflowHandlers;
  readonly mutationFieldExtractors: MutationFieldExtractors;
};
export type CustomerComposition = CustomerCrudComposition;

export function composeCustomerCrud(
  registry: Registry,
  transport: ExecutorTransport,
  options?: CustomerCrudHandlerOptions,
  overlayInput: unknown = customersOverlayProjection,
): CustomerCrudComposition {
  const composedRegistry = composeCustomerCrudRegistry(registry, overlayInput);
  return Object.freeze({
    registry: composedRegistry,
    customWorkflowHandlers: createCustomerCrudWorkflowHandlers(
      transport,
      options,
      composedRegistry,
    ),
    mutationFieldExtractors: customerCrudMutationFieldExtractors,
  });
}

export const composeCustomersCrud = composeCustomerCrud;
export const composeCustomerMutations = composeCustomerCrud;
export const composeCustomersMutations = composeCustomerCrud;
export const composeCustomer = composeCustomerCrud;
export const composeCustomers = composeCustomerCrud;

export const customerCrudOverlay = customersOverlayProjection;
export const customerOverlay = customersOverlayProjection;
