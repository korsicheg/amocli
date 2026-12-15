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
  EntityNotes_create,
  EntityNotes_getById,
  EntityNotes_list,
  EntityNotes_update,
  EntityNotes_updateById,
  entityNotesCreateId,
  entityNotesGetByIdId,
  entityNotesListId,
  entityNotesOperationIds,
  entityNotesOverlayOperations,
  entityNotesOverlayProjection,
  entityNotesUpdateByIdId,
  entityNotesUpdateId,
  noteCreateBodySchema,
  noteCreateItemSchema,
  noteTypeKeys,
  noteUpdateBodySchema,
  noteUpdateByIdBodySchema,
  noteUpdateItemSchema,
} from './overlay.js';

export {
  EntityNotes_create,
  EntityNotes_getById,
  EntityNotes_list,
  EntityNotes_update,
  EntityNotes_updateById,
  entityNotesCreateId,
  entityNotesGetByIdId,
  entityNotesListId,
  entityNotesOperationIds,
  entityNotesOverlayOperations,
  entityNotesOverlayProjection,
  entityNotesUpdateByIdId,
  entityNotesUpdateId,
  noteTypeKeys,
};

export const EntityNotes_listOperationId = entityNotesListId;
export const EntityNotes_getByIdOperationId = entityNotesGetByIdId;
export const EntityNotes_updateOperationId = entityNotesUpdateId;
export const EntityNotes_updateByIdOperationId = entityNotesUpdateByIdId;
export const EntityNotes_createOperationId = entityNotesCreateId;
export const entityNotesListOperationId = entityNotesListId;
export const entityNotesGetId = entityNotesGetByIdId;
export const entityNotesGetByIdOperationId = entityNotesGetByIdId;
export const entityNotesUpdateOperationId = entityNotesUpdateId;
export const entityNotesUpdateByIdOperationId = entityNotesUpdateByIdId;
export const entityNotesCreateOperationId = entityNotesCreateId;

export const noteByEntityTypeOperationIds = entityNotesOperationIds;
export const entityNotesByEntityTypeOperationIds = entityNotesOperationIds;

export const NOTES_BY_ENTITY_TYPE_BATCH_MAX = 50;
export const DEFAULT_NOTES_BY_ENTITY_TYPE_BATCH_MAX = NOTES_BY_ENTITY_TYPE_BATCH_MAX;
export const PROJECT_NOTES_BY_ENTITY_TYPE_BATCH_MAX = NOTES_BY_ENTITY_TYPE_BATCH_MAX;

const MAX_SAFE_ID = Number.MAX_SAFE_INTEGER;
const MAX_FILTER_IDS = 50;
const JSON_MEDIA_TYPE = 'application/json';
const ENTITY_TYPES = ['leads', 'contacts', 'companies', 'customers'] as const;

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

const entityTypeSchema: JsonSchema = { type: 'string', enum: [...ENTITY_TYPES] };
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

