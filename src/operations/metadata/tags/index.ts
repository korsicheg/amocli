import {
  OperationIdSchema,
  RetryPolicySchema,
  operationIdentityFromId,
  type OperationId,
  type RetryPolicy,
} from '../../../contracts/index.js';
import type { AccountId } from '../../../contracts/account.js';
import { JsonValueSchema } from '../../../contracts/request.js';
import {
  ERROR_CODES,
  errorResult,
  successResult,
  type NormalizedError,
  type ResultEnvelope,
} from '../../../contracts/result.js';
import {
  errorCodeFromUnknown,
  executorError,
  transportResultError,
} from '../../../executor/errors.js';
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
  TAGS_BATCH_MAX,
  TAGS_COLLECTION_MAX,
  TAGS_MAX_REQUEST_ID_LENGTH,
  TAGS_MAX_STRING_LENGTH,
  tagColorSchema,
  tagCreateBodySchema,
  tagEntityTypeSchema,
  tagEntityTypes,
  tagFilterSchema,
  tagIdSchema,
  tagLimitSchema,
  tagNameSchema,
  tagPageSchema,
  tagsCreateId,
  tagsListId,
  tagsOverlayProjection,
} from './overlay.js';

export {
  TAGS_BATCH_MAX,
  TAGS_COLLECTION_MAX,
  TAGS_MAX_REQUEST_ID_LENGTH,
  TAGS_MAX_STRING_LENGTH,
  TAGS_PATH,
  Tags_create,
  Tags_list,
  tagColorSchema,
  tagColors,
  tagCreateBodySchema,
  tagCreateId,
  tagCreateItemSchema,
  tagEntityTypeSchema,
  tagEntityTypes,
  tagFilterSchema,
  tagIdSchema,
  tagLimitSchema,
  tagListId,
  tagNameSchema,
  tagPageSchema,
  tagRequestIdSchema,
  tagsCreateId,
  tagsListId,
  tagsOperationIds,
  tagsOverlayOperations,
  tagsOverlayProjection,
} from './overlay.js';

const JSON_MEDIA_TYPE = 'application/json';
const GENERATED_REQUEST_ID_PREFIX = 'amocli-t14e-';
const MAX_SAFE_ID = Number.MAX_SAFE_INTEGER;

const responseRequestIdSchema: JsonSchema = {
  type: 'string',
  minLength: 1,
  maxLength: TAGS_MAX_REQUEST_ID_LENGTH,
};
const responseLinksSchema: JsonSchema = {
  type: 'object',
  maxProperties: 64,
  additionalProperties: true,
};

function objectSchema(
  properties: Readonly<Record<string, JsonSchema>>,
  required: readonly string[] = [],
  additionalProperties = false,
): JsonSchema {
  return { type: 'object', properties, required, additionalProperties };
}

function arraySchema(item: JsonSchema, minItems = 0, maxItems = TAGS_COLLECTION_MAX): JsonSchema {
  return { type: 'array', items: item, minItems, maxItems };
}

function nullable(schema: JsonSchema): JsonSchema {
  return { anyOf: [schema, { type: 'null' }] };
}

function jsonBody(schema: JsonSchema): RegistryRequestBody {
  return {
    required: true,
    mediaType: JSON_MEDIA_TYPE,
    schema,
    rawBodyUnwrapped: false,
  };
}

function inputSchema(
  properties: Readonly<Record<string, JsonSchema>>,
  required: readonly string[] = [],
): JsonSchema {
  return objectSchema(properties, required);
}

const tagResponseProperties: Readonly<Record<string, JsonSchema>> = {
  color: nullable(tagColorSchema),
  id: tagIdSchema,
  name: tagNameSchema,
};
const tagResponseItemSchema = objectSchema(tagResponseProperties, ['id', 'name']);
const tagCreateResultSchema = objectSchema(
  {
    color: nullable(tagColorSchema),
    id: tagIdSchema,
    name: tagNameSchema,
    request_id: responseRequestIdSchema,
  },
  ['id'],
);
export const tagsListResponseSchema = objectSchema(
  {
    _embedded: objectSchema({ tags: arraySchema(tagResponseItemSchema) }, ['tags'], true),
    _links: responseLinksSchema,
    _page: nullable(tagPageSchema),
  },
  ['_embedded'],
  true,
);
export const tagsCreateResponseSchema = objectSchema(
  {
    _embedded: objectSchema(
      { tags: arraySchema(tagCreateResultSchema, 1, TAGS_BATCH_MAX) },
      ['tags'],
      true,
    ),
    _links: responseLinksSchema,
  },
  ['_embedded'],
  true,
);

