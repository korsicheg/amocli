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
  ExecutorValidationError,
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
  CUSTOM_FIELDS_BATCH_MAX,
  CUSTOM_FIELDS_COLLECTION_MAX,
  CUSTOM_FIELDS_MAX_PROPERTIES,
  CUSTOM_FIELDS_MAX_REQUEST_ID_LENGTH,
  CUSTOM_FIELDS_MAX_STRING_LENGTH,
  customFieldEntityTypeSchema,
  customFieldEntityTypes,
  customFieldIdSchema,
  customFieldTypeSchema,
  customFieldsCreateId,
  customFieldsDeleteByIdId,
  customFieldsGetByIdId,
  customFieldsListId,
  customFieldsOperationIds,
  customFieldsOverlayOperations,
  customFieldsOverlayProjection,
  customFieldsUpdateByIdId,
  customFieldsUpdateId,
} from './overlay.js';

export {
  CUSTOM_FIELDS_BATCH_MAX,
  CUSTOM_FIELDS_COLLECTION_MAX,
  CUSTOM_FIELDS_MAX_PROPERTIES,
  CUSTOM_FIELDS_MAX_REQUEST_ID_LENGTH,
  CUSTOM_FIELDS_MAX_STRING_LENGTH,
  CUSTOM_FIELDS_PATH,
  CustomFields_create,
  CustomFields_deleteById,
  CustomFields_getById,
  CustomFields_list,
  CustomFields_update,
  CustomFields_updateById,
  customFieldCreateBodySchema,
  customFieldCreateItemSchema,
  customFieldEntityTypeSchema,
  customFieldEntityTypes,
  customFieldIdSchema,
  customFieldTypeSchema,
  customFieldTypes,
  customFieldUpdateBodySchema,
  customFieldUpdateByIdBodySchema,
  customFieldsCreateId,
  customFieldsDeleteByIdId,
  customFieldsGetByIdId,
  customFieldsListId,
  customFieldsOperationIds,
  customFieldsOverlayOperations,
  customFieldsOverlayProjection,
  customFieldsUpdateByIdId,
  customFieldsUpdateId,
} from './overlay.js';

export const CustomFields_listOperationId = customFieldsListId;
export const CustomFields_getByIdOperationId = customFieldsGetByIdId;
export const CustomFields_updateOperationId = customFieldsUpdateId;
export const CustomFields_updateByIdOperationId = customFieldsUpdateByIdId;
export const CustomFields_createOperationId = customFieldsCreateId;
export const CustomFields_deleteByIdOperationId = customFieldsDeleteByIdId;
export const customFieldsListOperationId = customFieldsListId;
export const customFieldsGetByIdOperationId = customFieldsGetByIdId;
export const customFieldsUpdateOperationId = customFieldsUpdateId;
export const customFieldsUpdateByIdOperationId = customFieldsUpdateByIdId;
export const customFieldsCreateOperationId = customFieldsCreateId;
export const customFieldsDeleteByIdOperationId = customFieldsDeleteByIdId;

export const CUSTOM_FIELDS_BATCH_DEFAULT = CUSTOM_FIELDS_BATCH_MAX;
export const DEFAULT_CUSTOM_FIELDS_BATCH_MAX = CUSTOM_FIELDS_BATCH_MAX;
export const PROJECT_CUSTOM_FIELDS_BATCH_MAX = CUSTOM_FIELDS_BATCH_MAX;

const MAX_SAFE_ID = Number.MAX_SAFE_INTEGER;
const MAX_INT32 = 2_147_483_647;
const HAL_JSON_MEDIA_TYPE = 'application/hal+json';
const JSON_MEDIA_TYPE = 'application/json';
const GENERATED_REQUEST_ID_PREFIX = 'amocli-t14c-';

