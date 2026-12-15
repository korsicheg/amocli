import {
  OperationIdSchema,
  operationIdentityFromId,
  RetryPolicySchema,
  type OperationId,
  type RetryPolicy,
} from '../../../../contracts/index.js';
import type { AccountId } from '../../../../contracts/account.js';
import { JsonValueSchema } from '../../../../contracts/request.js';
import {
  ERROR_CODES,
  errorResult,
  successResult,
  type NormalizedError,
  type ResultEnvelope,
} from '../../../../contracts/result.js';
import {
  errorCodeFromUnknown,
  executorError,
  ExecutorValidationError,
  transportResultError,
} from '../../../../executor/errors.js';
import {
  extractMutatedFieldPaths,
  normalizeMutatedFieldPaths,
} from '../../../../executor/mutated-fields.js';
import type {
  CustomWorkflowHandler,
  ExecutorTransport,
  MutationFieldExtractor,
  MutationFieldExtractors,
} from '../../../../executor/types.js';
import { normalizeOverlay, type NormalizedOverlay } from '../../../../registry/overlay.js';
import type {
  JsonSchema,
  Registry,
  RegistryOperation,
  RegistryParameter,
  RegistryRequestBody,
  RegistryResponseProjection,
  ValidationResult,
} from '../../../../registry/types.js';
import { validateJsonValue } from '../../../../registry/validator.js';
import type { BoundedHttpResponse, TransportRequest } from '../../../../transport/client.js';
import {
  entityNotesByParentCreateId,
  entityNotesByParentGetByParentIdId,
  entityNotesByParentListId,
  entityNotesByParentOperationIds,
  entityNotesByParentOverlayOperations,
  entityNotesByParentUpdateByParentIdId,
  entityNotesByParentUpdateId,
  noteByParentOverlayProjection,
  noteCreateBodySchema,
  noteCreateItemSchema,
  noteTypeKeys,
  noteUpdateBodySchema,
  noteUpdateByIdBodySchema,
  noteUpdateItemSchema,
} from './overlay.js';

export {
  entityNotesByParentCreateId,
  entityNotesByParentGetByParentIdId,
  entityNotesByParentListId,
  entityNotesByParentOperationIds,
  entityNotesByParentUpdateByParentIdId,
  entityNotesByParentUpdateId,
  noteByParentOverlayProjection,
  noteTypeKeys,
};

export const EntityNotesByParent_listByParent = entityNotesByParentListId;
export const EntityNotesByParent_getByParentId = entityNotesByParentGetByParentIdId;
export const EntityNotesByParent_updateByParent = entityNotesByParentUpdateId;
export const EntityNotesByParent_updateByParentId = entityNotesByParentUpdateByParentIdId;
export const EntityNotesByParent_createByParent = entityNotesByParentCreateId;
export const noteByParentOperationIds = entityNotesByParentOperationIds;

export const NOTES_BY_PARENT_BATCH_MAX = 50;
export const DEFAULT_NOTES_BY_PARENT_BATCH_MAX = NOTES_BY_PARENT_BATCH_MAX;
export const PROJECT_NOTES_BY_PARENT_BATCH_MAX = NOTES_BY_PARENT_BATCH_MAX;

const MAX_SAFE_ID = Number.MAX_SAFE_INTEGER;
const MAX_FILTER_IDS = 50;
const JSON_MEDIA_TYPE = 'application/json';
const PARENT_ENTITY_TYPES = ['leads', 'contacts', 'companies', 'customers'] as const;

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
  maximum: MAX_SAFE_ID,
};

const limitSchema: JsonSchema = {
  type: 'integer',
  format: 'int32',
  minimum: 1,
  maximum: 250,
};

const entityTypeSchema: JsonSchema = { type: 'string', enum: [...PARENT_ENTITY_TYPES] };
const withSchema: JsonSchema = { type: 'string', enum: ['is_pinned'] };
const directionSchema: JsonSchema = { type: 'string', enum: ['asc', 'desc'] };
const noteOrderSchema = objectSchema({ id: directionSchema, updated_at: directionSchema });

function nullable(schema: JsonSchema): JsonSchema {
  return { anyOf: [schema, { type: 'null' }] };
}

function objectSchema(
  properties: Readonly<Record<string, JsonSchema>>,
  required: readonly string[] = [],
  additionalProperties = false,
): JsonSchema {
  return { type: 'object', properties, required, additionalProperties };
}

function arraySchema(item: JsonSchema, minItems = 1, maxItems?: number): JsonSchema {
  return {
    type: 'array',
    items: item,
    minItems,
    ...(maxItems === undefined ? {} : { maxItems }),
  };
}