const entityIdFilterSchema = arraySchema(positiveIdSchema, 1, MAX_FILTER_IDS);
const dateRangeSchema = objectSchema({ from: timestampSchema, to: timestampSchema });
const dateFilterSchema: JsonSchema = { anyOf: [timestampSchema, dateRangeSchema] };
const noteFilterSchema = objectSchema(
  {
    id: scalarOrArray(positiveIdSchema),
    entity_id: entityIdFilterSchema,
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
const pathNoteId: RegistryParameter = {
  name: 'id',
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

export type EntityNotesQueryStyle = 'scalar' | 'deep-object';

export type EntityNotesOperationDefinition = {
  readonly id: OperationId;
  readonly request: {
    readonly parameters: readonly RegistryParameter[];
    readonly body: RegistryRequestBody | null;
    readonly inputSchema: JsonSchema;
    readonly queryStyle: EntityNotesQueryStyle;
  };
  readonly response: RegistryResponseProjection;
};

export type NoteByEntityTypeOperationDefinition = EntityNotesOperationDefinition;
export type EntityNotesResponseValidator = (value: unknown) => ValidationResult;
export type EntityNotesCreateResponseCorrelationItem =
  | { readonly mode: 'explicit'; readonly requestId: string }
  | { readonly mode: 'implicit'; readonly ordinal: number };
export type EntityNotesCreateResponseCorrelation = {
  readonly count: number;
  readonly items: readonly EntityNotesCreateResponseCorrelationItem[];
};
export type EntityNotesResponseCorrelation =
  readonly string[] | EntityNotesCreateResponseCorrelation;
export type EntityNotesWorkflowHandlers = Readonly<Record<string, CustomWorkflowHandler>>;
export type NoteByEntityTypeWorkflowHandlers = EntityNotesWorkflowHandlers;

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
  if (schema === undefined)
    throw new Error(`entity-notes overlay request body is missing: ${operationId}`);
  return schema;
}

function definitionsForOverlay(
  overlay: NormalizedOverlay,
): readonly EntityNotesOperationDefinition[] {
  const updateBody = definitionBodySchema(overlay, entityNotesUpdateId);
  const updateByIdBody = definitionBodySchema(overlay, entityNotesUpdateByIdId);
  const createBody = definitionBodySchema(overlay, entityNotesCreateId);
  return [
    {
      id: entityNotesListId,
      request: {
        parameters: [
          pathEntityType,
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
            filter: noteFilterSchema,
            limit: limitSchema,
            order: noteOrderSchema,
            page: pageSchema,
            with: withSchema,
          },
          ['entity_type'],
        ),
        queryStyle: 'deep-object',
      },
      response: { mediaType: JSON_MEDIA_TYPE, schema: noteListResponseSchema },
    },
    {
      id: entityNotesGetByIdId,
      request: {
        parameters: [
          pathEntityType,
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
          { entity_type: entityTypeSchema, id: positiveIdSchema, with: withSchema },
          ['entity_type', 'id'],
        ),
        queryStyle: 'scalar',
      },
      response: { mediaType: JSON_MEDIA_TYPE, schema: noteEntityResponseSchema },
    },
    {
      id: entityNotesUpdateId,
      request: {
        parameters: [pathEntityType],
        body: jsonRequestBody(updateBody),
        inputSchema: inputSchema({ entity_type: entityTypeSchema, body: updateBody }, [
          'body',
          'entity_type',
        ]),
        queryStyle: 'scalar',
      },
      response: { mediaType: JSON_MEDIA_TYPE, schema: noteMutationResponseSchema },
    },
    {
      id: entityNotesUpdateByIdId,
      request: {
        parameters: [pathEntityType, pathNoteId],
        body: jsonRequestBody(updateByIdBody),
        inputSchema: inputSchema(
          { entity_type: entityTypeSchema, id: positiveIdSchema, body: updateByIdBody },
          ['body', 'entity_type', 'id'],
        ),
        queryStyle: 'scalar',
      },
      response: { mediaType: JSON_MEDIA_TYPE, schema: noteMutationResponseSchema },
    },
    {
      id: entityNotesCreateId,
      request: {
        parameters: [pathEntityType],
        body: jsonRequestBody(createBody),
        inputSchema: inputSchema({ entity_type: entityTypeSchema, body: createBody }, [
          'body',
          'entity_type',
        ]),
        queryStyle: 'scalar',
      },
      response: { mediaType: JSON_MEDIA_TYPE, schema: noteMutationResponseSchema },
    },
  ];
}

export function normalizeEntityNotesOverlay(
  input: unknown = entityNotesOverlayProjection,
): NormalizedOverlay {
  const normalized = normalizeOverlay(input, 't13d-notes-by-entity-type');
  const expected = Object.keys(entityNotesOverlayOperations).sort();
  const actual = Object.keys(normalized.operations).sort();
  if (expected.length !== actual.length || expected.some((id, index) => id !== actual[index])) {
    throw new Error('entity-notes overlay must contain exactly the three mutation operations');
  }
  for (const operationId of expected) {
    const operation = normalized.operations[operationId];
    if (operation?.rawBody !== false || operation.requestBodySchema === undefined) {
      throw new Error(`entity-notes overlay body projection is missing: ${operationId}`);
    }
  }
  return normalized;
}

export const normalizeNoteByEntityTypeOverlay = normalizeEntityNotesOverlay;

const defaultOverlay = normalizeEntityNotesOverlay();
const definitions = definitionsForOverlay(defaultOverlay);

function keyed<T extends { readonly id: string }>(
  items: readonly T[],
): Readonly<Record<string, T>> {
  const result: Record<string, T> = {};
  for (const item of items) result[item.id] = item;
  return Object.freeze(result);
}

export const entityNotesOperationDefinitions = keyed(definitions);
export const noteByEntityTypeOperationDefinitions = entityNotesOperationDefinitions;
export const entityNotesByEntityTypeOperationDefinitions = entityNotesOperationDefinitions;
export const noteOperationDefinitions = entityNotesOperationDefinitions;

const argumentSchemas: Record<string, JsonSchema> = {};
const responseValidators: Record<string, EntityNotesResponseValidator> = {};
for (const definition of definitions) {
  argumentSchemas[definition.id] = definition.request.inputSchema;
  responseValidators[definition.id] = (value) =>
    validateJsonValue(value, definition.response.schema);
}
export const entityNotesArgumentSchemas = Object.freeze(argumentSchemas);
export const noteByEntityTypeArgumentSchemas = entityNotesArgumentSchemas;
export const entityNotesByEntityTypeArgumentSchemas = entityNotesArgumentSchemas;
export const entityNotesResponseValidators = Object.freeze(responseValidators);
export const noteByEntityTypeResponseValidators = entityNotesResponseValidators;
export const entityNotesByEntityTypeResponseValidators = entityNotesResponseValidators;

export function entityNotesOperationDefinition(
  operationId: unknown,
): EntityNotesOperationDefinition {
  const parsed = OperationIdSchema.safeParse(operationId);
  if (!parsed.success) throw new TypeError('entity-notes operation ID is invalid');
  const definition = entityNotesOperationDefinitions[parsed.data];
  if (definition === undefined)
    throw new TypeError(`entity-notes operation is not defined: ${parsed.data}`);
  return definition;
}

export const noteByEntityTypeOperationDefinition = entityNotesOperationDefinition;

function definitionForComposedOperation(
  definition: EntityNotesOperationDefinition,
  overlay: NormalizedOverlay,
): EntityNotesOperationDefinition {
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

export function composeEntityNotesOperation(
  operation: RegistryOperation,
  definition: EntityNotesOperationDefinition,
): RegistryOperation {
  if (operation.metadata.id !== definition.id)
    throw new Error(`entity-notes definition does not match ${definition.id}`);
  const identity = operationIdentityFromId(definition.id);
  if (
    identity.product !== 'amocrm' ||
    identity.service !== 'crm' ||
    identity.path !== operation.metadata.path ||
    operation.metadata.family !== 'notes'
  ) {
    throw new Error(`entity-notes operation is not owned by notes: ${definition.id}`);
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

export function composeEntityNotesRegistry(
  registry: Registry,
  overlayInput: unknown = entityNotesOverlayProjection,
): Registry {
  const overlay = normalizeEntityNotesOverlay(overlayInput);
  const operations: Record<string, RegistryOperation> = { ...registry.operations };
  for (const baseDefinition of definitions) {
    const definition = definitionForComposedOperation(baseDefinition, overlay);
    const operation = operations[definition.id];
    if (operation === undefined)
      throw new Error(`entity-notes operation is missing: ${definition.id}`);
    operations[definition.id] = composeEntityNotesOperation(operation, definition);
  }
  return { ...registry, operations };
}

export const composeNoteByEntityTypeRegistry = composeEntityNotesRegistry;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function assertArguments(value: unknown): Record<string, unknown> {
  if (!isRecord(value)) throw new ExecutorValidationError('entity-notes arguments are invalid');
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

function assertEntityType(value: unknown): (typeof ENTITY_TYPES)[number] {
  if (typeof value !== 'string' || !(ENTITY_TYPES as readonly string[]).includes(value)) {
    throw new ExecutorValidationError('entity_type must be an allowed entity type');
  }
  return value as (typeof ENTITY_TYPES)[number];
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
  definition: EntityNotesOperationDefinition,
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
    throw new ExecutorValidationError('entity-notes path is unresolved');
  return path;
}

function requestBody(args: Record<string, unknown>): unknown {
  return args['body'];
}

function uniqueStrings(values: readonly string[], message: string): void {
  if (new Set(values).size !== values.length) throw new ExecutorValidationError(message);
}

function createResponseCorrelation(body: readonly unknown[]): EntityNotesCreateResponseCorrelation {
  const items = body.map((item, ordinal) => {
    if (!isRecord(item)) throw new ExecutorValidationError('note create body items are invalid');
    const requestId = item['request_id'];
    return typeof requestId === 'string'
      ? ({ mode: 'explicit', requestId } as const)
      : ({ mode: 'implicit', ordinal } as const);
  });
  const explicitRequestIds = items
    .filter(
      (item): item is { readonly mode: 'explicit'; readonly requestId: string } =>
        item.mode === 'explicit',
    )
    .map((item) => item.requestId);
  uniqueStrings(explicitRequestIds, 'note request IDs must be unique within a batch');
  const implicitOrdinals = new Set(
    items
      .filter(
        (item): item is { readonly mode: 'implicit'; readonly ordinal: number } =>
          item.mode === 'implicit',
      )
      .map((item) => String(item.ordinal)),
  );
  if (explicitRequestIds.some((requestId) => implicitOrdinals.has(requestId))) {
    throw new ExecutorValidationError(
      'explicit note request IDs collide with implicit ordinal IDs',
    );
  }
  return { count: body.length, items };
}

function normalizeMutationArguments(
  definition: EntityNotesOperationDefinition,
  value: unknown,
): {
  readonly arguments: Record<string, unknown>;
  readonly correlation: EntityNotesResponseCorrelation | undefined;
} {
  const validation = validateJsonValue(value, definition.request.inputSchema);
  if (!validation.success) throw new ExecutorValidationError('entity-notes arguments are invalid');
  const args = assertArguments(value);
  const method = operationIdentityFromId(definition.id).method;
  if (method === 'POST') {
    const body = requestBody(args);
    if (!Array.isArray(body))
      throw new ExecutorValidationError('note create body must be an array');
    return { arguments: args, correlation: createResponseCorrelation(body) };
  }
  if (definition.id === entityNotesUpdateId) {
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
  if (definition.id === entityNotesUpdateByIdId) {
    return { arguments: args, correlation: [String(args['id'])] };
  }
  return { arguments: args, correlation: undefined };
}

function serializeBody(value: unknown): string {
  try {
    const serialized = JSON.stringify(value);
    if (serialized === undefined) throw new Error('undefined');
    return serialized;
  } catch {
    throw new ExecutorValidationError('entity-notes request body cannot be serialized');
  }
}

export function compileEntityNotesRequest(
  operationId: unknown,
  argumentsValue: unknown,
  accountId: AccountId,
  signal: AbortSignal,
  composedOperation?: RegistryOperation,
): TransportRequest {
  const baseDefinition = entityNotesOperationDefinition(operationId);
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
              throw new ExecutorValidationError('entity-notes arguments are invalid');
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
    throw new ExecutorValidationError('entity-notes method is not callable');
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

export const compileNoteByEntityTypeRequest = compileEntityNotesRequest;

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
  expected: EntityNotesResponseCorrelation,
): expected is EntityNotesCreateResponseCorrelation {
  return !Array.isArray(expected);
}

function assertCreateResponseCorrelation(
  notes: readonly Record<string, unknown>[],
  expected: EntityNotesCreateResponseCorrelation,
): void {
  if (expected.count !== expected.items.length || notes.length !== expected.count) {
    throw new Error('note response does not represent every submitted item');
  }
  const explicitRequestIds = expected.items
    .filter(
      (item): item is { readonly mode: 'explicit'; readonly requestId: string } =>
        item.mode === 'explicit',
    )
    .map((item) => item.requestId);
  uniqueStrings(explicitRequestIds, 'note request IDs must be unique within a batch');
  const seenExplicitResponseIds = new Set<string>();
  notes.forEach((note, index) => {
    const expectedItem = expected.items[index];
    if (expectedItem === undefined) throw new Error('note response correlation is missing');
    const actualRequestId = note['request_id'];
    if (expectedItem.mode === 'explicit') {
      if (typeof actualRequestId !== 'string' || actualRequestId !== expectedItem.requestId) {
        throw new Error('note response request IDs do not match submitted order');
      }
      if (seenExplicitResponseIds.has(actualRequestId)) {
        throw new Error('note response correlation is not unique');
      }
      seenExplicitResponseIds.add(actualRequestId);
      return;
    }
    if (actualRequestId === undefined || actualRequestId === null) {
      throw new Error('note response correlation is missing');
    }
    if (
      (typeof actualRequestId === 'number' &&
        Number.isSafeInteger(actualRequestId) &&
        actualRequestId === expectedItem.ordinal) ||
      (typeof actualRequestId === 'string' && actualRequestId === String(expectedItem.ordinal))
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
  expected: EntityNotesResponseCorrelation | undefined,
  byRequestId: boolean,
): void {
  if (expected === undefined) return;
  const notes = responseNotes(value);
  if (byRequestId && isCreateResponseCorrelation(expected)) {
    assertCreateResponseCorrelation(notes, expected);
    return;
  }
  if (isCreateResponseCorrelation(expected))
    throw new Error('note response correlation is invalid for this operation');
  assertLegacyResponseCorrelation(notes, expected, byRequestId ? 'request_id' : 'id');
}

export function parseEntityNotesResponse(
  operationId: unknown,
  response: BoundedHttpResponse,
  expectedCorrelation?: EntityNotesResponseCorrelation,
): ResultEnvelope {
  const definition = entityNotesOperationDefinition(operationId);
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
  const validator = entityNotesResponseValidators[definition.id];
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
    assertResponseCorrelation(value, expectedCorrelation, definition.id === entityNotesCreateId);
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

export const parseNoteByEntityTypeResponse = parseEntityNotesResponse;

function validatedMaxBatchSize(value: number | undefined): number {
  const maximum = value ?? DEFAULT_NOTES_BY_ENTITY_TYPE_BATCH_MAX;
  if (
    !Number.isSafeInteger(maximum) ||
    maximum < 1 ||
    maximum > PROJECT_NOTES_BY_ENTITY_TYPE_BATCH_MAX
  ) {
    throw new TypeError(
      `entity-notes batch max must be between 1 and ${PROJECT_NOTES_BY_ENTITY_TYPE_BATCH_MAX}`,
    );
  }
  return maximum;
}

export type EntityNotesHandlerOptions = { readonly maxBatchSize?: number };

export function createEntityNotesWorkflowHandlers(
  transport: ExecutorTransport,
  options?: EntityNotesHandlerOptions,
  composedRegistry?: Registry,
): EntityNotesWorkflowHandlers {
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
        throw new ExecutorValidationError(`entity-notes batch contains more than ${maximum} items`);
      const request = compileEntityNotesRequest(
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
          result: parseEntityNotesResponse(baseDefinition.id, response, correlated.correlation),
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

export const createNoteByEntityTypeWorkflowHandlers = createEntityNotesWorkflowHandlers;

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

const WRITABLE_NOTE_TOP_LEVEL_FIELDS = new Set(['created_by', 'responsible_user_id']);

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

export function extractEntityNotesMutationFieldPaths(argumentsValue: unknown): readonly string[] {
  const args = isRecord(argumentsValue) ? argumentsValue : undefined;
  const body = args?.['body'];
  const items = Array.isArray(body) ? body : [body];
  const fields = new Set<string>();
  for (const item of items) {
    if (!isRecord(item)) continue;
    const writableTopLevel = Object.fromEntries(
      Object.entries(item).filter(([key]) => WRITABLE_NOTE_TOP_LEVEL_FIELDS.has(key)),
    );
    if (Object.keys(writableTopLevel).length > 0) {
      for (const path of extractMutatedFieldPaths({ body: writableTopLevel })) {
        fields.add(path);
      }
    }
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

export const collectEntityNotesMutationFieldPaths = extractEntityNotesMutationFieldPaths;
export const noteByEntityTypeMutationFieldExtractors: Readonly<
  Record<string, MutationFieldExtractor>
> = Object.freeze({
  [entityNotesUpdateId]: extractEntityNotesMutationFieldPaths,
  [entityNotesUpdateByIdId]: extractEntityNotesMutationFieldPaths,
  [entityNotesCreateId]: extractEntityNotesMutationFieldPaths,
});
export const entityNotesMutationFieldExtractors = noteByEntityTypeMutationFieldExtractors;
export const mutationFieldExtractors: MutationFieldExtractors =
  noteByEntityTypeMutationFieldExtractors;

export type EntityNotesComposition = {
  readonly registry: Registry;
  readonly customWorkflowHandlers: EntityNotesWorkflowHandlers;
  readonly mutationFieldExtractors: MutationFieldExtractors;
};

export function composeEntityNotes(
  registry: Registry,
  transport: ExecutorTransport,
  options?: EntityNotesHandlerOptions,
  overlayInput: unknown = entityNotesOverlayProjection,
): EntityNotesComposition {
  const composedRegistry = composeEntityNotesRegistry(registry, overlayInput);
  return Object.freeze({
    registry: composedRegistry,
    customWorkflowHandlers: createEntityNotesWorkflowHandlers(transport, options, composedRegistry),
    mutationFieldExtractors: noteByEntityTypeMutationFieldExtractors,
  });
}

export const composeNoteByEntityType = composeEntityNotes;
export const composeEntityNotesOperations = composeEntityNotes;
export const entityNotesSchemas = Object.freeze({
  create: noteCreateBodySchema,
  createItem: noteCreateItemSchema,
  update: noteUpdateBodySchema,
  updateItem: noteUpdateItemSchema,
  updateById: noteUpdateByIdBodySchema,
});
export const noteByEntityTypeSchemas = entityNotesSchemas;