export type CustomFieldsQueryStyle = 'scalar' | 'deep-object';
export type CustomFieldOperationDefinition = {
  readonly id: OperationId;
  readonly request: {
    readonly parameters: readonly RegistryParameter[];
    readonly body: RegistryRequestBody | null;
    readonly inputSchema: JsonSchema;
    readonly queryStyle: CustomFieldsQueryStyle;
  };
  readonly response: RegistryResponseProjection;
};
export type CustomFieldsOperationDefinition = CustomFieldOperationDefinition;
export type CustomFieldResponseValidator = (value: unknown) => ValidationResult;
export type CustomFieldsWorkflowHandlers = Readonly<Record<string, CustomWorkflowHandler>>;
export type CustomFieldWorkflowHandlers = CustomFieldsWorkflowHandlers;
export type CustomFieldsHandlerOptions = { readonly maxBatchSize?: number };
export type CustomFieldHandlerOptions = CustomFieldsHandlerOptions;

export type CustomFieldRequestIdCorrelation = {
  readonly requestId: string;
  readonly provided: boolean;
};
export type CustomFieldResponseCorrelation =
  | {
      readonly kind: 'create' | 'update';
      readonly count: number;
      readonly requestIds: readonly CustomFieldRequestIdCorrelation[];
    }
  | {
      readonly kind: 'update-by-id';
      readonly entityId: number;
    };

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
  maximum: CUSTOM_FIELDS_COLLECTION_MAX,
};
const fieldStringSchema: JsonSchema = {
  type: 'string',
  minLength: 1,
  maxLength: CUSTOM_FIELDS_MAX_STRING_LENGTH,
};
const sortSchema: JsonSchema = {
  type: 'integer',
  format: 'int32',
  minimum: -2_147_483_648,
  maximum: MAX_INT32,
};
const responseRequestIdSchema: JsonSchema = {
  anyOf: [
    { type: 'string', minLength: 1, maxLength: CUSTOM_FIELDS_MAX_REQUEST_ID_LENGTH },
    nonNegativeIdSchema,
  ],
};

function nullable(schema: JsonSchema): JsonSchema {
  return { anyOf: [schema, { type: 'null' }] };
}