export const tagsListResponseProjection: RegistryResponseProjection = {
  mediaType: JSON_MEDIA_TYPE,
  schema: tagsListResponseSchema,
};
export const tagsCreateResponseProjection: RegistryResponseProjection = {
  mediaType: JSON_MEDIA_TYPE,
  schema: tagsCreateResponseSchema,
};
export const tagsListResponseSchemaProjection = tagsListResponseSchema;
export const tagsCreateResponseSchemaProjection = tagsCreateResponseSchema;
export const tagResponseSchema = tagResponseItemSchema;
export const tagsResponseSchema = tagsListResponseSchema;
export const tagListResponseSchema = tagsListResponseSchema;
export const tagCreateResponseSchema = tagsCreateResponseSchema;

export type TagOperationDefinition = {
  readonly id: OperationId;
  readonly request: {
    readonly parameters: readonly RegistryParameter[];
    readonly body: RegistryRequestBody | null;
    readonly inputSchema: JsonSchema;
  };
  readonly response: RegistryResponseProjection;
};
export type TagsOperationDefinition = TagOperationDefinition;
export type TagResponseValidator = (value: unknown) => ValidationResult;
export type TagWorkflowHandlers = Readonly<Record<string, CustomWorkflowHandler>>;
export type TagsWorkflowHandlers = TagWorkflowHandlers;
export type TagHandlerOptions = Record<never, never>;
export type TagsHandlerOptions = TagHandlerOptions;

const definitions: readonly TagOperationDefinition[] = [
  {
    id: tagsListId,
    request: {
      parameters: [
        {
          name: 'entity_type',
          location: 'path',
          required: true,
          repeated: false,
          nullable: false,
          schema: tagEntityTypeSchema,
        },
        {
          name: 'page',
          location: 'query',
          required: false,
          repeated: false,
          nullable: false,
          schema: tagPageSchema,
        },
        {
          name: 'limit',
          location: 'query',
          required: false,
          repeated: false,
          nullable: false,
          schema: tagLimitSchema,
        },
        {
          name: 'query',
          location: 'query',
          required: false,
          repeated: false,
          nullable: false,
          schema: { type: 'string', minLength: 1, maxLength: TAGS_MAX_STRING_LENGTH },
        },
        {
          name: 'filter',
          location: 'query',
          required: false,
          repeated: false,
          nullable: false,
          schema: tagFilterSchema,
        },
      ],
      body: null,
      inputSchema: inputSchema(
        {
          entity_type: tagEntityTypeSchema,
          filter: tagFilterSchema,
          limit: tagLimitSchema,
          page: tagPageSchema,
          query: { type: 'string', minLength: 1, maxLength: TAGS_MAX_STRING_LENGTH },
        },
        ['entity_type'],
      ),
    },
    response: tagsListResponseProjection,
  },
  {
    id: tagsCreateId,
    request: {
      parameters: [
        {
          name: 'entity_type',
          location: 'path',
          required: true,
          repeated: false,
          nullable: false,
          schema: tagEntityTypeSchema,
        },
      ],
      body: jsonBody(tagCreateBodySchema),
      inputSchema: inputSchema({ body: tagCreateBodySchema, entity_type: tagEntityTypeSchema }, [
        'body',
        'entity_type',
      ]),
    },
    response: tagsCreateResponseProjection,
  },
];

function keyed<T extends { readonly id: string }>(
  items: readonly T[],
): Readonly<Record<string, T>> {
  const result: Record<string, T> = {};
  for (const item of items) result[item.id] = item;
  return Object.freeze(result);
}

