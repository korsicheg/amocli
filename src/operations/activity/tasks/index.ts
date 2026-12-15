import {
  canonicalOperationId,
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
import { executorError, ExecutorValidationError } from '../../../executor/errors.js';
import { collectBodyMutatedFieldPaths } from '../../../executor/mutated-fields.js';
import type {
  CustomWorkflowHandler,
  ExecutorTransport,
  MutationFieldExtractor,
  MutationFieldExtractors,
} from '../../../executor/types.js';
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
import type { AccountId } from '../../../contracts/account.js';
import type { BoundedHttpResponse, TransportRequest } from '../../../transport/client.js';

const MAX_SAFE_ID = Number.MAX_SAFE_INTEGER;
const MAX_BATCH_SIZE = 50;
const TASK_PATH = '/api/v4/tasks';
const JSON_MEDIA_TYPE = 'application/json';

export type TaskQueryStyle = 'scalar' | 'deep-object';

export type TaskOperationDefinition = {
  readonly id: OperationId;
  readonly request: {
    readonly parameters: readonly RegistryParameter[];
    readonly body: RegistryRequestBody | null;
    readonly inputSchema: JsonSchema;
    readonly queryStyle: TaskQueryStyle;
  };
  readonly response: RegistryResponseProjection;
};

export type TasksOperationDefinition = TaskOperationDefinition;
export type TaskResponseValidator = (value: unknown) => ValidationResult;
export type TaskWorkflowHandlers = Readonly<Record<string, CustomWorkflowHandler>>;
export type TasksWorkflowHandlers = TaskWorkflowHandlers;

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

const taskTypeIdSchema: JsonSchema = {
  type: 'integer',
  format: 'int64',
  minimum: 1,
  maximum: MAX_SAFE_ID,
};

const pageSchema: JsonSchema = {
  type: 'integer',
  format: 'int32',
  minimum: 1,
  maximum: MAX_SAFE_ID,
};

const limitSchema: JsonSchema = {
  type: 'integer',
  format: 'int32',
  minimum: 1,
  maximum: 250,
};

const entityTypeSchema: JsonSchema = {
  type: 'string',
  enum: ['leads', 'contacts', 'companies', 'customers'],
};

const requestIdSchema: JsonSchema = {
  type: 'string',
  minLength: 1,
  maxLength: 128,
};

const textSchema: JsonSchema = {
  type: 'string',
  minLength: 1,
};

const resultRequestSchema: JsonSchema = {
  type: 'object',
  properties: { text: { type: 'string' } },
  required: ['text'],
  additionalProperties: false,
};

const directionSchema: JsonSchema = { type: 'string', enum: ['asc', 'desc'] };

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

function arraySchema(item: JsonSchema, minItems = 1, maxItems?: number): JsonSchema {
  return {
    type: 'array',
    items: item,
    minItems,
    ...(maxItems === undefined ? {} : { maxItems }),
  };
}

function numberOrArray(schema: JsonSchema): JsonSchema {
  return { anyOf: [schema, arraySchema(schema, 1, MAX_BATCH_SIZE)] };
}

const targetPairSchema: JsonSchema = {
  anyOf: [
    { required: ['entity_type', 'entity_id'] },
    {
      not: {
        anyOf: [{ required: ['entity_type'] }, { required: ['entity_id'] }],
      },
    },
  ],
};

const taskFilterSchema: JsonSchema = {
  allOf: [
    objectSchema({
      id: numberOrArray(positiveIdSchema),
      responsible_user_id: numberOrArray(positiveIdSchema),
      is_completed: { type: 'boolean' },
      task_type: taskTypeIdSchema,
      entity_type: entityTypeSchema,
      entity_id: numberOrArray(positiveIdSchema),
    }),
    targetPairSchema,
  ],
};

const taskOrderSchema = objectSchema({ complete_till: directionSchema });

const listParameters: readonly RegistryParameter[] = [
  {
    name: 'filter',
    location: 'query',
    required: false,
    repeated: false,
    nullable: false,
    schema: taskFilterSchema,
  },
  {
    name: 'limit',
    location: 'query',
    required: false,
    repeated: false,
    nullable: false,
    schema: limitSchema,
  },
  {
    name: 'order',
    location: 'query',
    required: false,
    repeated: false,
    nullable: false,
    schema: taskOrderSchema,
  },
  {
    name: 'page',
    location: 'query',
    required: false,
    repeated: false,
    nullable: false,
    schema: pageSchema,
  },
];

const taskWriteProperties: Readonly<Record<string, JsonSchema>> = {
  entity_type: entityTypeSchema,
  entity_id: positiveIdSchema,
  task_type_id: taskTypeIdSchema,
  text: textSchema,
  complete_till: timestampSchema,
  is_completed: { type: 'boolean' },
  responsible_user_id: positiveIdSchema,
  result: resultRequestSchema,
};

const taskCreateProperties: Readonly<Record<string, JsonSchema>> = {
  ...taskWriteProperties,
  created_by: positiveIdSchema,
  updated_by: positiveIdSchema,
  request_id: requestIdSchema,
};

const taskCreateItemSchema: JsonSchema = {
  allOf: [
    objectSchema(taskCreateProperties, ['text', 'complete_till']),
    targetPairSchema,
    {
      anyOf: [
        { not: { required: ['is_completed'] } },
        {
          required: ['is_completed'],
          properties: { is_completed: { const: false } },
        },
        {
          required: ['is_completed', 'result'],
          properties: {
            is_completed: { const: true },
            result: resultRequestSchema,
          },
        },
      ],
    },
  ],
};

const taskUpdateItemSchema: JsonSchema = {
  allOf: [
    objectSchema({ id: positiveIdSchema, ...taskWriteProperties }, ['id']),
    targetPairSchema,
    {
      anyOf: [
        { not: { required: ['is_completed'] } },
        {
          required: ['is_completed'],
          properties: { is_completed: { const: false } },
        },
        {
          required: ['is_completed', 'result'],
          properties: {
            is_completed: { const: true },
            result: resultRequestSchema,
          },
        },
      ],
    },
  ],
};

const allOrNoneRequestIdsSchema: JsonSchema = {
  anyOf: [
    { not: { contains: { required: ['request_id'] } } },
    { not: { contains: { not: { required: ['request_id'] } } } },
  ],
};

const taskUpdateByIdBodySchema: JsonSchema = {
  allOf: [
    objectSchema(taskWriteProperties),
    targetPairSchema,
    {
      anyOf: [
        { not: { required: ['is_completed'] } },
        {
          required: ['is_completed'],
          properties: { is_completed: { const: false } },
        },
        {
          required: ['is_completed', 'result'],
          properties: {
            is_completed: { const: true },
            result: resultRequestSchema,
          },
        },
      ],
    },
  ],
};

const resultResponseSchema: JsonSchema = {
  anyOf: [objectSchema({}, [], true), { type: 'array', items: true }],
};

const taskItemResponseProperties: Readonly<Record<string, JsonSchema>> = {
  _embedded: objectSchema({}, [], true),
  _links: objectSchema({}, [], true),
  account_id: nullable(positiveIdSchema),
  complete_till: nullable(timestampSchema),
  created_at: nullable(timestampSchema),
  created_by: nullable(nonNegativeIdSchema),
  duration: nullable(timestampSchema),
  entity_id: nullable(positiveIdSchema),
  entity_type: nullable(entityTypeSchema),
  group_id: nullable(nonNegativeIdSchema),
  id: nullable(positiveIdSchema),
  is_completed: nullable({ type: 'boolean' }),
  request_id: nullable(requestIdSchema),
  responsible_user_id: nullable(positiveIdSchema),
  result: nullable(resultResponseSchema),
  task_type_id: nullable(taskTypeIdSchema),
  text: nullable({ type: 'string' }),
  updated_at: nullable(timestampSchema),
  updated_by: nullable(nonNegativeIdSchema),
};

const taskItemResponseSchema: JsonSchema = objectSchema(taskItemResponseProperties, [], true);
const taskEntityResponseSchema: JsonSchema = objectSchema(
  {
    ...taskItemResponseProperties,
    _embedded: objectSchema({ tasks: nullable(arraySchema(taskItemResponseSchema, 0)) }, [], true),
  },
  [],
  true,
);
const taskCollectionResponseSchema: JsonSchema = objectSchema(
  {
    _embedded: objectSchema({ tasks: nullable(arraySchema(taskItemResponseSchema, 0)) }, [], true),
    _links: objectSchema({}, [], true),
    _page: nullable(pageSchema),
  },
  [],
  true,
);
const taskWriteResponseSchema: JsonSchema = {
  anyOf: [taskCollectionResponseSchema, taskEntityResponseSchema],
};

const taskListId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'GET',
  path: TASK_PATH,
});
const taskGetByIdId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'GET',
  path: `${TASK_PATH}/{id}`,
});
const taskUpdateId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'PATCH',
  path: TASK_PATH,
});
const taskUpdateByIdId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'PATCH',
  path: `${TASK_PATH}/{id}`,
});
const taskCreateId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'POST',
  path: TASK_PATH,
});

