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
  formsMetadataSchema,
  sipMetadataSchema,
  UNSORTED_CATEGORY_VALUES,
  UNSORTED_WRITE_CATEGORY_VALUES,
  unsortedAddRequestBodySchema,
  unsortedFormsRequestBodySchema,
  unsortedIntakeOverlayProjection,
  unsortedListResponseSchema,
  unsortedSummaryResponseSchema,
  unsortedWriteResponseSchema,
} from './overlay.js';

const MAX_SAFE_ID = Number.MAX_SAFE_INTEGER;
const MAX_INT32 = 2_147_483_647;
const MAX_UID_LENGTH = 128;
const JSON_MEDIA_TYPE = 'application/json';
const GENERATED_REQUEST_ID_PREFIX = 'amocli-t11c-';

export const UNSORTED_BATCH_MAX = 50;
export const DEFAULT_UNSORTED_BATCH_MAX = UNSORTED_BATCH_MAX;
export const PROJECT_UNSORTED_BATCH_MAX = UNSORTED_BATCH_MAX;
export const UNSORTED_LEADS_BATCH_MAX = UNSORTED_BATCH_MAX;
export const DEFAULT_UNSORTED_LEADS_BATCH_MAX = DEFAULT_UNSORTED_BATCH_MAX;
export const PROJECT_UNSORTED_LEADS_BATCH_MAX = PROJECT_UNSORTED_BATCH_MAX;
export const UNSORTED_INTAKE_BATCH_MAX = UNSORTED_BATCH_MAX;
export const DEFAULT_UNSORTED_INTAKE_BATCH_MAX = DEFAULT_UNSORTED_BATCH_MAX;
export const PROJECT_UNSORTED_INTAKE_BATCH_MAX = PROJECT_UNSORTED_BATCH_MAX;
export const UNSORTED_CATEGORIES = Object.freeze([...UNSORTED_CATEGORY_VALUES]);
export const UNSORTED_WRITE_CATEGORIES = Object.freeze([...UNSORTED_WRITE_CATEGORY_VALUES]);

export const unsortedGetId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'GET',
  path: '/api/v4/leads/unsorted',
});
export const unsortedSummaryId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'GET',
  path: '/api/v4/leads/unsorted/summary',
});
export const unsortedAddId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'POST',
  path: '/api/v4/leads/unsorted/{category}',
});
export const unsortedCreateFormsId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'POST',
  path: '/api/v4/leads/unsorted/forms',
});

export const unsortedListId = unsortedGetId;
export const unsortedGetOperationId = unsortedGetId;
export const unsortedSummaryOperationId = unsortedSummaryId;
export const unsortedAddOperationId = unsortedAddId;
export const unsortedCreateFormsOperationId = unsortedCreateFormsId;
export const unsortedCreateId = unsortedAddId;
export const unsortedFormsId = unsortedCreateFormsId;

export const unsortedOperationIds = Object.freeze({
  Unsorted_get: unsortedGetId,
  Unsorted_summary: unsortedSummaryId,
  Unsorted_add: unsortedAddId,
  UnsortedLeads_createForms: unsortedCreateFormsId,
});
export const unsortedIntakeOperationIds = unsortedOperationIds;

export type UnsortedIntakeOperationDefinition = {
  readonly id: OperationId;
  readonly request: {
    readonly parameters: readonly RegistryParameter[];
    readonly body: RegistryRequestBody | null;
    readonly inputSchema: JsonSchema;
  };
  readonly response: RegistryResponseProjection;
};

export type UnsortedOperationDefinition = UnsortedIntakeOperationDefinition;
export type UnsortedIntakeResponseValidator = (value: unknown) => ValidationResult;
export type UnsortedResponseValidator = UnsortedIntakeResponseValidator;
export type UnsortedIntakeWorkflowHandlers = Readonly<Record<string, CustomWorkflowHandler>>;
export type UnsortedWorkflowHandlers = UnsortedIntakeWorkflowHandlers;
export type UnsortedIntakeHandlerOptions = { readonly maxBatchSize?: number };
export type UnsortedHandlerOptions = UnsortedIntakeHandlerOptions;