function definitionsForOverlay(overlay: NormalizedOverlay): readonly TagOperationDefinition[] {
  const expected = [tagsListId, tagsCreateId].sort();
  const actual = Object.keys(overlay.operations).sort();
  if (expected.length !== actual.length || expected.some((id, index) => id !== actual[index])) {
    throw new Error('tags overlay must contain exactly the two operations');
  }
  if (overlay.operations[tagsListId]?.rawBody !== false) {
    throw new Error('tags list overlay RAW_BODY projection is invalid');
  }
  const create = overlay.operations[tagsCreateId];
  if (create?.rawBody !== false || create.requestBodySchema === undefined) {
    throw new Error('tags create overlay request body projection is invalid');
  }
  return [
    definitions[0]!,
    {
      ...definitions[1]!,
      request: {
        ...definitions[1]!.request,
        body: jsonBody(create.requestBodySchema),
        inputSchema: inputSchema(
          { body: create.requestBodySchema, entity_type: tagEntityTypeSchema },
          ['body', 'entity_type'],
        ),
      },
    },
  ];
}

export function normalizeTagsOverlay(input: unknown = tagsOverlayProjection): NormalizedOverlay {
  const normalized = normalizeOverlay(input, 't14e-tags');
  definitionsForOverlay(normalized);
  return normalized;
}

export const normalizeTagOverlay = normalizeTagsOverlay;

const defaultOverlay = normalizeTagsOverlay();
const effectiveDefinitions = definitionsForOverlay(defaultOverlay);

export const tagOperationDefinitions = keyed(effectiveDefinitions);
export const tagsOperationDefinitions = tagOperationDefinitions;
export const tagListOperationId = tagsListId;
export const tagCreateOperationId = tagsCreateId;
export const tagsListOperationId = tagsListId;
export const tagsCreateOperationId = tagsCreateId;
export const tagMutationOperationDefinitions = tagOperationDefinitions;
export const tagsMutationOperationDefinitions = tagsOperationDefinitions;

export const tagArgumentSchemas = Object.freeze(
  Object.fromEntries(
    effectiveDefinitions.map((definition) => [definition.id, definition.request.inputSchema]),
  ),
) as Readonly<Record<string, JsonSchema>>;
export const tagsArgumentSchemas = tagArgumentSchemas;

export const tagResponseValidators = Object.freeze(
  Object.fromEntries(
    effectiveDefinitions.map((definition) => [
      definition.id,
      (value: unknown) => validateJsonValue(value, definition.response.schema),
    ]),
  ),
) as Readonly<Record<string, TagResponseValidator>>;
export const tagsResponseValidators = tagResponseValidators;

export function tagOperationDefinition(operationId: unknown): TagOperationDefinition {
  const parsed = OperationIdSchema.safeParse(operationId);
  if (!parsed.success) throw new TypeError('tags operation ID is invalid');
  const definition = tagOperationDefinitions[parsed.data];
  if (definition === undefined)
    throw new TypeError(`tags operation is not defined: ${parsed.data}`);
  return definition;
}

export const tagsOperationDefinition = tagOperationDefinition;

function expectedRisk(operationId: OperationId): {
  readonly method: 'GET' | 'POST';
  readonly effect: 'read' | 'create-or-action';
  readonly confirmation: 'never' | 'conditional';
  readonly level: 'low' | 'medium';
  readonly reversible: boolean;
  readonly blastRadius: 'single' | 'batch-or-account';
  readonly externalEffect: 'none' | 'internal-crm-change';
} {
  if (operationId === tagsListId) {
    return {
      method: 'GET',
      effect: 'read',
      confirmation: 'never',
      level: 'low',
      reversible: true,
      blastRadius: 'single',
      externalEffect: 'none',
    };
  }
  return {
    method: 'POST',
    effect: 'create-or-action',
    confirmation: 'conditional',
    level: 'medium',
    reversible: true,
    blastRadius: 'batch-or-account',
    externalEffect: 'internal-crm-change',
  };
}