function scalarOrArray(item: JsonSchema, maxItems = MAX_FILTER_IDS): JsonSchema {
  return { anyOf: [item, arraySchema(item, 1, maxItems)] };
}

const dateRangeSchema: JsonSchema = objectSchema(
  { from: timestampSchema, to: timestampSchema },
  [],
  false,
);
const dateFilterSchema: JsonSchema = { anyOf: [timestampSchema, dateRangeSchema] };
const noteFilterSchema: JsonSchema = objectSchema(
  {
    id: scalarOrArray(positiveIdSchema),
    note_type: scalarOrArray({ type: 'string', minLength: 1 }),
    updated_at: dateFilterSchema,
  },
  [],
  false,
);

const pathEntityType: RegistryParameter = {
  name: 'entity_type',
  location: 'path',
  required: true,
  repeated: false,
  nullable: false,
  schema: entityTypeSchema,
};
const pathEntityId: RegistryParameter = {
  name: 'entity_id',
  location: 'path',
  required: true,
  repeated: false,
  nullable: false,
  schema: positiveIdSchema,
};
const pathNoteId: RegistryParameter = {
  name: 'note_id',
  location: 'path',
  required: true,
  repeated: false,
  nullable: false,
  schema: positiveIdSchema,
};

const noteResponseProperties: Readonly<Record<string, JsonSchema>> = {
  id: positiveIdSchema,
  entity_id: nullable(positiveIdSchema),
  note_type: nullable({ type: 'string', minLength: 1 }),
  responsible_user_id: nullable(nonNegativeIdSchema),
  group_id: nullable(nonNegativeIdSchema),
  created_by: nullable(nonNegativeIdSchema),
  updated_by: nullable(nonNegativeIdSchema),
  created_at: nullable(timestampSchema),
  updated_at: nullable(timestampSchema),
  account_id: nullable(positiveIdSchema),
  is_pinned: nullable({ type: 'boolean' }),
  is_need_to_trigger_digital_pipeline: nullable({ type: 'boolean' }),
  params: nullable({ type: 'object', additionalProperties: true }),
  _links: nullable({ type: 'object', additionalProperties: true }),
};

const noteResponseItemSchema: JsonSchema = objectSchema(noteResponseProperties, ['id'], true);
const noteListResponseSchema: JsonSchema = objectSchema(
  {
    _page: nullable(pageSchema),
    _links: nullable(objectSchema({}, [], true)),
    _embedded: nullable(
      objectSchema({ notes: nullable(arraySchema(noteResponseItemSchema, 0)) }, [], true),
    ),
  },
  [],
  true,
);
const noteEntityResponseSchema = noteResponseItemSchema;
const noteResponseRequestIdSchema: JsonSchema = {
  anyOf: [{ type: 'string', minLength: 1, maxLength: 128 }, { type: 'number' }, { type: 'null' }],
};

const noteMutationResultItemSchema: JsonSchema = objectSchema(
  {
    id: positiveIdSchema,
    entity_id: nullable(positiveIdSchema),
    request_id: noteResponseRequestIdSchema,
    updated_at: nullable(timestampSchema),
    _links: nullable(objectSchema({}, [], true)),
  },
  ['id'],
  true,
);
const noteMutationResponseSchema: JsonSchema = objectSchema(
  {
    _links: objectSchema({}, [], true),
    _embedded: objectSchema({ notes: arraySchema(noteMutationResultItemSchema, 0) }, [], true),
  },
  [],
  true,
);

export type NoteByParentQueryStyle = 'scalar' | 'deep-object';

export type NoteByParentOperationDefinition = {
  readonly id: OperationId;
  readonly request: {
    readonly parameters: readonly RegistryParameter[];
    readonly body: RegistryRequestBody | null;
    readonly inputSchema: JsonSchema;
    readonly queryStyle: NoteByParentQueryStyle;
  };
  readonly response: RegistryResponseProjection;
};

export type EntityNotesByParentOperationDefinition = NoteByParentOperationDefinition;
export type NoteByParentResponseValidator = (value: unknown) => ValidationResult;
export type NoteByParentCreateResponseCorrelation = {
  readonly count: number;
  readonly requestIds: readonly (string | undefined)[];
};
export type NoteByParentResponseCorrelation =
  readonly string[] | NoteByParentCreateResponseCorrelation;
export type NoteByParentWorkflowHandlers = Readonly<Record<string, CustomWorkflowHandler>>;
export type EntityNotesByParentWorkflowHandlers = NoteByParentWorkflowHandlers;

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