export const taskMutationFieldExtractors: Readonly<Record<string, MutationFieldExtractor>> =
  Object.freeze({
    [taskUpdateId]: collectBodyMutatedFieldPaths,
    [taskUpdateByIdId]: collectBodyMutatedFieldPaths,
    [taskCreateId]: collectBodyMutatedFieldPaths,
  });
export const tasksMutationFieldExtractors = taskMutationFieldExtractors;
export const mutationFieldExtractors: MutationFieldExtractors = taskMutationFieldExtractors;

const readInputSchema = objectSchema(
  Object.fromEntries(listParameters.map((parameter) => [parameter.name, parameter.schema])),
);
const getByIdInputSchema = objectSchema({ id: positiveIdSchema }, ['id']);
const taskUpdateBatchBodySchema: JsonSchema = arraySchema(taskUpdateItemSchema, 1, MAX_BATCH_SIZE);
const taskCreateBatchBodySchema: JsonSchema = {
  allOf: [arraySchema(taskCreateItemSchema, 1, MAX_BATCH_SIZE), allOrNoneRequestIdsSchema],
};
const updateInputSchema = objectSchema({ body: taskUpdateBatchBodySchema }, ['body']);
const updateByIdInputSchema = objectSchema(
  { body: taskUpdateByIdBodySchema, id: positiveIdSchema },
  ['body', 'id'],
);
const createInputSchema = objectSchema({ body: taskCreateBatchBodySchema }, ['body']);