export function composeTagOperation(
  operation: RegistryOperation,
  definition: TagOperationDefinition,
): RegistryOperation {
  if (operation.metadata.id !== definition.id) {
    throw new Error(`tags operation definition does not match ${definition.id}`);
  }
  const identity = operationIdentityFromId(definition.id);
  const risk = expectedRisk(definition.id);
  if (
    identity.product !== 'amocrm' ||
    identity.service !== 'crm' ||
    identity.method !== risk.method ||
    operation.metadata.family !== 'tags' ||
    operation.metadata.path !== identity.path ||
    operation.metadata.method !== risk.method ||
    operation.metadata.risk.effect !== risk.effect ||
    operation.metadata.risk.confirmation !== risk.confirmation ||
    operation.metadata.risk.level !== risk.level ||
    operation.metadata.risk.reversible !== risk.reversible ||
    operation.metadata.risk.blastRadius !== risk.blastRadius ||
    operation.metadata.risk.externalEffect !== risk.externalEffect
  ) {
    throw new Error(`tags operation risk or path is not owned: ${definition.id}`);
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

export const composeTagsOperation = composeTagOperation;

export function composeTagsRegistry(
  registry: Registry,
  overlayInput: unknown = tagsOverlayProjection,
): Registry {
  const overlay = normalizeTagsOverlay(overlayInput);
  const operations: Record<string, RegistryOperation> = { ...registry.operations };
  for (const definition of definitionsForOverlay(overlay)) {
    const operation = operations[definition.id];
    if (operation === undefined) throw new Error(`tags operation is missing: ${definition.id}`);
    operations[definition.id] = composeTagOperation(operation, definition);
  }
  return { ...registry, operations };
}

export const composeTagRegistry = composeTagsRegistry;

export const tagsMutationFieldExtractors: Readonly<Record<string, MutationFieldExtractor>> =
  Object.freeze({ [tagsCreateId]: collectBodyMutatedFieldPaths });
export const tagMutationFieldExtractors = tagsMutationFieldExtractors;
export const mutationFieldExtractors: MutationFieldExtractors = tagsMutationFieldExtractors;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function assertArguments(value: unknown, schema: JsonSchema): Record<string, unknown> {
  if (!validateJsonValue(value, schema).success || !isRecord(value)) {
    throw new TypeError('tags arguments are invalid');
  }
  return value;
}

function assertEntityType(value: unknown): string {
  if (
    typeof value !== 'string' ||
    !tagEntityTypes.includes(value as (typeof tagEntityTypes)[number])
  ) {
    throw new TypeError('tags entity_type is invalid');
  }
  return value;
}

function scalarQueryValue(value: unknown, name: string): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value === 'boolean') return String(value);
  throw new TypeError(`tags query parameter ${name} must be scalar`);
}

function appendDeepQuery(query: URLSearchParams, name: string, value: unknown): void {
  if (Array.isArray(value)) {
    for (const item of value) appendDeepQuery(query, name, item);
    return;
  }
  if (isRecord(value)) {
    for (const key of Object.keys(value).sort())
      appendDeepQuery(query, `${name}[${key}]`, value[key]);
    return;
  }
  if (value === null) {
    query.append(name, '');
    return;
  }
  query.append(name, scalarQueryValue(value, name));
}

function compilePath(definition: TagOperationDefinition, args: Record<string, unknown>): string {
  let path = operationIdentityFromId(definition.id).path;
  for (const parameter of definition.request.parameters) {
    if (parameter.location !== 'path') continue;
    if (!Object.hasOwn(args, parameter.name) || args[parameter.name] === undefined) {
      throw new TypeError(`tags path parameter ${parameter.name} is missing`);
    }
    const value =
      parameter.name === 'entity_type'
        ? assertEntityType(args[parameter.name])
        : args[parameter.name];
    path = path.replaceAll(`{${parameter.name}}`, encodeURIComponent(String(value)));
  }
  if (path.includes('{') || path.includes('}'))
    throw new TypeError('tags operation path is unresolved');
  return path;
}

function serializeBody(value: unknown): string {
  try {
    const serialized = JSON.stringify(value);
    if (serialized === undefined) throw new Error('undefined');
    return serialized;
  } catch {
    throw new TypeError('tags request body cannot be serialized');
  }
}

export type TagResponseCorrelation = {
  readonly responseKey: 'tags';
  readonly responseShape: 'collection';
  readonly count: number;
  readonly requestIds: readonly string[];
};

function generatedRequestId(position: number): string {
  return `${GENERATED_REQUEST_ID_PREFIX}${position + 1}`;
}