function jsonRequestBody(schema: JsonSchema): RegistryRequestBody {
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

function definitionBodySchema(overlay: NormalizedOverlay, operationId: OperationId): JsonSchema {
  const schema = overlay.operations[operationId]?.requestBodySchema;
  if (schema === undefined) {
    throw new Error(`note-by-parent overlay request body is missing: ${operationId}`);
  }
  return schema;
}

function definitionsForOverlay(
  overlay: NormalizedOverlay,
): readonly NoteByParentOperationDefinition[] {
  const updateBody = definitionBodySchema(overlay, entityNotesByParentUpdateId);
  const updateByIdBody = definitionBodySchema(overlay, entityNotesByParentUpdateByParentIdId);
  const createBody = definitionBodySchema(overlay, entityNotesByParentCreateId);
  return [
    {
      id: entityNotesByParentListId,
      request: {
        parameters: [
          pathEntityType,
          pathEntityId,
          {
            name: 'filter',
            location: 'query',
            required: false,
            repeated: false,
            nullable: false,
            schema: noteFilterSchema,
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
            schema: noteOrderSchema,
          },
          {
            name: 'page',
            location: 'query',
            required: false,
            repeated: false,
            nullable: false,
            schema: pageSchema,
          },
          {
            name: 'with',
            location: 'query',
            required: false,
            repeated: false,
            nullable: false,
            schema: withSchema,
          },
        ],
        body: null,
        inputSchema: inputSchema(
          {
            entity_type: entityTypeSchema,
            entity_id: positiveIdSchema,
            filter: noteFilterSchema,
            limit: limitSchema,
            order: noteOrderSchema,
            page: pageSchema,
            with: withSchema,
          },
          ['entity_id', 'entity_type'],
        ),
        queryStyle: 'deep-object',
      },
      response: { mediaType: JSON_MEDIA_TYPE, schema: noteListResponseSchema },
    },
    {
      id: entityNotesByParentGetByParentIdId,
      request: {
        parameters: [
          pathEntityType,
          pathEntityId,
          pathNoteId,
          {
            name: 'with',
            location: 'query',
            required: false,
            repeated: false,
            nullable: false,
            schema: withSchema,
          },
        ],
        body: null,
        inputSchema: inputSchema(
          {
            entity_type: entityTypeSchema,
            entity_id: positiveIdSchema,
            note_id: positiveIdSchema,
            with: withSchema,
          },
          ['entity_id', 'entity_type', 'note_id'],
        ),
        queryStyle: 'scalar',
      },
      response: { mediaType: JSON_MEDIA_TYPE, schema: noteEntityResponseSchema },
    },
    {
      id: entityNotesByParentUpdateId,
      request: {
        parameters: [pathEntityType, pathEntityId],
        body: jsonRequestBody(updateBody),
        inputSchema: inputSchema(
          { entity_type: entityTypeSchema, entity_id: positiveIdSchema, body: updateBody },
          ['body', 'entity_id', 'entity_type'],
        ),
        queryStyle: 'scalar',
      },
      response: { mediaType: JSON_MEDIA_TYPE, schema: noteMutationResponseSchema },
    },
    {
      id: entityNotesByParentUpdateByParentIdId,
      request: {
        parameters: [pathEntityType, pathEntityId, pathNoteId],
        body: jsonRequestBody(updateByIdBody),
        inputSchema: inputSchema(
          {
            entity_type: entityTypeSchema,
            entity_id: positiveIdSchema,
            note_id: positiveIdSchema,
            body: updateByIdBody,
          },
          ['body', 'entity_id', 'entity_type', 'note_id'],
        ),
        queryStyle: 'scalar',
      },
      response: { mediaType: JSON_MEDIA_TYPE, schema: noteMutationResponseSchema },
    },
    {
      id: entityNotesByParentCreateId,
      request: {
        parameters: [pathEntityType, pathEntityId],
        body: jsonRequestBody(createBody),
        inputSchema: inputSchema(
          { entity_type: entityTypeSchema, entity_id: positiveIdSchema, body: createBody },
          ['body', 'entity_id', 'entity_type'],
        ),
        queryStyle: 'scalar',
      },
      response: { mediaType: JSON_MEDIA_TYPE, schema: noteMutationResponseSchema },
    },
  ];
}

export function normalizeNoteByParentOverlay(
  input: unknown = noteByParentOverlayProjection,
): NormalizedOverlay {
  const normalized = normalizeOverlay(input, 't13c-notes-by-parent');
  const expected = Object.keys(entityNotesByParentOverlayOperations).sort();
  const actual = Object.keys(normalized.operations).sort();
  if (expected.length !== actual.length || expected.some((id, index) => id !== actual[index])) {
    throw new Error('note-by-parent overlay must contain exactly the three mutation operations');
  }
  for (const operationId of expected) {
    const operation = normalized.operations[operationId];
    if (operation?.rawBody !== false || operation.requestBodySchema === undefined) {
      throw new Error(`note-by-parent overlay body projection is missing: ${operationId}`);
    }
  }
  return normalized;
}

export const normalizeEntityNotesByParentOverlay = normalizeNoteByParentOverlay;

const defaultOverlay = normalizeNoteByParentOverlay();
const definitions = definitionsForOverlay(defaultOverlay);

function keyed<T extends { readonly id: string }>(
  items: readonly T[],
): Readonly<Record<string, T>> {
  const result: Record<string, T> = {};
  for (const item of items) result[item.id] = item;
  return Object.freeze(result);
}

export const noteByParentOperationDefinitions = keyed(definitions);
export const entityNotesByParentOperationDefinitions = noteByParentOperationDefinitions;
export const noteOperationDefinitions = noteByParentOperationDefinitions;

const argumentSchemas: Record<string, JsonSchema> = {};
const responseValidators: Record<string, NoteByParentResponseValidator> = {};
for (const definition of definitions) {
  argumentSchemas[definition.id] = definition.request.inputSchema;
  responseValidators[definition.id] = (value) =>
    validateJsonValue(value, definition.response.schema);
}
export const noteByParentArgumentSchemas = Object.freeze(argumentSchemas);
export const entityNotesByParentArgumentSchemas = noteByParentArgumentSchemas;
export const noteByParentResponseValidators = Object.freeze(responseValidators);
export const entityNotesByParentResponseValidators = noteByParentResponseValidators;

export function noteByParentOperationDefinition(
  operationId: unknown,
): NoteByParentOperationDefinition {
  const parsed = OperationIdSchema.safeParse(operationId);
  if (!parsed.success) throw new TypeError('note-by-parent operation ID is invalid');
  const definition = noteByParentOperationDefinitions[parsed.data];
  if (definition === undefined)
    throw new TypeError(`note-by-parent operation is not defined: ${parsed.data}`);
  return definition;
}
export const entityNotesByParentOperationDefinition = noteByParentOperationDefinition;

function definitionForComposedOperation(
  definition: NoteByParentOperationDefinition,
  overlay: NormalizedOverlay,
): NoteByParentOperationDefinition {
  if (definition.request.body === null) return definition;
  const bodySchema = definitionBodySchema(overlay, definition.id);
  const properties: Record<string, JsonSchema> = { body: bodySchema };
  const required: string[] = ['body'];
  for (const parameter of definition.request.parameters) {
    if (parameter.location !== 'path') continue;
    properties[parameter.name] = parameter.schema;
    if (parameter.required) required.push(parameter.name);
  }
  return {
    ...definition,
    request: {
      ...definition.request,
      body: jsonRequestBody(bodySchema),
      inputSchema: inputSchema(properties, required.sort()),
    },
  };
}

export function composeNoteByParentOperation(
  operation: RegistryOperation,
  definition: NoteByParentOperationDefinition,
): RegistryOperation {
  if (operation.metadata.id !== definition.id)
    throw new Error(`note-by-parent definition does not match ${definition.id}`);
  const identity = operationIdentityFromId(definition.id);
  if (
    identity.product !== 'amocrm' ||
    identity.service !== 'crm' ||
    identity.path !== operation.metadata.path ||
    operation.metadata.family !== 'notes'
  ) {
    throw new Error(`note-by-parent operation is not owned by notes: ${definition.id}`);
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

export function composeNoteByParentRegistry(
  registry: Registry,
  overlayInput: unknown = noteByParentOverlayProjection,
): Registry {
  const overlay = normalizeNoteByParentOverlay(overlayInput);
  const operations: Record<string, RegistryOperation> = { ...registry.operations };
  for (const baseDefinition of definitions) {
    const definition = definitionForComposedOperation(baseDefinition, overlay);
    const operation = operations[definition.id];
    if (operation === undefined)
      throw new Error(`note-by-parent operation is missing: ${definition.id}`);
    operations[definition.id] = composeNoteByParentOperation(operation, definition);
  }
  return { ...registry, operations };
}
export const composeEntityNotesByParentRegistry = composeNoteByParentRegistry;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function assertArguments(value: unknown): Record<string, unknown> {
  if (!isRecord(value)) throw new ExecutorValidationError('note-by-parent arguments are invalid');
  return value;
}

function assertPositiveId(value: unknown, name: string): number {
  if (
    typeof value !== 'number' ||
    !Number.isSafeInteger(value) ||
    value < 1 ||
    value > MAX_SAFE_ID
  ) {
    throw new ExecutorValidationError(`${name} must be a positive safe integer`);
  }
  return value;
}

function assertEntityType(value: unknown): (typeof PARENT_ENTITY_TYPES)[number] {
  if (typeof value !== 'string' || !(PARENT_ENTITY_TYPES as readonly string[]).includes(value)) {
    throw new ExecutorValidationError('entity_type must be an allowed parent entity type');
  }
  return value as (typeof PARENT_ENTITY_TYPES)[number];
}

function scalarQueryValue(value: unknown, name: string): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value === 'boolean') return String(value);
  throw new ExecutorValidationError(`query parameter ${name} must be scalar`);
}

function appendDeepQuery(search: URLSearchParams, name: string, value: unknown): void {
  if (Array.isArray(value)) {
    for (const item of value) appendDeepQuery(search, `${name}[]`, item);
    return;
  }
  if (isRecord(value)) {
    for (const key of Object.keys(value).sort())
      appendDeepQuery(search, `${name}[${key}]`, value[key]);
    return;
  }
  if (value === null) {
    search.append(name, '');
    return;
  }
  search.append(name, scalarQueryValue(value, name));
}

function compilePath(
  definition: NoteByParentOperationDefinition,
  args: Record<string, unknown>,
): string {
  let path = operationIdentityFromId(definition.id).path;
  for (const parameter of definition.request.parameters) {
    if (parameter.location !== 'path') continue;
    const raw = args[parameter.name];
    if (raw === undefined)
      throw new ExecutorValidationError(`path parameter ${parameter.name} is missing`);
    const checked =
      parameter.name === 'entity_type'
        ? assertEntityType(raw)
        : assertPositiveId(raw, parameter.name);
    path = path.replaceAll(`{${parameter.name}}`, encodeURIComponent(String(checked)));
  }
  if (path.includes('{') || path.includes('}'))
    throw new ExecutorValidationError('note-by-parent path is unresolved');
  return path;
}

function requestBody(args: Record<string, unknown>): unknown {
  return args['body'];
}

function uniqueStrings(values: readonly string[], message: string): void {
  if (new Set(values).size !== values.length) throw new ExecutorValidationError(message);
}

function createResponseCorrelation(
  body: readonly unknown[],
): NoteByParentCreateResponseCorrelation {
  const requestIds = body.map((item) => {
    if (!isRecord(item)) throw new ExecutorValidationError('note create body items are invalid');
    const requestId = item['request_id'];
    return typeof requestId === 'string' ? requestId : undefined;
  });
  const explicitRequestIds = requestIds.filter(
    (requestId): requestId is string => requestId !== undefined,
  );
  uniqueStrings(explicitRequestIds, 'note request IDs must be unique within a batch');
  return { count: body.length, requestIds };
}

function normalizeMutationArguments(
  definition: NoteByParentOperationDefinition,
  value: unknown,
): {
  readonly arguments: Record<string, unknown>;
  readonly correlation: NoteByParentResponseCorrelation | undefined;
} {
  const validation = validateJsonValue(value, definition.request.inputSchema);
  if (!validation.success)
    throw new ExecutorValidationError('note-by-parent arguments are invalid');
  const args = assertArguments(value);
  const method = operationIdentityFromId(definition.id).method;
  if (method === 'POST') {
    const body = requestBody(args);
    if (!Array.isArray(body))
      throw new ExecutorValidationError('note create body must be an array');
    return {
      arguments: args,
      correlation: createResponseCorrelation(body),
    };
  }
  if (definition.id === entityNotesByParentUpdateId) {
    const body = requestBody(args);
    if (!Array.isArray(body))
      throw new ExecutorValidationError('note update body must be an array');
    const ids = body.filter(isRecord).map((item) => item['id']);
    if (ids.some((id) => typeof id !== 'number'))
      throw new ExecutorValidationError('note update IDs are invalid');
    uniqueStrings(
      ids.map((id) => String(id)),
      'note update IDs must be unique within a batch',
    );
    return { arguments: args, correlation: ids.map((id) => String(id)) };
  }
  if (definition.id === entityNotesByParentUpdateByParentIdId) {
    return { arguments: args, correlation: [String(args['note_id'])] };
  }
  return { arguments: args, correlation: undefined };
}

function serializeBody(value: unknown): string {
  try {
    const serialized = JSON.stringify(value);
    if (serialized === undefined) throw new Error('undefined');
    return serialized;
  } catch {
    throw new ExecutorValidationError('note-by-parent request body cannot be serialized');
  }
}

export function compileNoteByParentRequest(
  operationId: unknown,
  argumentsValue: unknown,
  accountId: AccountId,
  signal: AbortSignal,
  composedOperation?: RegistryOperation,
): TransportRequest {
  const baseDefinition = noteByParentOperationDefinition(operationId);
  const definition =
    composedOperation === undefined
      ? baseDefinition
      : {
          ...baseDefinition,
          request: {
            ...baseDefinition.request,
            inputSchema: composedOperation.request.inputSchema,
            body: composedOperation.request.body,
          },
          response: composedOperation.response ?? baseDefinition.response,
        };
  const identity = operationIdentityFromId(definition.id);
  const correlated =
    identity.method === 'GET'
      ? {
          arguments: (() => {
            const validation = validateJsonValue(argumentsValue, definition.request.inputSchema);
            if (!validation.success)
              throw new ExecutorValidationError('note-by-parent arguments are invalid');
            return assertArguments(argumentsValue);
          })(),
          correlation: undefined,
        }
      : normalizeMutationArguments(definition, argumentsValue);
  const args = correlated.arguments;
  const query = new URLSearchParams();
  for (const parameter of definition.request.parameters) {
    if (parameter.location !== 'query') continue;
    const value = args[parameter.name];
    if (value !== undefined) appendDeepQuery(query, parameter.name, value);
  }
  const body = definition.request.body === null ? undefined : serializeBody(args['body']);
  const method = identity.method;
  if (method !== 'GET' && method !== 'POST' && method !== 'PATCH')
    throw new ExecutorValidationError('note-by-parent method is not callable');
  return {
    accountId,
    method,
    path: compilePath(definition, args),
    effect: method === 'GET' ? 'read' : method === 'POST' ? 'create-or-action' : 'update',
    operationId: definition.id,
    signal,
    headers: {
      accept: definition.response.mediaType,
      ...(body === undefined
        ? {}
        : { 'content-type': definition.request.body?.mediaType ?? JSON_MEDIA_TYPE }),
    },
    ...(query.size === 0 ? {} : { query }),
    ...(body === undefined ? {} : { body }),
    ...(method === 'GET' ? { retryPolicy: readRetryPolicy } : {}),
  };
}

export const compileEntityNotesByParentRequest = compileNoteByParentRequest;

function jsonMediaType(mediaType: string | null | undefined): boolean {
  if (mediaType === null || mediaType === undefined) return false;
  const value = mediaType.toLowerCase().split(';', 1)[0] ?? '';
  return value === 'application/json' || value.endsWith('+json');
}

function responseError(response: BoundedHttpResponse, read: boolean): NormalizedError | undefined {
  if (response.status >= 200 && response.status < 300) return undefined;
  if (response.status === 400 || response.status === 422)
    return executorError(
      ERROR_CODES.VALIDATION_ERROR,
      'never',
      response.status,
      'upstream-validation',
    );
  if (response.status === 401 || response.status === 403)
    return executorError(
      ERROR_CODES.AUTHENTICATION_ERROR,
      'never',
      response.status,
      'upstream-authentication',
    );
  if (response.status === 402)
    return executorError(
      ERROR_CODES.FEATURE_UNAVAILABLE,
      'never',
      response.status,
      'upstream-feature-unavailable',
    );
  if (response.status === 408)
    return executorError(
      ERROR_CODES.TIMEOUT,
      read ? 'safe' : 'never',
      response.status,
      'upstream-timeout',
    );
  if (response.status === 429)
    return executorError(
      ERROR_CODES.THROTTLED,
      read ? 'safe' : 'never',
      response.status,
      'upstream-throttled',
    );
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

function responseNotes(value: unknown): readonly Record<string, unknown>[] {
  if (!isRecord(value)) return [];
  const embedded = value['_embedded'];
  if (!isRecord(embedded) || !Array.isArray(embedded['notes'])) return [];
  return embedded['notes'].filter(isRecord);
}

function isCreateResponseCorrelation(
  expected: NoteByParentResponseCorrelation,
): expected is NoteByParentCreateResponseCorrelation {
  return !Array.isArray(expected);
}

function responseRequestIdKey(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value === 'string') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  throw new Error('note response correlation is invalid');
}

function assertCreateResponseCorrelation(
  notes: readonly Record<string, unknown>[],
  expected: NoteByParentCreateResponseCorrelation,
): void {
  if (expected.count !== expected.requestIds.length || notes.length !== expected.count) {
    throw new Error('note response does not represent every submitted item');
  }

  const explicitRequestIds = expected.requestIds.filter(
    (requestId): requestId is string => requestId !== undefined,
  );
  uniqueStrings(explicitRequestIds, 'note request IDs must be unique within a batch');

  const seenResponseIds = new Set<string>();
  notes.forEach((note, index) => {
    const expectedRequestId = expected.requestIds[index];
    const actualRequestId = note['request_id'];
    const actualKey = responseRequestIdKey(actualRequestId);
    if (actualKey !== undefined) {
      if (seenResponseIds.has(actualKey)) {
        throw new Error('note response correlation is not unique');
      }
      seenResponseIds.add(actualKey);
    }

    if (expectedRequestId !== undefined) {
      if (typeof actualRequestId !== 'string' || actualRequestId !== expectedRequestId) {
        throw new Error('note response request IDs do not match submitted order');
      }
      return;
    }

    if (actualRequestId === undefined || actualRequestId === null) return;
    if (
      (typeof actualRequestId === 'number' &&
        Number.isSafeInteger(actualRequestId) &&
        actualRequestId === index) ||
      (typeof actualRequestId === 'string' && actualRequestId === String(index))
    ) {
      return;
    }
    throw new Error('note response ordinal correlation does not match submitted order');
  });
}

function assertLegacyResponseCorrelation(
  notes: readonly Record<string, unknown>[],
  expected: readonly string[],
  identity: 'request_id' | 'id',
): void {
  if (notes.length !== expected.length) {
    throw new Error('note response does not represent every submitted item');
  }
  const actual = notes.map((item) => item[identity]);
  if (actual.some((item) => typeof item !== 'number' && typeof item !== 'string')) {
    throw new Error('note response correlation is missing');
  }
  const actualStrings = actual.map((item) => String(item));
  uniqueStrings(actualStrings, 'note response correlation is not unique');
  if (expected.some((item, index) => actualStrings[index] !== item)) {
    throw new Error('note response correlation does not match submitted order');
  }
}

function assertResponseCorrelation(
  value: unknown,
  expected: NoteByParentResponseCorrelation | undefined,
  byRequestId: boolean,
): void {
  if (expected === undefined) return;
  const notes = responseNotes(value);
  if (byRequestId && isCreateResponseCorrelation(expected)) {
    assertCreateResponseCorrelation(notes, expected);
    return;
  }
  if (isCreateResponseCorrelation(expected)) {
    throw new Error('note response correlation is invalid for this operation');
  }
  assertLegacyResponseCorrelation(notes, expected, byRequestId ? 'request_id' : 'id');
}

export function parseNoteByParentResponse(
  operationId: unknown,
  response: BoundedHttpResponse,
  expectedCorrelation?: NoteByParentResponseCorrelation,
): ResultEnvelope {
  const definition = noteByParentOperationDefinition(operationId);
  const identity = operationIdentityFromId(definition.id);
  const error = responseError(response, identity.method === 'GET');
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
  const validator = noteByParentResponseValidators[definition.id];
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
    assertResponseCorrelation(
      value,
      expectedCorrelation,
      definition.id === entityNotesByParentCreateId,
    );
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
  if (!parsed.success)
    return errorResult(
      definition.id,
      executorError(
        ERROR_CODES.UPSTREAM_FAILURE,
        'never',
        response.status,
        'response-value-invalid',
      ),
    );
  return successResult(definition.id, parsed.data);
}

export const parseEntityNotesByParentResponse = parseNoteByParentResponse;

function validatedMaxBatchSize(value: number | undefined): number {
  const maximum = value ?? DEFAULT_NOTES_BY_PARENT_BATCH_MAX;
  if (
    !Number.isSafeInteger(maximum) ||
    maximum < 1 ||
    maximum > PROJECT_NOTES_BY_PARENT_BATCH_MAX
  ) {
    throw new TypeError(
      `note-by-parent batch max must be between 1 and ${PROJECT_NOTES_BY_PARENT_BATCH_MAX}`,
    );
  }
  return maximum;
}

export type NoteByParentHandlerOptions = { readonly maxBatchSize?: number };

export function createNoteByParentWorkflowHandlers(
  transport: ExecutorTransport,
  options?: NoteByParentHandlerOptions,
  composedRegistry?: Registry,
): NoteByParentWorkflowHandlers {
  const maximum = validatedMaxBatchSize(options?.maxBatchSize);
  const handlers: Record<string, CustomWorkflowHandler> = {};
  for (const baseDefinition of definitions) {
    handlers[baseDefinition.id] = async ({
      arguments: argumentsValue,
      accountId,
      signal,
      observer,
    }) => {
      const composedOperation = composedRegistry?.operations[baseDefinition.id];
      const definition =
        composedOperation === undefined
          ? baseDefinition
          : {
              ...baseDefinition,
              request: {
                ...baseDefinition.request,
                inputSchema: composedOperation.request.inputSchema,
                body: composedOperation.request.body,
              },
              response: composedOperation.response ?? baseDefinition.response,
            };
      const correlated = normalizeMutationArguments(definition, argumentsValue);
      const body = correlated.arguments['body'];
      if (Array.isArray(body) && body.length > maximum)
        throw new ExecutorValidationError(
          `note-by-parent batch contains more than ${maximum} items`,
        );
      const request = compileNoteByParentRequest(
        baseDefinition.id,
        correlated.arguments,
        accountId,
        signal,
        composedOperation,
      );
      let dispatched = false;
      const transportObserver = {
        onDispatch: () => {
          if (!dispatched) {
            dispatched = true;
            observer.onDispatch();
          }
        },
      };
      try {
        const response = await transport.request(request, transportObserver);
        return {
          result: parseNoteByParentResponse(baseDefinition.id, response, correlated.correlation),
          dispatched,
        };
      } catch (error) {
        if (operationIdentityFromId(baseDefinition.id).method === 'GET') {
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

export const createEntityNotesByParentWorkflowHandlers = createNoteByParentWorkflowHandlers;

const NOTE_CONTROL_FIELDS = new Set([
  'note_type',
  'request_id',
  'id',
  'entity_id',
  'created_by',
  'created_at',
  'updated_by',
  'updated_at',
  'responsible_user_id',
  'is_need_to_trigger_digital_pipeline',
]);

const WRITABLE_NOTE_PARAM_FIELDS = new Set([
  'text',
  'status',
  'uniq',
  'duration',
  'source',
  'link',
  'phone',
  'call_result',
  'call_status',
  'call_responsible',
  'service',
  'address',
  'latitude',
  'longitude',
  'version_uuid',
  'file_uuid',
  'file_name',
]);

export function extractNoteMutationFieldPaths(argumentsValue: unknown): readonly string[] {
  const args = isRecord(argumentsValue) ? argumentsValue : undefined;
  const body = args?.['body'];
  const items = Array.isArray(body) ? body : [body];
  const fields = new Set<string>();

  for (const item of items) {
    if (!isRecord(item)) continue;
    const params = item['params'];
    if (!isRecord(params)) continue;
    const writableParams = Object.fromEntries(
      Object.entries(params).filter(
        ([key]) => !NOTE_CONTROL_FIELDS.has(key) && WRITABLE_NOTE_PARAM_FIELDS.has(key),
      ),
    );
    if (Object.keys(writableParams).length === 0) continue;
    for (const path of extractMutatedFieldPaths({ body: { params: writableParams } })) {
      fields.add(path);
    }
  }

  return normalizeMutatedFieldPaths([...fields]);
}

export const collectNoteMutationFieldPaths = extractNoteMutationFieldPaths;

export const noteByParentMutationFieldExtractors: Readonly<Record<string, MutationFieldExtractor>> =
  Object.freeze({
    [entityNotesByParentUpdateId]: extractNoteMutationFieldPaths,
    [entityNotesByParentUpdateByParentIdId]: extractNoteMutationFieldPaths,
    [entityNotesByParentCreateId]: extractNoteMutationFieldPaths,
  });
export const entityNotesByParentMutationFieldExtractors = noteByParentMutationFieldExtractors;
export const mutationFieldExtractors: MutationFieldExtractors = noteByParentMutationFieldExtractors;

export type NoteByParentComposition = {
  readonly registry: Registry;
  readonly customWorkflowHandlers: NoteByParentWorkflowHandlers;
  readonly mutationFieldExtractors: MutationFieldExtractors;
};
export type EntityNotesByParentComposition = NoteByParentComposition;

export function composeNoteByParent(
  registry: Registry,
  transport: ExecutorTransport,
  options?: NoteByParentHandlerOptions,
  overlayInput: unknown = noteByParentOverlayProjection,
): NoteByParentComposition {
  const composedRegistry = composeNoteByParentRegistry(registry, overlayInput);
  return Object.freeze({
    registry: composedRegistry,
    customWorkflowHandlers: createNoteByParentWorkflowHandlers(
      transport,
      options,
      composedRegistry,
    ),
    mutationFieldExtractors: noteByParentMutationFieldExtractors,
  });
}

export const composeEntityNotesByParent = composeNoteByParent;
export const composeEntityNotesByParentOperations = composeNoteByParent;
export const noteByParentOverlayOperations = entityNotesByParentOverlayOperations;

export const noteByParentSchemas = Object.freeze({
  create: noteCreateBodySchema,
  createItem: noteCreateItemSchema,
  update: noteUpdateBodySchema,
  updateItem: noteUpdateItemSchema,
  updateById: noteUpdateByIdBodySchema,
});