function jsonRequestBody(schema: JsonSchema): RegistryRequestBody {
  return {
    required: true,
    mediaType: JSON_MEDIA_TYPE,
    schema,
    rawBodyUnwrapped: false,
  };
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

const taskDefinitions: readonly TaskOperationDefinition[] = [
  {
    id: taskListId,
    request: {
      parameters: listParameters,
      body: null,
      inputSchema: readInputSchema,
      queryStyle: 'deep-object',
    },
    response: { mediaType: JSON_MEDIA_TYPE, schema: taskCollectionResponseSchema },
  },
  {
    id: taskGetByIdId,
    request: {
      parameters: [
        {
          name: 'id',
          location: 'path',
          required: true,
          repeated: false,
          nullable: false,
          schema: positiveIdSchema,
        },
      ],
      body: null,
      inputSchema: getByIdInputSchema,
      queryStyle: 'scalar',
    },
    response: { mediaType: JSON_MEDIA_TYPE, schema: taskEntityResponseSchema },
  },
  {
    id: taskUpdateId,
    request: {
      parameters: [],
      body: jsonRequestBody(taskUpdateBatchBodySchema),
      inputSchema: updateInputSchema,
      queryStyle: 'scalar',
    },
    response: { mediaType: JSON_MEDIA_TYPE, schema: taskWriteResponseSchema },
  },
  {
    id: taskUpdateByIdId,
    request: {
      parameters: [
        {
          name: 'id',
          location: 'path',
          required: true,
          repeated: false,
          nullable: false,
          schema: positiveIdSchema,
        },
      ],
      body: jsonRequestBody(taskUpdateByIdBodySchema),
      inputSchema: updateByIdInputSchema,
      queryStyle: 'scalar',
    },
    response: { mediaType: JSON_MEDIA_TYPE, schema: taskWriteResponseSchema },
  },
  {
    id: taskCreateId,
    request: {
      parameters: [],
      body: jsonRequestBody(taskCreateBatchBodySchema),
      inputSchema: createInputSchema,
      queryStyle: 'scalar',
    },
    response: { mediaType: JSON_MEDIA_TYPE, schema: taskWriteResponseSchema },
  },
];

function keyed<T extends { readonly id: string }>(
  items: readonly T[],
): Readonly<Record<string, T>> {
  const result: Record<string, T> = {};
  for (const item of items) result[item.id] = item;
  return Object.freeze(result);
}

export const taskOperationDefinitions = keyed(taskDefinitions);
export const tasksOperationDefinitions = taskOperationDefinitions;

const argumentSchemas: Record<string, JsonSchema> = {};
const responseValidators: Record<string, TaskResponseValidator> = {};
for (const definition of taskDefinitions) {
  argumentSchemas[definition.id] = definition.request.inputSchema;
  responseValidators[definition.id] = (value) =>
    validateJsonValue(value, definition.response.schema);
}
export const taskArgumentSchemas = Object.freeze(argumentSchemas);
export const tasksArgumentSchemas = taskArgumentSchemas;
export const taskResponseValidators = Object.freeze(responseValidators);
export const tasksResponseValidators = taskResponseValidators;

export const taskOperationIds = Object.freeze({
  Tasks_list: taskListId,
  Tasks_getById: taskGetByIdId,
  Tasks_update: taskUpdateId,
  Tasks_updateById: taskUpdateByIdId,
  Tasks_create: taskCreateId,
});

export function taskOperationDefinition(operationId: unknown): TaskOperationDefinition {
  const parsed = OperationIdSchema.safeParse(operationId);
  if (!parsed.success) throw new TypeError('task operation ID is invalid');
  const definition = taskOperationDefinitions[parsed.data];
  if (definition === undefined)
    throw new TypeError(`task operation is not defined: ${parsed.data}`);
  return definition;
}

export const tasksOperationDefinition = taskOperationDefinition;

export function composeTaskOperation(
  operation: RegistryOperation,
  definition: TaskOperationDefinition,
): RegistryOperation {
  if (operation.metadata.id !== definition.id) {
    throw new Error(`task operation definition does not match ${operation.metadata.id}`);
  }
  const identity = operationIdentityFromId(definition.id);
  if (identity.service !== 'crm' || identity.path !== definitionPath(definition)) {
    throw new Error(`task operation path is not owned by tasks: ${definition.id}`);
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

function definitionPath(definition: TaskOperationDefinition): string {
  return operationIdentityFromId(definition.id).path;
}

export function composeTaskRegistry(registry: Registry): Registry {
  const operations: Record<string, RegistryOperation> = { ...registry.operations };
  for (const definition of taskDefinitions) {
    const operation = operations[definition.id];
    if (operation === undefined) throw new Error(`task operation is missing: ${definition.id}`);
    operations[definition.id] = composeTaskOperation(operation, definition);
  }
  return { ...registry, operations };
}

export const composeTasksRegistry = composeTaskRegistry;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function assertArguments(
  definition: TaskOperationDefinition,
  argumentsValue: unknown,
): Record<string, unknown> {
  const validation = validateJsonValue(argumentsValue, definition.request.inputSchema);
  if (!validation.success || !isRecord(argumentsValue)) {
    throw new ExecutorValidationError('task arguments are invalid');
  }
  return argumentsValue;
}

function assertUniqueRequestIds(ids: readonly string[]): void {
  if (new Set(ids).size !== ids.length) {
    throw new ExecutorValidationError('task request IDs must be unique within a batch');
  }
}

function normalizedCreateBody(body: readonly unknown[]): readonly unknown[] {
  const explicitIds = body
    .filter(isRecord)
    .map((item) => item['request_id'])
    .filter((item): item is string => typeof item === 'string');
  if (explicitIds.length !== 0 && explicitIds.length !== body.length) {
    throw new ExecutorValidationError(
      'task request IDs must be explicit for every item or omitted for every item',
    );
  }
  if (explicitIds.length !== 0) {
    assertUniqueRequestIds(explicitIds);
    return body;
  }
  return body.map((item, index) =>
    isRecord(item) ? { ...item, request_id: String(index) } : item,
  );
}

function assertTaskCrossFields(
  definition: TaskOperationDefinition,
  args: Record<string, unknown>,
): void {
  const identity = operationIdentityFromId(definition.id);
  if (identity.method === 'POST' && Array.isArray(args['body'])) {
    normalizedCreateBody(args['body']);
  }
}

function scalarQueryValue(value: unknown, name: string): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value === 'boolean') return String(value);
  throw new ExecutorValidationError(`query parameter ${name} must be scalar`);
}

function appendDeepQuery(search: URLSearchParams, name: string, value: unknown): void {
  if (Array.isArray(value)) {
    for (const item of value) appendDeepQuery(search, name, item);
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

function compilePath(definition: TaskOperationDefinition, args: Record<string, unknown>): string {
  let path = definitionPath(definition);
  for (const parameter of definition.request.parameters) {
    if (parameter.location !== 'path') continue;
    const value = args[parameter.name];
    if (
      typeof value !== 'number' ||
      !Number.isSafeInteger(value) ||
      value < 1 ||
      value > MAX_SAFE_ID
    ) {
      throw new ExecutorValidationError(
        `path parameter ${parameter.name} must be a positive safe integer`,
      );
    }
    path = path.replaceAll(`{${parameter.name}}`, encodeURIComponent(String(value)));
  }
  if (path.includes('{') || path.includes('}')) {
    throw new ExecutorValidationError('task operation path is unresolved');
  }
  return path;
}

export function compileTaskRequest(
  operationId: unknown,
  argumentsValue: unknown,
  accountId: AccountId,
  signal: AbortSignal,
): TransportRequest {
  const definition = taskOperationDefinition(operationId);
  const args = assertArguments(definition, argumentsValue);
  assertTaskCrossFields(definition, args);
  const identity = operationIdentityFromId(definition.id);
  if (identity.method !== 'GET' && identity.method !== 'POST' && identity.method !== 'PATCH') {
    throw new ExecutorValidationError('task operation method is not callable');
  }
  const method = identity.method;
  const query = new URLSearchParams();
  for (const parameter of definition.request.parameters) {
    if (parameter.location !== 'query') continue;
    const value = args[parameter.name];
    if (value === undefined) continue;
    appendDeepQuery(query, parameter.name, value);
  }
  const request: TransportRequest = {
    accountId,
    method,
    path: compilePath(definition, args),
    effect: method === 'GET' ? 'read' : method === 'POST' ? 'create-or-action' : 'update',
    operationId: definition.id,
    signal,
    headers:
      method === 'GET'
        ? { accept: JSON_MEDIA_TYPE }
        : { accept: JSON_MEDIA_TYPE, 'content-type': JSON_MEDIA_TYPE },
    ...(query.size === 0 ? {} : { query }),
  };
  if (method === 'GET') {
    return { ...request, retryPolicy: readRetryPolicy };
  }
  const bodyValue =
    method === 'POST' && Array.isArray(args['body'])
      ? normalizedCreateBody(args['body'])
      : args['body'];
  let body: string;
  try {
    body = JSON.stringify(bodyValue);
  } catch {
    throw new ExecutorValidationError('task request body cannot be serialized');
  }
  if (body === undefined)
    throw new ExecutorValidationError('task request body cannot be serialized');
  return { ...request, body };
}

function jsonMediaType(mediaType: string | null | undefined): boolean {
  if (mediaType === null || mediaType === undefined) return false;
  const value = mediaType.toLowerCase().split(';', 1)[0] ?? '';
  return value === 'application/json' || value.endsWith('+json');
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
  if (response.status === 402) {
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

function responseTaskItems(value: unknown): readonly Record<string, unknown>[] {
  if (!isRecord(value)) return [];
  const embedded = value['_embedded'];
  if (!isRecord(embedded) || !Array.isArray(embedded['tasks'])) return [];
  return embedded['tasks'].filter(isRecord);
}

function assertResponseCorrelation(
  value: unknown,
  expectedRequestIds: readonly string[] | undefined,
): void {
  const items = responseTaskItems(value);
  const requestIds = items.map((item) => item['request_id']);
  const explicitIds = requestIds.filter((item): item is string => typeof item === 'string');
  if (new Set(explicitIds).size !== explicitIds.length) {
    throw new Error('task response request IDs are not unique');
  }
  if (expectedRequestIds === undefined) return;
  if (items.length !== expectedRequestIds.length || explicitIds.length !== items.length) {
    throw new Error('task response does not represent every submitted item');
  }
  if (
    new Set(expectedRequestIds).size !== expectedRequestIds.length ||
    expectedRequestIds.some((requestId) => !explicitIds.includes(requestId)) ||
    explicitIds.some((requestId) => !expectedRequestIds.includes(requestId))
  ) {
    throw new Error('task response request IDs do not match the submitted batch');
  }
}

function requestCorrelationIds(
  operationId: OperationId,
  argumentsValue: unknown,
): readonly string[] | undefined {
  const identity = operationIdentityFromId(operationId);
  if (
    identity.method !== 'POST' ||
    !isRecord(argumentsValue) ||
    !Array.isArray(argumentsValue['body'])
  ) {
    return undefined;
  }
  const body = argumentsValue['body'];
  const ids = body
    .filter(isRecord)
    .map((item) => item['request_id'])
    .filter((item): item is string => typeof item === 'string');
  return ids.length === 0 ? body.map((_item, index) => String(index)) : ids;
}

export function parseTaskResponse(
  operationId: unknown,
  response: BoundedHttpResponse,
  expectedRequestIds?: readonly string[],
): ResultEnvelope {
  const definition = taskOperationDefinition(operationId);
  const identity = operationIdentityFromId(definition.id);
  const error = responseError(response, identity.method === 'GET');
  if (error !== undefined) return errorResult(definition.id, error);
  if (response.body.byteLength === 0) return successResult(definition.id);
  const contentType = response.headers.get('content-type');
  if (contentType !== null && !jsonMediaType(contentType)) {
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
  const validation = taskResponseValidators[definition.id]?.(value);
  if (validation === undefined || !validation.success) {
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
  try {
    assertResponseCorrelation(value, expectedRequestIds);
  } catch {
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

export function createTaskWorkflowHandlers(transport: ExecutorTransport): TaskWorkflowHandlers {
  const handlers: Record<string, CustomWorkflowHandler> = {};
  for (const definition of taskDefinitions) {
    handlers[definition.id] = async ({
      arguments: argumentsValue,
      accountId,
      signal,
      observer,
    }) => {
      const request = compileTaskRequest(definition.id, argumentsValue, accountId, signal);
      const response = await transport.request(request, observer);
      return {
        result: parseTaskResponse(
          definition.id,
          response,
          requestCorrelationIds(definition.id, argumentsValue),
        ),
        dispatched: true,
      };
    };
  }
  return Object.freeze(handlers);
}

export const createTasksWorkflowHandlers = createTaskWorkflowHandlers;

export type TaskComposition = {
  readonly registry: Registry;
  readonly customWorkflowHandlers: TaskWorkflowHandlers;
  readonly mutationFieldExtractors: MutationFieldExtractors;
};
export type TasksComposition = TaskComposition;

export function composeTasks(registry: Registry, transport: ExecutorTransport): TaskComposition {
  return Object.freeze({
    registry: composeTaskRegistry(registry),
    customWorkflowHandlers: createTaskWorkflowHandlers(transport),
    mutationFieldExtractors: taskMutationFieldExtractors,
  });
}