function normalizeCreateArguments(
  definition: TagOperationDefinition,
  argumentsValue: unknown,
  schema: JsonSchema,
): { readonly arguments: Record<string, unknown>; readonly correlation: TagResponseCorrelation } {
  const args = assertArguments(argumentsValue, schema);
  if (definition.id !== tagsCreateId)
    return {
      arguments: args,
      correlation: { responseKey: 'tags', responseShape: 'collection', count: 0, requestIds: [] },
    };
  const body = args['body'];
  if (!Array.isArray(body)) throw new TypeError('tags create body must be a root array');
  const seen = new Set<string>();
  const requestIds: string[] = [];
  const normalizedBody = body.map((item, index) => {
    if (!isRecord(item)) throw new TypeError('tags create item is invalid');
    const requestId = item['request_id'] ?? generatedRequestId(index);
    if (
      typeof requestId !== 'string' ||
      requestId.length === 0 ||
      requestId.length > TAGS_MAX_REQUEST_ID_LENGTH ||
      seen.has(requestId)
    ) {
      throw new TypeError('tags request_id values must be unique and valid');
    }
    seen.add(requestId);
    requestIds.push(requestId);
    return { ...item, request_id: requestId };
  });
  return {
    arguments: { ...args, body: normalizedBody },
    correlation: {
      responseKey: 'tags',
      responseShape: 'collection',
      count: normalizedBody.length,
      requestIds,
    },
  };
}