function objectSchema(
  properties: Readonly<Record<string, JsonSchema>>,
  required: readonly string[] = [],
  additionalProperties = false,
): JsonSchema {
  return { type: 'object', properties, required, additionalProperties };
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

const positiveIdSchema: JsonSchema = {
  type: 'integer',
  format: 'int64',
  minimum: 1,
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
  maximum: 250,
};

const uidSchema: JsonSchema = {
  type: 'string',
  minLength: 1,
  maxLength: MAX_UID_LENGTH,
};

const categorySchema: JsonSchema = {
  type: 'string',
  enum: [...UNSORTED_CATEGORY_VALUES],
};

const writeCategorySchema: JsonSchema = {
  type: 'string',
  enum: [...UNSORTED_WRITE_CATEGORY_VALUES],
};

const directionSchema: JsonSchema = {
  type: 'string',
  enum: ['asc', 'desc'],
};

const uidFilterSchema: JsonSchema = {
  anyOf: [
    uidSchema,
    { type: 'array', minItems: 1, maxItems: 50, uniqueItems: true, items: uidSchema },
  ],
};

const categoryFilterSchema: JsonSchema = {
  anyOf: [
    categorySchema,
    {
      type: 'array',
      minItems: 1,
      maxItems: UNSORTED_CATEGORY_VALUES.length,
      uniqueItems: true,
      items: categorySchema,
    },
  ],
};

const listFilterSchema = objectSchema({
  uid: uidFilterSchema,
  category: categoryFilterSchema,
  pipeline_id: positiveIdSchema,
});

const listOrderSchema = objectSchema({ created_at: directionSchema });

const listInputSchema = objectSchema({
  filter: listFilterSchema,
  limit: limitSchema,
  order: listOrderSchema,
  page: pageSchema,
});

const summaryDateRangeSchema = objectSchema(
  { from: timestampSchema, to: timestampSchema },
  [],
  false,
);
const summaryCreatedAtSchema: JsonSchema = {
  anyOf: [timestampSchema, summaryDateRangeSchema],
};
const summaryFilterSchema = objectSchema({
  created_at: summaryCreatedAtSchema,
  pipeline_id: positiveIdSchema,
});
const summaryInputSchema = objectSchema({ filter: summaryFilterSchema });

const definitions: readonly UnsortedIntakeOperationDefinition[] = [
  {
    id: unsortedGetId,
    request: {
      parameters: [
        queryParameter('filter', listFilterSchema),
        queryParameter('limit', limitSchema),
        queryParameter('order', listOrderSchema),
        queryParameter('page', pageSchema),
      ],
      body: null,
      inputSchema: listInputSchema,
    },
    response: { mediaType: JSON_MEDIA_TYPE, schema: unsortedListResponseSchema },
  },
  {
    id: unsortedSummaryId,
    request: {
      parameters: [queryParameter('filter', summaryFilterSchema)],
      body: null,
      inputSchema: summaryInputSchema,
    },
    response: { mediaType: JSON_MEDIA_TYPE, schema: unsortedSummaryResponseSchema },
  },
  {
    id: unsortedAddId,
    request: {
      parameters: [pathParameter('category', writeCategorySchema)],
      body: {
        required: true,
        mediaType: JSON_MEDIA_TYPE,
        schema: unsortedAddRequestBodySchema,
        rawBodyUnwrapped: false,
      },
      inputSchema: objectSchema(
        { category: writeCategorySchema, body: unsortedAddRequestBodySchema },
        ['body', 'category'],
      ),
    },
    response: { mediaType: JSON_MEDIA_TYPE, schema: unsortedWriteResponseSchema },
  },
  {
    id: unsortedCreateFormsId,
    request: {
      parameters: [],
      body: {
        required: true,
        mediaType: JSON_MEDIA_TYPE,
        schema: unsortedFormsRequestBodySchema,
        rawBodyUnwrapped: false,
      },
      inputSchema: objectSchema({ body: unsortedFormsRequestBodySchema }, ['body']),
    },
    response: { mediaType: JSON_MEDIA_TYPE, schema: unsortedWriteResponseSchema },
  },
];

const operationIds = definitions.map((definition) => definition.id);

export const unsortedIntakeOperationDefinitions = keyed(definitions);
export const unsortedOperationDefinitions = unsortedIntakeOperationDefinitions;
export const unsortedDefinitions = unsortedIntakeOperationDefinitions;
export const unsortedListOperationDefinitions = unsortedIntakeOperationDefinitions;

export const unsortedIntakeArgumentSchemas = Object.freeze(
  Object.fromEntries(
    definitions.map((definition) => [definition.id, definition.request.inputSchema]),
  ),
) as Readonly<Record<string, JsonSchema>>;
export const unsortedArgumentSchemas = unsortedIntakeArgumentSchemas;
export const unsortedIntakeResponseValidators = Object.freeze(
  Object.fromEntries(
    definitions.map((definition) => [
      definition.id,
      (value: unknown) => validateJsonValue(value, definition.response.schema),
    ]),
  ),
) as Readonly<Record<string, UnsortedIntakeResponseValidator>>;
export const unsortedResponseValidators = unsortedIntakeResponseValidators;

export const unsortedMutationFieldExtractors: Readonly<Record<string, MutationFieldExtractor>> =
  Object.freeze({
    [unsortedAddId]: collectBodyMutatedFieldPaths,
    [unsortedCreateFormsId]: collectBodyMutatedFieldPaths,
  });
export const unsortedIntakeMutationFieldExtractors = unsortedMutationFieldExtractors;
export const unsortedLeadMutationFieldExtractors = unsortedMutationFieldExtractors;
export const mutationFieldExtractors: MutationFieldExtractors = unsortedMutationFieldExtractors;

function keyed<T extends { readonly id: string }>(
  items: readonly T[],
): Readonly<Record<string, T>> {
  const result: Record<string, T> = {};
  for (const item of items) result[item.id] = item;
  return Object.freeze(result);
}

export function unsortedIntakeOperationDefinition(
  operationId: unknown,
): UnsortedIntakeOperationDefinition {
  const parsed = OperationIdSchema.safeParse(operationId);
  if (!parsed.success) throw new TypeError('unsorted-intake operation ID is invalid');
  const definition = unsortedIntakeOperationDefinitions[parsed.data];
  if (definition === undefined)
    throw new TypeError(`unsorted-intake operation is not defined: ${parsed.data}`);
  return definition;
}
export const unsortedOperationDefinition = unsortedIntakeOperationDefinition;

function overlayBodySchema(overlay: NormalizedOverlay, operationId: OperationId): JsonSchema {
  const schema = overlay.operations[operationId]?.requestBodySchema;
  if (schema === undefined)
    throw new Error(`unsorted-intake overlay body is missing: ${operationId}`);
  return schema;
}

export function normalizeUnsortedIntakeOverlay(
  input: unknown = unsortedIntakeOverlayProjection,
): NormalizedOverlay {
  const normalized = normalizeOverlay(input, 't11c-unsorted-intake');
  const actual = Object.keys(normalized.operations).sort();
  const expected = [...operationIds].sort();
  if (actual.length !== expected.length || actual.some((id, index) => id !== expected[index])) {
    throw new Error('unsorted-intake overlay must contain exactly the operations');
  }
  for (const operationId of [unsortedAddId, unsortedCreateFormsId]) {
    if (normalized.operations[operationId]?.requestBodySchema === undefined) {
      throw new Error(`unsorted-intake overlay request body is missing: ${operationId}`);
    }
  }
  for (const operationId of [unsortedGetId, unsortedSummaryId]) {
    if (normalized.operations[operationId]?.requestBodySchema !== undefined) {
      throw new Error(
        `unsorted-intake read overlay must not define a request body: ${operationId}`,
      );
    }
  }
  return normalized;
}

function definitionWithOverlay(
  definition: UnsortedIntakeOperationDefinition,
  overlay: NormalizedOverlay,
): UnsortedIntakeOperationDefinition {
  if (definition.request.body === null) return definition;
  const schema = overlayBodySchema(overlay, definition.id);
  return {
    ...definition,
    request: {
      ...definition.request,
      body: { ...definition.request.body, schema },
      inputSchema: objectSchema(
        definition.id === unsortedAddId
          ? { category: writeCategorySchema, body: schema }
          : { body: schema },
        definition.id === unsortedAddId ? ['body', 'category'] : ['body'],
      ),
    },
  };
}

export function composeUnsortedIntakeOperation(
  operation: RegistryOperation,
  definition: UnsortedIntakeOperationDefinition,
): RegistryOperation {
  if (operation.metadata.id !== definition.id) {
    throw new Error(`unsorted-intake operation definition does not match ${operation.metadata.id}`);
  }
  const identity = operationIdentityFromId(definition.id);
  if (
    identity.product !== 'amocrm' ||
    identity.service !== 'crm' ||
    identity.path !== operationPath(definition) ||
    (identity.method !== 'GET' && identity.method !== 'POST')
  ) {
    throw new Error(`unsorted-intake operation path is not owned: ${definition.id}`);
  }
  if (identity.method === 'GET' && operation.metadata.risk.effect !== 'read') {
    throw new Error(`unsorted-intake GET operation is not a read: ${definition.id}`);
  }
  if (identity.method === 'POST' && operation.metadata.risk.effect === 'read') {
    throw new Error(`unsorted-intake POST operation is not a mutation: ${definition.id}`);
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

function operationPath(definition: UnsortedIntakeOperationDefinition): string {
  return operationIdentityFromId(definition.id).path;
}

export function composeUnsortedIntakeRegistry(
  registry: Registry,
  overlayInput: unknown = unsortedIntakeOverlayProjection,
): Registry {
  const overlay = normalizeUnsortedIntakeOverlay(overlayInput);
  const operations: Record<string, RegistryOperation> = { ...registry.operations };
  for (const definition of definitions.map((item) => definitionWithOverlay(item, overlay))) {
    const operation = operations[definition.id];
    if (operation === undefined)
      throw new Error(`unsorted-intake operation is missing: ${definition.id}`);
    operations[definition.id] = composeUnsortedIntakeOperation(operation, definition);
  }
  return { ...registry, operations };
}
export const composeUnsortedRegistry = composeUnsortedIntakeRegistry;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function assertArguments(value: unknown): Record<string, unknown> {
  if (!isRecord(value)) throw new TypeError('unsorted-intake arguments are invalid');
  return value;
}

function scalarQueryValue(value: unknown, name: string): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value === 'boolean') return String(value);
  throw new TypeError(`unsorted-intake query parameter ${name} must be scalar`);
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

function compilePath(
  definition: UnsortedIntakeOperationDefinition,
  args: Record<string, unknown>,
): string {
  let path = operationPath(definition);
  for (const parameter of definition.request.parameters) {
    if (parameter.location !== 'path') continue;
    const value = args[parameter.name];
    if (typeof value !== 'string' || value.length === 0 || value.length > MAX_UID_LENGTH) {
      throw new TypeError(`unsorted-intake path parameter ${parameter.name} is invalid`);
    }
    path = path.replaceAll(`{${parameter.name}}`, encodeURIComponent(value));
  }
  if (path.includes('{') || path.includes('}')) {
    throw new TypeError('unsorted-intake path is unresolved');
  }
  return path;
}

function serializeBody(value: unknown): string {
  let serialized: string | undefined;
  try {
    serialized = JSON.stringify(value);
  } catch {
    throw new TypeError('unsorted-intake request body cannot be serialized');
  }
  if (serialized === undefined) {
    throw new TypeError('unsorted-intake request body cannot be serialized');
  }
  return serialized;
}

type CorrelatedArguments = {
  readonly arguments: Record<string, unknown>;
  readonly requestIds: readonly string[];
};

function correlateArguments(argumentsValue: unknown, inputSchema: JsonSchema): CorrelatedArguments {
  const validation = validateJsonValue(argumentsValue, inputSchema);
  if (!validation.success) throw new TypeError('unsorted-intake arguments are invalid');
  const args = assertArguments(argumentsValue);
  const body = args['body'];
  if (!Array.isArray(body)) throw new TypeError('unsorted-intake request body is invalid');
  const requestIds: string[] = [];
  const seen = new Set<string>();
  const correlatedBody = body.map((item, index) => {
    if (!isRecord(item)) throw new TypeError('unsorted-intake request item is invalid');
    const requestId =
      item['request_id'] === undefined
        ? `${GENERATED_REQUEST_ID_PREFIX}${index + 1}`
        : item['request_id'];
    if (
      typeof requestId !== 'string' ||
      requestId.length === 0 ||
      requestId.length > MAX_UID_LENGTH
    ) {
      throw new TypeError('unsorted-intake request_id is invalid');
    }
    if (seen.has(requestId)) {
      throw new TypeError('unsorted-intake request_id values must be unique');
    }
    seen.add(requestId);
    requestIds.push(requestId);
    return item['request_id'] === undefined ? { ...item, request_id: requestId } : item;
  });
  return { arguments: { ...args, body: correlatedBody }, requestIds };
}

function assertAddCategoryPayload(category: unknown, body: readonly unknown[]): void {
  if (category !== 'sip' && category !== 'forms') {
    throw new TypeError('unsorted-intake write category is unavailable');
  }
  const schema = category === 'sip' ? sipMetadataSchema : formsMetadataSchema;
  for (const item of body) {
    if (!isRecord(item) || !validateJsonValue(item['metadata'], schema).success) {
      throw new TypeError(`unsorted-intake ${category} metadata is invalid`);
    }
  }
}

function assertSummaryCrossFields(argumentsValue: Record<string, unknown>): void {
  const filter = argumentsValue['filter'];
  if (!isRecord(filter)) return;
  const createdAt = filter['created_at'];
  if (!isRecord(createdAt)) return;
  const from = createdAt['from'];
  const to = createdAt['to'];
  if (typeof from === 'number' && typeof to === 'number' && from > to) {
    throw new TypeError('unsorted-intake created_at filter range is reversed');
  }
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

export function compileUnsortedIntakeRequest(
  operationId: unknown,
  argumentsValue: unknown,
  accountId: AccountId,
  signal: AbortSignal,
  composedOperation?: RegistryOperation,
): TransportRequest {
  const definition = unsortedIntakeOperationDefinition(operationId);
  const inputSchema = composedOperation?.request.inputSchema ?? definition.request.inputSchema;
  const bodyDefinition = composedOperation?.request.body ?? definition.request.body;
  const identity = operationIdentityFromId(definition.id);
  if (identity.method === 'GET') {
    const validation = validateJsonValue(argumentsValue, inputSchema);
    if (!validation.success || !isRecord(argumentsValue)) {
      throw new TypeError('unsorted-intake arguments are invalid');
    }
    if (definition.id === unsortedSummaryId) assertSummaryCrossFields(argumentsValue);
    const query = new URLSearchParams();
    for (const parameter of definition.request.parameters) {
      if (parameter.location !== 'query') continue;
      const value = argumentsValue[parameter.name];
      if (value !== undefined) appendDeepQuery(query, parameter.name, value);
    }
    return {
      accountId,
      method: 'GET',
      path: compilePath(definition, argumentsValue),
      effect: 'read',
      operationId: definition.id,
      headers: { accept: composedOperation?.response?.mediaType ?? definition.response.mediaType },
      signal,
      retryPolicy: readRetryPolicy,
      ...(query.size === 0 ? {} : { query }),
    };
  }

  if (identity.method !== 'POST' || bodyDefinition === null) {
    throw new TypeError('unsorted-intake operation method is not callable');
  }
  const correlated = correlateArguments(argumentsValue, inputSchema);
  const body = correlated.arguments['body'];
  if (!Array.isArray(body)) throw new TypeError('unsorted-intake request body is invalid');
  if (definition.id === unsortedAddId) {
    assertAddCategoryPayload(correlated.arguments['category'], body);
  }
  return {
    accountId,
    method: 'POST',
    path: compilePath(definition, correlated.arguments),
    effect: composedOperation?.metadata.risk.effect ?? 'create-or-action',
    operationId: definition.id,
    headers: {
      accept: composedOperation?.response?.mediaType ?? definition.response.mediaType,
      'content-type': bodyDefinition.mediaType,
    },
    body: serializeBody(body),
    signal,
  };
}

export const compileUnsortedRequest = compileUnsortedIntakeRequest;

function jsonMediaType(mediaType: string | null | undefined): boolean {
  if (mediaType === null || mediaType === undefined) return false;
  const value = mediaType.toLowerCase().split(';', 1)[0] ?? '';
  return value === 'application/json' || value.endsWith('+json');
}

function responseError(response: BoundedHttpResponse, read: boolean): NormalizedError | undefined {
  if (response.status >= 200 && response.status < 300) return undefined;
  if (response.status === 400 || response.status === 422) {
    return executorError(
      ERROR_CODES.VALIDATION_ERROR,
      'never',
      response.status,
      'upstream-validation',
    );
  }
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
      read ? 'safe' : 'after-reconciliation',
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

function responseUnsortedItems(value: unknown): readonly Record<string, unknown>[] | undefined {
  if (!isRecord(value)) return undefined;
  const embedded = value['_embedded'];
  if (!isRecord(embedded) || !Array.isArray(embedded['unsorted'])) return undefined;
  return embedded['unsorted'].filter(isRecord);
}

function responseCorrelationError(
  value: unknown,
  expectedRequestIds: readonly string[] | undefined,
  status: number,
): NormalizedError | undefined {
  if (expectedRequestIds === undefined) return undefined;
  const items = responseUnsortedItems(value);
  if (items === undefined) {
    return executorError(
      ERROR_CODES.UPSTREAM_FAILURE,
      'never',
      status,
      'response-request-id-mismatch',
    );
  }
  const expected = new Set(expectedRequestIds);
  const seen = new Set<string>();
  for (const item of items) {
    const requestId = item['request_id'];
    if (typeof requestId !== 'string' || requestId.length === 0) {
      return executorError(
        ERROR_CODES.UPSTREAM_FAILURE,
        'never',
        status,
        'response-request-id-mismatch',
      );
    }
    if (seen.has(requestId)) {
      return executorError(
        ERROR_CODES.UPSTREAM_FAILURE,
        'never',
        status,
        'response-request-id-duplicate',
      );
    }
    if (!expected.has(requestId)) {
      return executorError(
        ERROR_CODES.UPSTREAM_FAILURE,
        'never',
        status,
        'response-request-id-unknown',
      );
    }
    seen.add(requestId);
  }
  if (seen.size !== expected.size) {
    return executorError(
      ERROR_CODES.UPSTREAM_FAILURE,
      'never',
      status,
      'response-request-id-missing',
    );
  }
  return undefined;
}

export function parseUnsortedIntakeResponse(
  operationId: unknown,
  response: BoundedHttpResponse,
  expectedRequestIds?: readonly string[],
): ResultEnvelope {
  const definition = unsortedIntakeOperationDefinition(operationId);
  const read = operationIdentityFromId(definition.id).method === 'GET';
  const error = responseError(response, read);
  if (error !== undefined) return errorResult(definition.id, error);
  if (response.body.byteLength === 0) {
    if (read) return successResult(definition.id);
    return errorResult(
      definition.id,
      executorError(
        ERROR_CODES.UNKNOWN_OUTCOME,
        'after-reconciliation',
        response.status,
        'empty-mutation-response',
      ),
    );
  }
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
  const validator = unsortedIntakeResponseValidators[definition.id];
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
  const correlationError = read
    ? undefined
    : responseCorrelationError(value, expectedRequestIds, response.status);
  if (correlationError !== undefined) return errorResult(definition.id, correlationError);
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

export const parseUnsortedResponse = parseUnsortedIntakeResponse;

function validatedMaxBatchSize(options: UnsortedIntakeHandlerOptions | undefined): number {
  const value = options?.maxBatchSize ?? DEFAULT_UNSORTED_BATCH_MAX;
  if (!Number.isSafeInteger(value) || value < 1 || value > PROJECT_UNSORTED_BATCH_MAX) {
    throw new TypeError(
      `unsorted-intake batch max must be between 1 and ${PROJECT_UNSORTED_BATCH_MAX}`,
    );
  }
  return value;
}

export function createUnsortedIntakeWorkflowHandlers(
  transport: ExecutorTransport,
  options?: UnsortedIntakeHandlerOptions,
  composedRegistry?: Registry,
): UnsortedIntakeWorkflowHandlers {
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
      if (definition.id === unsortedAddId || definition.id === unsortedCreateFormsId) {
        const inputSchema =
          composedOperation?.request.inputSchema ?? definition.request.inputSchema;
        const correlated = correlateArguments(argumentsValue, inputSchema);
        const body = correlated.arguments['body'];
        if (!Array.isArray(body) || body.length > maximum) {
          throw new TypeError(`unsorted-intake batch contains more than ${maximum} items`);
        }
        const request = compileUnsortedIntakeRequest(
          definition.id,
          correlated.arguments,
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
            result: parseUnsortedIntakeResponse(definition.id, response, correlated.requestIds),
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
      }
      const request = compileUnsortedIntakeRequest(
        definition.id,
        argumentsValue,
        accountId,
        signal,
        composedOperation,
      );
      const response = await transport.request(request, observer);
      return {
        result: parseUnsortedIntakeResponse(definition.id, response),
        dispatched: true,
      };
    };
  }
  return Object.freeze(handlers);
}

export const createUnsortedWorkflowHandlers = createUnsortedIntakeWorkflowHandlers;
export const createUnsortedIntakeHandlers = createUnsortedIntakeWorkflowHandlers;

export type UnsortedIntakeComposition = {
  readonly registry: Registry;
  readonly customWorkflowHandlers: UnsortedIntakeWorkflowHandlers;
  readonly mutationFieldExtractors: MutationFieldExtractors;
};
export type UnsortedComposition = UnsortedIntakeComposition;

export function composeUnsortedIntake(
  registry: Registry,
  transport: ExecutorTransport,
  options?: UnsortedIntakeHandlerOptions,
  overlayInput: unknown = unsortedIntakeOverlayProjection,
): UnsortedIntakeComposition {
  const composedRegistry = composeUnsortedIntakeRegistry(registry, overlayInput);
  return Object.freeze({
    registry: composedRegistry,
    customWorkflowHandlers: createUnsortedIntakeWorkflowHandlers(
      transport,
      options,
      composedRegistry,
    ),
    mutationFieldExtractors: unsortedMutationFieldExtractors,
  });
}

export const composeUnsorted = composeUnsortedIntake;
export const composeUnsortedIntakeOperations = composeUnsortedIntake;
export const composeUnsortedOperations = composeUnsortedIntake;