function objectSchema(
  properties: Readonly<Record<string, JsonSchema>>,
  required: readonly string[] = [],
  additionalProperties = false,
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

function arraySchema(
  item: JsonSchema,
  minItems = 0,
  maxItems = CUSTOM_FIELDS_COLLECTION_MAX,
): JsonSchema {
  return { type: 'array', items: item, minItems, maxItems };
}

const additiveObjectSchema: JsonSchema = {
  type: 'object',
  maxProperties: CUSTOM_FIELDS_MAX_PROPERTIES,
  additionalProperties: true,
};
const responseFieldSettingsSchema: JsonSchema = {
  anyOf: [additiveObjectSchema, arraySchema(true), { type: 'null' }],
};
const responseFieldEnumsSchema = nullable(arraySchema(additiveObjectSchema));
const responseFieldExtraArraySchema = nullable(arraySchema(additiveObjectSchema));

const responseFieldProperties: Readonly<Record<string, JsonSchema>> = {
  _links: additiveObjectSchema,
  account_id: nullable(positiveIdSchema),
  chained_lists: responseFieldExtraArraySchema,
  code: fieldStringSchema,
  currency: nullable({ type: 'string', minLength: 1, maxLength: 3 }),
  enums: responseFieldEnumsSchema,
  entity_type: customFieldEntityTypeSchema,
  group_id: nullable(positiveIdSchema),
  id: positiveIdSchema,
  is_api_only: { type: 'boolean' },
  is_computed: { type: 'boolean' },
  is_deletable: { type: 'boolean' },
  is_multiple: { type: 'boolean' },
  is_predefined: { type: 'boolean' },
  is_required: { type: 'boolean' },
  is_visible: { type: 'boolean' },
  name: fieldStringSchema,
  nested: responseFieldExtraArraySchema,
  remind: {
    anyOf: [fieldStringSchema, nonNegativeIdSchema, { type: 'null' }],
  },
  required_statuses: responseFieldExtraArraySchema,
  request_id: responseRequestIdSchema,
  search_in: nullable(fieldStringSchema),
  settings: responseFieldSettingsSchema,
  sort: sortSchema,
  tracking_callback: fieldStringSchema,
  type: customFieldTypeSchema,
  hidden_statuses: responseFieldExtraArraySchema,
};
const customFieldResponseItemSchema: JsonSchema = objectSchema(
  responseFieldProperties,
  ['id'],
  true,
  CUSTOM_FIELDS_MAX_PROPERTIES,
);
const customFieldCollectionResponseSchema: JsonSchema = objectSchema(
  {
    _embedded: objectSchema(
      { custom_fields: arraySchema(customFieldResponseItemSchema) },
      [],
      true,
      CUSTOM_FIELDS_MAX_PROPERTIES,
    ),
    _links: nullable(additiveObjectSchema),
    _page: nullable(pageSchema),
  },
  [],
  true,
  CUSTOM_FIELDS_MAX_PROPERTIES,
);
const emptyResponseSchema: JsonSchema = objectSchema({}, [], true, CUSTOM_FIELDS_MAX_PROPERTIES);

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

const pathEntityType: RegistryParameter = {
  name: 'entity_type',
  location: 'path',
  required: true,
  repeated: false,
  nullable: false,
  schema: customFieldEntityTypeSchema,
};
const pathFieldId: RegistryParameter = {
  name: 'id',
  location: 'path',
  required: true,
  repeated: false,
  nullable: false,
  schema: customFieldIdSchema,
};
const listParameters: readonly RegistryParameter[] = [
  pathEntityType,
  {
    name: 'limit',
    location: 'query',
    required: false,
    repeated: false,
    nullable: false,
    schema: limitSchema,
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

function bodySchema(overlay: NormalizedOverlay, operationId: OperationId): JsonSchema {
  const schema = overlay.operations[operationId]?.requestBodySchema;
  if (schema === undefined || typeof schema === 'boolean') {
    throw new Error(`custom-fields overlay request body is missing: ${operationId}`);
  }
  return schema;
}

function definitionsForOverlay(
  overlay: NormalizedOverlay,
): readonly CustomFieldOperationDefinition[] {
  const updateBody = bodySchema(overlay, customFieldsUpdateId);
  const updateByIdBody = bodySchema(overlay, customFieldsUpdateByIdId);
  const createBody = bodySchema(overlay, customFieldsCreateId);
  return [
    {
      id: customFieldsListId,
      request: {
        parameters: listParameters,
        body: null,
        inputSchema: inputSchema(
          { entity_type: customFieldEntityTypeSchema, limit: limitSchema, page: pageSchema },
          ['entity_type'],
        ),
        queryStyle: 'scalar',
      },
      response: { mediaType: HAL_JSON_MEDIA_TYPE, schema: customFieldCollectionResponseSchema },
    },
    {
      id: customFieldsGetByIdId,
      request: {
        parameters: [pathEntityType, pathFieldId],
        body: null,
        inputSchema: inputSchema(
          { entity_type: customFieldEntityTypeSchema, id: customFieldIdSchema },
          ['entity_type', 'id'],
        ),
        queryStyle: 'scalar',
      },
      response: { mediaType: HAL_JSON_MEDIA_TYPE, schema: customFieldResponseItemSchema },
    },
    {
      id: customFieldsUpdateId,
      request: {
        parameters: [pathEntityType],
        body: jsonRequestBody(updateBody),
        inputSchema: inputSchema({ body: updateBody, entity_type: customFieldEntityTypeSchema }, [
          'body',
          'entity_type',
        ]),
        queryStyle: 'scalar',
      },
      response: { mediaType: HAL_JSON_MEDIA_TYPE, schema: customFieldCollectionResponseSchema },
    },
    {
      id: customFieldsUpdateByIdId,
      request: {
        parameters: [pathEntityType, pathFieldId],
        body: jsonRequestBody(updateByIdBody),
        inputSchema: inputSchema(
          {
            body: updateByIdBody,
            entity_type: customFieldEntityTypeSchema,
            id: customFieldIdSchema,
          },
          ['body', 'entity_type', 'id'],
        ),
        queryStyle: 'scalar',
      },
      response: { mediaType: HAL_JSON_MEDIA_TYPE, schema: customFieldCollectionResponseSchema },
    },
    {
      id: customFieldsCreateId,
      request: {
        parameters: [pathEntityType],
        body: jsonRequestBody(createBody),
        inputSchema: inputSchema({ body: createBody, entity_type: customFieldEntityTypeSchema }, [
          'body',
          'entity_type',
        ]),
        queryStyle: 'scalar',
      },
      response: { mediaType: HAL_JSON_MEDIA_TYPE, schema: customFieldCollectionResponseSchema },
    },
    {
      id: customFieldsDeleteByIdId,
      request: {
        parameters: [pathEntityType, pathFieldId],
        body: null,
        inputSchema: inputSchema(
          { entity_type: customFieldEntityTypeSchema, id: customFieldIdSchema },
          ['entity_type', 'id'],
        ),
        queryStyle: 'scalar',
      },
      response: { mediaType: JSON_MEDIA_TYPE, schema: emptyResponseSchema },
    },
  ];
}

function keyed<T extends { readonly id: string }>(
  items: readonly T[],
): Readonly<Record<string, T>> {
  const result: Record<string, T> = {};
  for (const item of items) result[item.id] = item;
  return Object.freeze(result);
}

export function normalizeCustomFieldsOverlay(
  input: unknown = customFieldsOverlayProjection,
): NormalizedOverlay {
  const normalized = normalizeOverlay(input, 't14c-custom-fields');
  const expected = Object.keys(customFieldsOverlayOperations).sort();
  const actual = Object.keys(normalized.operations).sort();
  if (actual.length !== expected.length || actual.some((id, index) => id !== expected[index])) {
    throw new Error('custom-fields overlay must contain exactly the three mutation operations');
  }
  for (const operationId of expected) {
    const operation = normalized.operations[operationId];
    if (operation?.rawBody !== false || operation.requestBodySchema === undefined) {
      throw new Error(`custom-fields overlay body projection is invalid: ${operationId}`);
    }
  }
  return normalized;
}

export const normalizeCustomFieldOverlay = normalizeCustomFieldsOverlay;

const defaultOverlay = normalizeCustomFieldsOverlay();
const definitions = definitionsForOverlay(defaultOverlay);

export const customFieldOperationDefinitions = keyed(definitions);
export const customFieldsOperationDefinitions = customFieldOperationDefinitions;

export const customFieldArgumentSchemas = Object.freeze(
  Object.fromEntries(
    definitions.map((definition) => [definition.id, definition.request.inputSchema]),
  ),
) as Readonly<Record<string, JsonSchema>>;
export const customFieldsArgumentSchemas = customFieldArgumentSchemas;

export const customFieldResponseValidators = Object.freeze(
  Object.fromEntries(
    definitions.map((definition) => [
      definition.id,
      (value: unknown) => validateJsonValue(value, definition.response.schema),
    ]),
  ),
) as Readonly<Record<string, CustomFieldResponseValidator>>;
export const customFieldsResponseValidators = customFieldResponseValidators;

export function customFieldOperationDefinition(
  operationId: unknown,
): CustomFieldOperationDefinition {
  const parsed = OperationIdSchema.safeParse(operationId);
  if (!parsed.success) throw new TypeError('custom-field operation ID is invalid');
  const definition = customFieldOperationDefinitions[parsed.data];
  if (definition === undefined) {
    throw new TypeError(`custom-field operation is not defined: ${parsed.data}`);
  }
  return definition;
}

export const customFieldsOperationDefinition = customFieldOperationDefinition;

function definitionPath(definition: CustomFieldOperationDefinition): string {
  return operationIdentityFromId(definition.id).path;
}

function expectedEffect(
  definition: CustomFieldOperationDefinition,
): 'read' | 'update' | 'create-or-action' | 'delete-or-unlink' {
  const method = operationIdentityFromId(definition.id).method;
  if (method === 'GET') return 'read';
  if (method === 'POST') return 'create-or-action';
  if (method === 'DELETE') return 'delete-or-unlink';
  return 'update';
}

export function composeCustomFieldOperation(
  operation: RegistryOperation,
  definition: CustomFieldOperationDefinition,
): RegistryOperation {
  if (operation.metadata.id !== definition.id) {
    throw new Error(`custom-field operation definition does not match ${operation.metadata.id}`);
  }
  const identity = operationIdentityFromId(definition.id);
  if (
    identity.product !== 'amocrm' ||
    identity.service !== 'crm' ||
    identity.method !== operation.metadata.method ||
    identity.path !== operation.metadata.path ||
    operation.metadata.family !== 'custom-fields' ||
    operation.metadata.risk.effect !== expectedEffect(definition)
  ) {
    throw new Error(`custom-field operation is not owned by custom fields: ${definition.id}`);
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

export const composeCustomFieldsOperation = composeCustomFieldOperation;

export function composeCustomFieldsRegistry(
  registry: Registry,
  overlayInput: unknown = customFieldsOverlayProjection,
): Registry {
  const overlay = normalizeCustomFieldsOverlay(overlayInput);
  const operations: Record<string, RegistryOperation> = { ...registry.operations };
  for (const definition of definitionsForOverlay(overlay)) {
    const operation = operations[definition.id];
    if (operation === undefined) {
      throw new Error(`custom-field operation is missing: ${definition.id}`);
    }
    operations[definition.id] = composeCustomFieldOperation(operation, definition);
  }
  return { ...registry, operations };
}

export const composeCustomFieldRegistry = composeCustomFieldsRegistry;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function assertArguments(
  definition: CustomFieldOperationDefinition,
  value: unknown,
): Record<string, unknown> {
  const validation = validateJsonValue(value, definition.request.inputSchema);
  if (!validation.success || !isRecord(value)) {
    throw new ExecutorValidationError('custom-field arguments are invalid');
  }
  return value;
}

function assertEntityType(value: unknown): (typeof customFieldEntityTypes)[number] {
  if (typeof value !== 'string' || !(customFieldEntityTypes as readonly string[]).includes(value)) {
    throw new ExecutorValidationError('entity_type must be an allowed custom-field entity type');
  }
  return value as (typeof customFieldEntityTypes)[number];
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

function scalarQueryValue(value: unknown, name: string): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value === 'boolean') return String(value);
  throw new ExecutorValidationError(`query parameter ${name} must be scalar`);
}

function compilePath(
  definition: CustomFieldOperationDefinition,
  args: Record<string, unknown>,
): string {
  let path = definitionPath(definition);
  for (const parameter of definition.request.parameters) {
    if (parameter.location !== 'path') continue;
    const value = args[parameter.name];
    if (value === undefined) {
      throw new ExecutorValidationError(`path parameter ${parameter.name} is missing`);
    }
    const checked =
      parameter.name === 'entity_type'
        ? assertEntityType(value)
        : assertPositiveId(value, parameter.name);
    path = path.replaceAll(`{${parameter.name}}`, encodeURIComponent(String(checked)));
  }
  if (path.includes('{') || path.includes('}')) {
    throw new ExecutorValidationError('custom-field path is unresolved');
  }
  return path;
}

function serializeBody(value: unknown): string {
  try {
    const serialized = JSON.stringify(value);
    if (serialized === undefined) throw new Error('undefined');
    return serialized;
  } catch {
    throw new ExecutorValidationError('custom-field request body cannot be serialized');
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

function isCreateOperation(operationId: OperationId): boolean {
  return operationId === customFieldsCreateId;
}

function correlateCreateArguments(
  argumentsValue: unknown,
  inputSchema: JsonSchema,
): {
  readonly arguments: Record<string, unknown>;
  readonly correlation: CustomFieldResponseCorrelation;
} {
  const validation = validateJsonValue(argumentsValue, inputSchema);
  if (!validation.success || !isRecord(argumentsValue)) {
    throw new ExecutorValidationError('custom-field arguments are invalid');
  }
  const body = argumentsValue['body'];
  if (!Array.isArray(body)) {
    throw new ExecutorValidationError('custom-field create body must be an array');
  }
  const seen = new Set<string>();
  const requestIds: CustomFieldRequestIdCorrelation[] = [];
  const correlatedBody = body.map((item, index) => {
    if (!isRecord(item)) throw new ExecutorValidationError('custom-field create item is invalid');
    const provided = item['request_id'] !== undefined;
    const requestId = provided ? item['request_id'] : `${GENERATED_REQUEST_ID_PREFIX}${index + 1}`;
    if (typeof requestId !== 'string' || requestId.length === 0) {
      throw new ExecutorValidationError('custom-field request_id is invalid');
    }
    if (seen.has(requestId)) {
      throw new ExecutorValidationError('custom-field request_id values must be unique');
    }
    seen.add(requestId);
    requestIds.push({ requestId, provided });
    return provided ? item : { ...item, request_id: requestId };
  });
  return {
    arguments: { ...argumentsValue, body: correlatedBody },
    correlation: { kind: 'create', count: body.length, requestIds },
  };
}

function normalizeMutationArguments(
  definition: CustomFieldOperationDefinition,
  value: unknown,
  inputSchema: JsonSchema,
): {
  readonly arguments: Record<string, unknown>;
  readonly correlation?: CustomFieldResponseCorrelation;
} {
  const identity = operationIdentityFromId(definition.id);
  if (isCreateOperation(definition.id)) return correlateCreateArguments(value, inputSchema);
  const args = assertArguments(
    { ...definition, request: { ...definition.request, inputSchema } },
    value,
  );
  if (identity.method === 'PATCH' && definition.id === customFieldsUpdateId) {
    const body = args['body'];
    if (!Array.isArray(body)) {
      throw new ExecutorValidationError('custom-field update body must be an array');
    }
    return {
      arguments: args,
      correlation: {
        kind: 'update',
        count: body.length,
        requestIds: body.map((_, index) => ({ requestId: String(index), provided: false })),
      },
    };
  }
  if (definition.id === customFieldsUpdateByIdId) {
    return {
      arguments: args,
      correlation: {
        kind: 'update-by-id',
        entityId: assertPositiveId(args['id'], 'id'),
      },
    };
  }
  return { arguments: args };
}

export function compileCustomFieldsRequest(
  operationId: unknown,
  argumentsValue: unknown,
  accountId: AccountId,
  signal: AbortSignal,
  composedOperation?: RegistryOperation,
): TransportRequest {
  const definition = customFieldOperationDefinition(operationId);
  const inputSchema = composedOperation?.request.inputSchema ?? definition.request.inputSchema;
  const validation = validateJsonValue(argumentsValue, inputSchema);
  if (!validation.success || !isRecord(argumentsValue)) {
    throw new ExecutorValidationError('custom-field arguments are invalid');
  }
  const identity = operationIdentityFromId(definition.id);
  const args = isCreateOperation(definition.id)
    ? correlateCreateArguments(argumentsValue, inputSchema).arguments
    : argumentsValue;
  const method = identity.method;
  if (method !== 'GET' && method !== 'POST' && method !== 'PATCH' && method !== 'DELETE') {
    throw new ExecutorValidationError('custom-field operation method is not callable');
  }
  const query = new URLSearchParams();
  for (const parameter of definition.request.parameters) {
    if (parameter.location !== 'query') continue;
    const value = args[parameter.name];
    if (value !== undefined) query.append(parameter.name, scalarQueryValue(value, parameter.name));
  }
  const body = definition.request.body === null ? undefined : serializeBody(args['body']);
  return {
    accountId,
    method,
    path: compilePath(definition, args),
    effect:
      composedOperation?.metadata.risk.effect ??
      (method === 'GET'
        ? 'read'
        : method === 'POST'
          ? 'create-or-action'
          : method === 'DELETE'
            ? 'delete-or-unlink'
            : 'update'),
    operationId: definition.id,
    signal,
    headers: {
      accept: composedOperation?.response?.mediaType ?? definition.response.mediaType,
      ...(body === undefined
        ? {}
        : { 'content-type': definition.request.body?.mediaType ?? JSON_MEDIA_TYPE }),
    },
    ...(body === undefined ? {} : { body }),
    ...(query.size === 0 ? {} : { query }),
    ...(method === 'GET' ? { retryPolicy: readRetryPolicy } : {}),
  };
}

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

function responseCustomFields(value: unknown): readonly Record<string, unknown>[] {
  if (!isRecord(value)) return [];
  const embedded = value['_embedded'];
  if (!isRecord(embedded) || !Array.isArray(embedded['custom_fields'])) return [];
  return embedded['custom_fields'].filter(isRecord);
}

function responseRequestIdKey(value: unknown): string | undefined {
  if (typeof value === 'string' && value.length > 0) return value;
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return String(value);
  return undefined;
}

function assertUnique(values: readonly string[], label: string): void {
  if (new Set(values).size !== values.length) throw new Error(`${label} are not unique`);
}

function assertBatchCorrelation(
  items: readonly Record<string, unknown>[],
  correlation: Extract<CustomFieldResponseCorrelation, { readonly kind: 'create' | 'update' }>,
): void {
  if (items.length !== correlation.count || correlation.requestIds.length !== correlation.count) {
    throw new Error('custom-field response item count does not match the submitted batch');
  }
  const expectedIds = correlation.requestIds.map(({ requestId }) => requestId);
  assertUnique(expectedIds, 'custom-field request IDs');
  const actualIds = items.map((item) => responseRequestIdKey(item['request_id']));
  if (actualIds.some((requestId) => requestId === undefined)) {
    throw new Error('custom-field response request ID is missing');
  }
  const actual = actualIds as readonly string[];
  assertUnique(actual, 'custom-field response request IDs');
  items.forEach((item, index) => {
    const expected = correlation.requestIds[index];
    const actualId = actual[index];
    if (expected === undefined || actualId === undefined) {
      throw new Error('custom-field response correlation is incomplete');
    }
    if (expected.provided && actualId !== expected.requestId) {
      throw new Error('custom-field response request IDs do not match the submitted batch');
    }
    if (!expected.provided && actualId !== expected.requestId && actualId !== String(index)) {
      throw new Error(
        'custom-field response ordinal correlation does not match the submitted batch',
      );
    }
    if (correlation.kind === 'update' && actualId !== String(index)) {
      throw new Error('custom-field update response order does not match the submitted batch');
    }
  });
}

function assertResponseCorrelation(
  value: unknown,
  correlation: CustomFieldResponseCorrelation | undefined,
): void {
  if (correlation === undefined) return;
  const items = responseCustomFields(value);
  if (correlation.kind !== 'update-by-id') {
    assertBatchCorrelation(items, correlation);
    return;
  }
  if (items.length !== 1 || items[0]?.['id'] !== correlation.entityId) {
    throw new Error('custom-field response entity ID does not match the submitted target');
  }
}

export function parseCustomFieldsResponse(
  operationId: unknown,
  response: BoundedHttpResponse,
  correlation?: CustomFieldResponseCorrelation,
): ResultEnvelope {
  const definition = customFieldOperationDefinition(operationId);
  const identity = operationIdentityFromId(definition.id);
  const read = identity.method === 'GET';
  const error = responseError(response, read);
  if (error !== undefined) return errorResult(definition.id, error);
  if (response.body.byteLength === 0) {
    if (read || identity.method === 'DELETE') return successResult(definition.id);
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
  const validator = customFieldResponseValidators[definition.id];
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

export const parseCustomFieldResponse = parseCustomFieldsResponse;

function effectiveDefinition(
  definition: CustomFieldOperationDefinition,
  composedOperation: RegistryOperation | undefined,
): CustomFieldOperationDefinition {
  if (composedOperation === undefined) return definition;
  return {
    ...definition,
    request: {
      ...definition.request,
      body: composedOperation.request.body,
      inputSchema: composedOperation.request.inputSchema,
    },
    response: composedOperation.response ?? definition.response,
  };
}

function validatedMaxBatchSize(options: CustomFieldsHandlerOptions | undefined): number {
  const maximum = options?.maxBatchSize ?? CUSTOM_FIELDS_BATCH_MAX;
  if (!Number.isSafeInteger(maximum) || maximum < 1 || maximum > CUSTOM_FIELDS_BATCH_MAX) {
    throw new TypeError(`custom-field batch max must be between 1 and ${CUSTOM_FIELDS_BATCH_MAX}`);
  }
  return maximum;
}

export function createCustomFieldsWorkflowHandlers(
  transport: ExecutorTransport,
  options?: CustomFieldsHandlerOptions,
  composedRegistry?: Registry,
): CustomFieldsWorkflowHandlers {
  const maximum = validatedMaxBatchSize(options);
  const handlers: Record<string, CustomWorkflowHandler> = {};
  for (const baseDefinition of definitions) {
    handlers[baseDefinition.id] = async ({
      arguments: argumentsValue,
      accountId,
      signal,
      observer,
    }) => {
      const composedOperation = composedRegistry?.operations[baseDefinition.id];
      const definition = effectiveDefinition(baseDefinition, composedOperation);
      const identity = operationIdentityFromId(baseDefinition.id);
      let effectiveArguments: Record<string, unknown>;
      let correlation: CustomFieldResponseCorrelation | undefined;
      if (identity.method === 'GET') {
        effectiveArguments = assertArguments(definition, argumentsValue);
      } else {
        const normalized = normalizeMutationArguments(
          definition,
          argumentsValue,
          definition.request.inputSchema,
        );
        effectiveArguments = normalized.arguments;
        correlation = normalized.correlation;
      }
      const body = effectiveArguments['body'];
      if (Array.isArray(body) && body.length > maximum) {
        throw new ExecutorValidationError(`custom-field batch contains more than ${maximum} items`);
      }
      const request = compileCustomFieldsRequest(
        baseDefinition.id,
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
          result: parseCustomFieldsResponse(baseDefinition.id, response, correlation),
          dispatched,
        };
      } catch (error) {
        if (identity.method === 'GET') {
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

export const createCustomFieldWorkflowHandlers = createCustomFieldsWorkflowHandlers;

export const CUSTOM_FIELDS_DELETE_ACTION_FIELD_PATH = '/action';

function extractCustomFieldsMutationFieldPaths(
  argumentsValue: unknown,
  operation: RegistryOperation,
): readonly string[] {
  if (operation.metadata.id === customFieldsDeleteByIdId) {
    return normalizeMutatedFieldPaths([CUSTOM_FIELDS_DELETE_ACTION_FIELD_PATH]);
  }
  return collectBodyMutatedFieldPaths(argumentsValue);
}

export const customFieldsMutationFieldExtractors: Readonly<Record<string, MutationFieldExtractor>> =
  Object.freeze({
    [customFieldsUpdateId]: extractCustomFieldsMutationFieldPaths,
    [customFieldsUpdateByIdId]: extractCustomFieldsMutationFieldPaths,
    [customFieldsCreateId]: extractCustomFieldsMutationFieldPaths,
    [customFieldsDeleteByIdId]: extractCustomFieldsMutationFieldPaths,
  });
export const customFieldMutationFieldExtractors = customFieldsMutationFieldExtractors;
export const mutationFieldExtractors: MutationFieldExtractors = customFieldsMutationFieldExtractors;

export type CustomFieldsComposition = {
  readonly registry: Registry;
  readonly customWorkflowHandlers: CustomFieldsWorkflowHandlers;
  readonly mutationFieldExtractors: MutationFieldExtractors;
};
export type CustomFieldComposition = CustomFieldsComposition;

export function composeCustomFields(
  registry: Registry,
  transport: ExecutorTransport,
  options?: CustomFieldsHandlerOptions,
  overlayInput: unknown = customFieldsOverlayProjection,
): CustomFieldsComposition {
  const composedRegistry = composeCustomFieldsRegistry(registry, overlayInput);
  return Object.freeze({
    registry: composedRegistry,
    customWorkflowHandlers: createCustomFieldsWorkflowHandlers(
      transport,
      options,
      composedRegistry,
    ),
    mutationFieldExtractors: customFieldsMutationFieldExtractors,
  });
}

export const composeCustomField = composeCustomFields;
export const composeCustomFieldOperations = composeCustomFields;
export const customFieldsNormalizedOverlay = defaultOverlay;
export const customFieldOperationIds = customFieldsOperationIds;