export const tagsReadRetryPolicy: RetryPolicy = Object.freeze(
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
export const tagReadRetryPolicy = tagsReadRetryPolicy;

export function compileTagsRequest(
  operationId: unknown,
  argumentsValue: unknown,
  accountId: AccountId,
  signal: AbortSignal,
  composedOperation?: RegistryOperation,
): TransportRequest {
  const definition = tagOperationDefinition(operationId);
  const inputSchema = composedOperation?.request.inputSchema ?? definition.request.inputSchema;
  const args =
    definition.id === tagsCreateId
      ? normalizeCreateArguments(definition, argumentsValue, inputSchema).arguments
      : assertArguments(argumentsValue, inputSchema);
  const requestBody = composedOperation?.request.body ?? definition.request.body;
  const body = requestBody === null ? undefined : serializeBody(args['body']);
  const query = new URLSearchParams();
  for (const parameter of definition.request.parameters) {
    if (parameter.location !== 'query') continue;
    const value = args[parameter.name];
    if (value === undefined) continue;
    if (parameter.name === 'filter') appendDeepQuery(query, parameter.name, value);
    else query.append(parameter.name, scalarQueryValue(value, parameter.name));
  }
  const identity = operationIdentityFromId(definition.id);
  return {
    accountId,
    method: identity.method as 'GET' | 'POST',
    path: compilePath(definition, args),
    effect:
      composedOperation?.metadata.risk.effect ??
      (identity.method === 'GET' ? 'read' : 'create-or-action'),
    operationId: definition.id,
    signal,
    headers: {
      accept: composedOperation?.response?.mediaType ?? definition.response.mediaType,
      ...(body === undefined ? {} : { 'content-type': requestBody?.mediaType ?? JSON_MEDIA_TYPE }),
    },
    ...(body === undefined ? {} : { body }),
    ...(query.size === 0 ? {} : { query }),
    ...(identity.method === 'GET' ? { retryPolicy: tagsReadRetryPolicy } : {}),
  };
}

export const compileTagRequest = compileTagsRequest;

function jsonMediaType(mediaType: string | null | undefined): boolean {
  if (mediaType === null || mediaType === undefined) return false;
  const value = mediaType.toLowerCase().split(';', 1)[0] ?? '';
  return value === JSON_MEDIA_TYPE || value.endsWith('+json');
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

function readTransportFailure(error: unknown): NormalizedError {
  const rawStatus =
    error instanceof Error ? (error as Error & { status?: unknown }).status : undefined;
  const status =
    typeof rawStatus === 'number' && rawStatus >= 0 && rawStatus <= 599 ? rawStatus : undefined;
  const code = errorCodeFromUnknown(error);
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

function tagResponseItems(value: unknown): readonly Record<string, unknown>[] {
  if (!isRecord(value)) return [];
  const embedded = value['_embedded'];
  if (!isRecord(embedded) || !Array.isArray(embedded['tags'])) return [];
  return embedded['tags'].filter(isRecord);
}

function assertExactSet<T>(actual: readonly T[], expected: readonly T[], label: string): void {
  if (new Set(expected).size !== expected.length)
    throw new Error(`${label} expected values are not unique`);
  if (new Set(actual).size !== actual.length)
    throw new Error(`${label} response values are not unique`);
  const expectedSet = new Set(expected);
  if (actual.length !== expected.length || actual.some((value) => !expectedSet.has(value)))
    throw new Error(`${label} do not match the request`);
}

function assertResponseCorrelation(
  value: unknown,
  correlation: TagResponseCorrelation | undefined,
): void {
  if (correlation === undefined) return;
  const items = tagResponseItems(value);
  if (items.length !== correlation.count)
    throw new Error('tags response count does not match the request');
  const responseIds = items.map((item) => item['id']);
  if (
    responseIds.some(
      (id) => typeof id !== 'number' || !Number.isSafeInteger(id) || id < 1 || id > MAX_SAFE_ID,
    )
  ) {
    throw new Error('tags response ID is invalid');
  }
  if (new Set(responseIds).size !== responseIds.length)
    throw new Error('tags response IDs are not unique');
  const responseRequestIds = items.map((item) => item['request_id']);
  if (
    responseRequestIds.some(
      (requestId) =>
        typeof requestId !== 'string' ||
        requestId.length === 0 ||
        requestId.length > TAGS_MAX_REQUEST_ID_LENGTH,
    )
  ) {
    throw new Error('tags response request ID is missing');
  }
  assertExactSet(
    responseRequestIds as string[],
    correlation.requestIds,
    'tags response request IDs',
  );
}

export function parseTagsResponse(
  operationId: unknown,
  response: BoundedHttpResponse,
  correlation?: TagResponseCorrelation,
): ResultEnvelope {
  const definition = tagOperationDefinition(operationId);
  const identity = operationIdentityFromId(definition.id);
  const read = identity.method === 'GET';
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
  const validator = tagResponseValidators[definition.id];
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
  try {
    assertResponseCorrelation(value, correlation);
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

export const parseTagResponse = parseTagsResponse;

export function createTagsWorkflowHandlers(
  transport: ExecutorTransport,
  _options?: TagHandlerOptions,
  composedRegistry?: Registry,
): TagsWorkflowHandlers {
  const handlers: Record<string, CustomWorkflowHandler> = {};
  for (const baseDefinition of effectiveDefinitions) {
    handlers[baseDefinition.id] = async ({
      arguments: argumentsValue,
      accountId,
      signal,
      observer,
    }) => {
      const composedOperation = composedRegistry?.operations[baseDefinition.id];
      const inputSchema =
        composedOperation?.request.inputSchema ?? baseDefinition.request.inputSchema;
      const normalized =
        baseDefinition.id === tagsCreateId
          ? normalizeCreateArguments(baseDefinition, argumentsValue, inputSchema)
          : { arguments: assertArguments(argumentsValue, inputSchema), correlation: undefined };
      const request = compileTagsRequest(
        baseDefinition.id,
        normalized.arguments,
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
        const upstream = await transport.request(request, transportObserver);
        return {
          result: parseTagsResponse(baseDefinition.id, upstream, normalized.correlation),
          dispatched,
        };
      } catch (error) {
        if (baseDefinition.id === tagsListId) {
          return {
            result: errorResult(baseDefinition.id, readTransportFailure(error)),
            dispatched,
          };
        }
        if (!dispatched) throw error;
        return {
          result: errorResult(
            baseDefinition.id,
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

export const createTagWorkflowHandlers = createTagsWorkflowHandlers;

export type TagsComposition = {
  readonly registry: Registry;
  readonly customWorkflowHandlers: TagsWorkflowHandlers;
  readonly mutationFieldExtractors: MutationFieldExtractors;
};
export type TagComposition = TagsComposition;

export function composeTags(
  registry: Registry,
  transport: ExecutorTransport,
  options?: TagHandlerOptions,
  overlayInput: unknown = tagsOverlayProjection,
): TagsComposition {
  const composedRegistry = composeTagsRegistry(registry, overlayInput);
  return Object.freeze({
    registry: composedRegistry,
    customWorkflowHandlers: createTagsWorkflowHandlers(transport, options, composedRegistry),
    mutationFieldExtractors: tagsMutationFieldExtractors,
  });
}

export const composeTag = composeTags;
export const composeTagsOperations = composeTags;
export const tagsNormalizedOverlay = defaultOverlay;
