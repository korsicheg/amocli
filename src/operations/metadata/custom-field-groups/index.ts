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
  CUSTOM_FIELD_GROUPS_BATCH_MAX,
  CUSTOM_FIELD_GROUPS_COLLECTION_MAX,
  CUSTOM_FIELD_GROUPS_MAX_REQUEST_ID_LENGTH,
  CUSTOM_FIELD_GROUPS_CATALOG_ENTITY_TYPE_PREFIX,
  customFieldGroupEntityTypeSchema,
  customFieldGroupEntityTypes,
  customFieldGroupIdSchema,
  customFieldGroupNameSchema,
  customFieldGroupSortSchema,
  customFieldGroupsCreateId,
  customFieldGroupsDeleteByIdId,
  customFieldGroupsGetByIdId,
  customFieldGroupsListId,
  customFieldGroupsOverlayProjection,
  customFieldGroupsUpdateByIdId,
} from './overlay.js';

export {
  CUSTOM_FIELD_GROUPS_BATCH_MAX,
  CUSTOM_FIELD_GROUPS_COLLECTION_MAX,
  CUSTOM_FIELD_GROUPS_CATALOG_ENTITY_TYPE_PREFIX,
  CUSTOM_FIELD_GROUPS_MAX_REQUEST_ID_LENGTH,
  CUSTOM_FIELD_GROUPS_MAX_STRING_LENGTH,
  CustomFieldGroups_create,
  CustomFieldGroups_deleteById,
  CustomFieldGroups_getById,
  CustomFieldGroups_list,
  CustomFieldGroups_updateById,
  customFieldGroupCreateBodySchema,
  customFieldGroupCreateItemSchema,
  customFieldGroupCatalogEntityTypeSchema,
  customFieldGroupEntityTypeSchema,
  customFieldGroupEntityTypes,
  customFieldGroupIdSchema,
  customFieldGroupNameSchema,
  customFieldGroupRequestIdSchema,
  customFieldGroupSortSchema,
  customFieldGroupsCreateId,
  customFieldGroupsDeleteByIdId,
  customFieldGroupsGetByIdId,
  customFieldGroupsListId,
  customFieldGroupsOperationIds,
  customFieldGroupsOverlayProjection,
  customFieldGroupsUpdateByIdId,
  customFieldGroupUpdateByIdBodySchema,
} from './overlay.js';

export const customFieldGroupListOperationId = customFieldGroupsListId;
export const customFieldGroupGetByIdOperationId = customFieldGroupsGetByIdId;
export const customFieldGroupUpdateByIdOperationId = customFieldGroupsUpdateByIdId;
export const customFieldGroupCreateOperationId = customFieldGroupsCreateId;
export const customFieldGroupDeleteByIdOperationId = customFieldGroupsDeleteByIdId;
export const customFieldGroupsListOperationId = customFieldGroupsListId;
export const customFieldGroupsGetByIdOperationId = customFieldGroupsGetByIdId;
export const customFieldGroupsUpdateByIdOperationId = customFieldGroupsUpdateByIdId;
export const customFieldGroupsCreateOperationId = customFieldGroupsCreateId;
export const customFieldGroupsDeleteByIdOperationId = customFieldGroupsDeleteByIdId;

export const CUSTOM_FIELD_GROUPS_BATCH_DEFAULT = CUSTOM_FIELD_GROUPS_BATCH_MAX;
export const DEFAULT_CUSTOM_FIELD_GROUPS_BATCH_MAX = CUSTOM_FIELD_GROUPS_BATCH_MAX;
export const PROJECT_CUSTOM_FIELD_GROUPS_BATCH_MAX = CUSTOM_FIELD_GROUPS_BATCH_MAX;
export const CUSTOM_FIELD_GROUPS_DELETE_ACTION_FIELD_PATH = '/action';
export const CUSTOM_FIELD_GROUP_DELETE_ACTION_FIELD_PATH =
  CUSTOM_FIELD_GROUPS_DELETE_ACTION_FIELD_PATH;

const MAX_SAFE_ID = Number.MAX_SAFE_INTEGER;
const MAX_INT32 = 2_147_483_647;
const JSON_MEDIA_TYPE = 'application/json';
const GENERATED_REQUEST_ID_PREFIX = 'amocli-t14d-';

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
  maximum: CUSTOM_FIELD_GROUPS_COLLECTION_MAX,
};
const responseRequestIdSchema: JsonSchema = {
  type: 'string',
  minLength: 1,
  maxLength: CUSTOM_FIELD_GROUPS_MAX_REQUEST_ID_LENGTH,
};
const responseLinksSchema: JsonSchema = {
  type: 'object',
  additionalProperties: true,
};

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

function arraySchema(
  item: JsonSchema,
  minItems = 0,
  maxItems = CUSTOM_FIELD_GROUPS_COLLECTION_MAX,
): JsonSchema {
  return { type: 'array', items: item, minItems, maxItems };
}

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
  schema: customFieldGroupEntityTypeSchema,
};
const pathGroupId: RegistryParameter = {
  name: 'id',
  location: 'path',
  required: true,
  repeated: false,
  nullable: false,
  schema: customFieldGroupIdSchema,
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

const groupResponseProperties: Readonly<Record<string, JsonSchema>> = {
  id: customFieldGroupIdSchema,
  is_predefined: { type: 'boolean' },
  name: customFieldGroupNameSchema,
  sort: customFieldGroupSortSchema,
};
const groupResponseItemSchema: JsonSchema = objectSchema(groupResponseProperties, ['id'], true);
const groupCreateResultSchema: JsonSchema = objectSchema(
  {
    id: customFieldGroupIdSchema,
    name: customFieldGroupNameSchema,
    request_id: responseRequestIdSchema,
  },
  ['id'],
  true,
);
const groupListResponseSchema: JsonSchema = objectSchema(
  {
    _embedded: objectSchema({ groups: arraySchema(groupResponseItemSchema) }, [], true),
    _links: nullable(responseLinksSchema),
    _page: nullable(pageSchema),
  },
  [],
  true,
);
const groupCreateResponseSchema: JsonSchema = objectSchema(
  {
    _embedded: objectSchema(
      { groups: arraySchema(groupCreateResultSchema, 1, CUSTOM_FIELD_GROUPS_BATCH_MAX) },
      [],
      true,
    ),
    _links: nullable(responseLinksSchema),
  },
  [],
  true,
);
const emptyObjectResponseSchema: JsonSchema = objectSchema({}, [], true);

export const customFieldGroupResponseSchema = groupResponseItemSchema;
export const customFieldGroupListResponseSchema = groupListResponseSchema;
export const customFieldGroupCreateResponseSchema = groupCreateResponseSchema;
export const customFieldGroupDeleteResponseSchema = emptyObjectResponseSchema;

export type CustomFieldGroupOperationDefinition = {
  readonly id: OperationId;
  readonly request: {
    readonly parameters: readonly RegistryParameter[];
    readonly body: RegistryRequestBody | null;
    readonly inputSchema: JsonSchema;
    readonly queryStyle: 'scalar';
  };
  readonly response: RegistryResponseProjection;
};
export type CustomFieldGroupsOperationDefinition = CustomFieldGroupOperationDefinition;
export type CustomFieldGroupResponseValidator = (value: unknown) => ValidationResult;
export type CustomFieldGroupWorkflowHandlers = Readonly<Record<string, CustomWorkflowHandler>>;
export type CustomFieldGroupsWorkflowHandlers = CustomFieldGroupWorkflowHandlers;
export type CustomFieldGroupHandlerOptions = { readonly maxBatchSize?: number };
export type CustomFieldGroupsHandlerOptions = CustomFieldGroupHandlerOptions;

function definitionsForOverlay(
  overlay: NormalizedOverlay,
): readonly CustomFieldGroupOperationDefinition[] {
  const expected = [
    customFieldGroupsListId,
    customFieldGroupsGetByIdId,
    customFieldGroupsUpdateByIdId,
    customFieldGroupsCreateId,
    customFieldGroupsDeleteByIdId,
  ].sort();
  const actual = Object.keys(overlay.operations).sort();
  if (expected.length !== actual.length || expected.some((id, index) => id !== actual[index])) {
    throw new Error('custom-field-groups overlay must contain exactly the five group operations');
  }
  for (const operationId of expected) {
    if (overlay.operations[operationId]?.rawBody !== false) {
      throw new Error(`custom-field-groups overlay RAW_BODY projection is invalid: ${operationId}`);
    }
  }
  if (overlay.operations[customFieldGroupsListId]?.requestBodySchema !== undefined) {
    throw new Error('custom-field-groups list must remain bodyless');
  }
  if (overlay.operations[customFieldGroupsGetByIdId]?.requestBodySchema !== undefined) {
    throw new Error('custom-field-groups get-by-id must remain bodyless');
  }
  if (overlay.operations[customFieldGroupsDeleteByIdId]?.requestBodySchema !== undefined) {
    throw new Error('custom-field-groups deletion must remain bodyless');
  }
  const updateBody = overlay.operations[customFieldGroupsUpdateByIdId]?.requestBodySchema;
  const createBody = overlay.operations[customFieldGroupsCreateId]?.requestBodySchema;
  if (updateBody === undefined || createBody === undefined) {
    throw new Error('custom-field-groups mutation body projections are missing');
  }
  return [
    {
      id: customFieldGroupsListId,
      request: {
        parameters: listParameters,
        body: null,
        inputSchema: inputSchema(
          { entity_type: customFieldGroupEntityTypeSchema, limit: limitSchema, page: pageSchema },
          ['entity_type'],
        ),
        queryStyle: 'scalar',
      },
      response: { mediaType: JSON_MEDIA_TYPE, schema: groupListResponseSchema },
    },
    {
      id: customFieldGroupsGetByIdId,
      request: {
        parameters: [pathEntityType, pathGroupId],
        body: null,
        inputSchema: inputSchema(
          { entity_type: customFieldGroupEntityTypeSchema, id: customFieldGroupIdSchema },
          ['entity_type', 'id'],
        ),
        queryStyle: 'scalar',
      },
      response: { mediaType: JSON_MEDIA_TYPE, schema: groupResponseItemSchema },
    },
    {
      id: customFieldGroupsUpdateByIdId,
      request: {
        parameters: [pathEntityType, pathGroupId],
        body: jsonRequestBody(updateBody),
        inputSchema: inputSchema(
          {
            body: updateBody,
            entity_type: customFieldGroupEntityTypeSchema,
            id: customFieldGroupIdSchema,
          },
          ['body', 'entity_type', 'id'],
        ),
        queryStyle: 'scalar',
      },
      response: { mediaType: JSON_MEDIA_TYPE, schema: emptyObjectResponseSchema },
    },
    {
      id: customFieldGroupsCreateId,
      request: {
        parameters: [pathEntityType],
        body: jsonRequestBody(createBody),
        inputSchema: inputSchema(
          { body: createBody, entity_type: customFieldGroupEntityTypeSchema },
          ['body', 'entity_type'],
        ),
        queryStyle: 'scalar',
      },
      response: { mediaType: JSON_MEDIA_TYPE, schema: groupCreateResponseSchema },
    },
    {
      id: customFieldGroupsDeleteByIdId,
      request: {
        parameters: [pathEntityType, pathGroupId],
        body: null,
        inputSchema: inputSchema(
          { entity_type: customFieldGroupEntityTypeSchema, id: customFieldGroupIdSchema },
          ['entity_type', 'id'],
        ),
        queryStyle: 'scalar',
      },
      response: { mediaType: JSON_MEDIA_TYPE, schema: emptyObjectResponseSchema },
    },
  ];
}

export function normalizeCustomFieldGroupsOverlay(
  input: unknown = customFieldGroupsOverlayProjection,
): NormalizedOverlay {
  const normalized = normalizeOverlay(input, 't14d-custom-field-groups');
  definitionsForOverlay(normalized);
  return normalized;
}

export const normalizeCustomFieldGroupOverlay = normalizeCustomFieldGroupsOverlay;

const defaultOverlay = normalizeCustomFieldGroupsOverlay();
const definitions = definitionsForOverlay(defaultOverlay);

function keyed<T extends { readonly id: string }>(
  items: readonly T[],
): Readonly<Record<string, T>> {
  const result: Record<string, T> = {};
  for (const item of items) result[item.id] = item;
  return Object.freeze(result);
}

export const customFieldGroupOperationDefinitions = keyed(definitions);
export const customFieldGroupsOperationDefinitions = customFieldGroupOperationDefinitions;
export const customFieldGroupArgumentSchemas = Object.freeze(
  Object.fromEntries(
    definitions.map((definition) => [definition.id, definition.request.inputSchema]),
  ),
) as Readonly<Record<string, JsonSchema>>;
export const customFieldGroupsArgumentSchemas = customFieldGroupArgumentSchemas;
export const customFieldGroupResponseValidators = Object.freeze(
  Object.fromEntries(
    definitions.map((definition) => [
      definition.id,
      (value: unknown) => validateJsonValue(value, definition.response.schema),
    ]),
  ),
) as Readonly<Record<string, CustomFieldGroupResponseValidator>>;
export const customFieldGroupsResponseValidators = customFieldGroupResponseValidators;

export function customFieldGroupOperationDefinition(
  operationId: unknown,
): CustomFieldGroupOperationDefinition {
  const parsed = OperationIdSchema.safeParse(operationId);
  if (!parsed.success) throw new TypeError('custom-field-group operation ID is invalid');
  const definition = customFieldGroupOperationDefinitions[parsed.data];
  if (definition === undefined) {
    throw new TypeError(`custom-field-group operation is not defined: ${parsed.data}`);
  }
  return definition;
}

export const customFieldGroupsOperationDefinition = customFieldGroupOperationDefinition;

function definitionPath(definition: CustomFieldGroupOperationDefinition): string {
  return operationIdentityFromId(definition.id).path;
}

function expectedRisk(definition: CustomFieldGroupOperationDefinition): {
  readonly method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  readonly effect: 'read' | 'create-or-action' | 'update' | 'delete-or-unlink';
  readonly confirmation: 'never' | 'conditional' | 'required';
  readonly level: 'low' | 'medium' | 'high';
  readonly reversible: boolean;
  readonly blastRadius: 'single' | 'batch-or-account';
  readonly externalEffect: 'none' | 'internal-crm-change';
} {
  const method = operationIdentityFromId(definition.id).method;
  if (method !== 'GET' && method !== 'POST' && method !== 'PATCH' && method !== 'DELETE') {
    throw new Error(`custom-field-group operation method is not callable: ${definition.id}`);
  }
  if (method === 'GET') {
    return {
      method,
      effect: 'read',
      confirmation: 'never',
      level: 'low',
      reversible: true,
      blastRadius: 'single',
      externalEffect: 'none',
    };
  }
  if (method === 'DELETE') {
    return {
      method,
      effect: 'delete-or-unlink',
      confirmation: 'required',
      level: 'high',
      reversible: false,
      blastRadius: 'single',
      externalEffect: 'internal-crm-change',
    };
  }
  if (method === 'POST') {
    return {
      method,
      effect: 'create-or-action',
      confirmation: 'conditional',
      level: 'medium',
      reversible: true,
      blastRadius: 'batch-or-account',
      externalEffect: 'internal-crm-change',
    };
  }
  return {
    method,
    effect: 'update',
    confirmation: 'conditional',
    level: 'medium',
    reversible: true,
    blastRadius: 'single',
    externalEffect: 'internal-crm-change',
  };
}

export function composeCustomFieldGroupOperation(
  operation: RegistryOperation,
  definition: CustomFieldGroupOperationDefinition,
): RegistryOperation {
  if (operation.metadata.id !== definition.id) {
    throw new Error(`custom-field-group operation definition does not match ${definition.id}`);
  }
  const identity = operationIdentityFromId(definition.id);
  const risk = expectedRisk(definition);
  if (
    identity.product !== 'amocrm' ||
    identity.service !== 'crm' ||
    identity.method !== risk.method ||
    operation.metadata.family !== 'custom-fields' ||
    operation.metadata.path !== definitionPath(definition) ||
    operation.metadata.method !== risk.method ||
    operation.metadata.risk.effect !== risk.effect ||
    operation.metadata.risk.confirmation !== risk.confirmation ||
    operation.metadata.risk.level !== risk.level ||
    operation.metadata.risk.reversible !== risk.reversible ||
    operation.metadata.risk.blastRadius !== risk.blastRadius ||
    operation.metadata.risk.externalEffect !== risk.externalEffect
  ) {
    throw new Error(`custom-field-group operation risk or path is not owned: ${definition.id}`);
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

export const composeCustomFieldGroupsOperation = composeCustomFieldGroupOperation;

export function composeCustomFieldGroupsRegistry(
  registry: Registry,
  overlayInput: unknown = customFieldGroupsOverlayProjection,
): Registry {
  const overlay = normalizeCustomFieldGroupsOverlay(overlayInput);
  const operations: Record<string, RegistryOperation> = { ...registry.operations };
  for (const definition of definitionsForOverlay(overlay)) {
    const operation = operations[definition.id];
    if (operation === undefined) {
      throw new Error(`custom-field-group operation is missing: ${definition.id}`);
    }
    operations[definition.id] = composeCustomFieldGroupOperation(operation, definition);
  }
  return { ...registry, operations };
}

export const composeCustomFieldGroupRegistry = composeCustomFieldGroupsRegistry;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function assertArguments(
  definition: CustomFieldGroupOperationDefinition,
  value: unknown,
  inputSchema = definition.request.inputSchema,
): Record<string, unknown> {
  if (!validateJsonValue(value, inputSchema).success || !isRecord(value)) {
    throw new ExecutorValidationError('custom-field-group arguments are invalid');
  }
  return value;
}

type CustomFieldGroupEntityType =
  | (typeof customFieldGroupEntityTypes)[number]
  | `${typeof CUSTOM_FIELD_GROUPS_CATALOG_ENTITY_TYPE_PREFIX}${string}`;

function assertEntityType(value: unknown): CustomFieldGroupEntityType {
  if (
    typeof value === 'string' &&
    (customFieldGroupEntityTypes as readonly string[]).includes(value)
  ) {
    return value as (typeof customFieldGroupEntityTypes)[number];
  }
  if (
    typeof value === 'string' &&
    value.startsWith(CUSTOM_FIELD_GROUPS_CATALOG_ENTITY_TYPE_PREFIX)
  ) {
    const catalogId = value.slice(CUSTOM_FIELD_GROUPS_CATALOG_ENTITY_TYPE_PREFIX.length);
    if (/^[1-9][0-9]*$/u.test(catalogId)) {
      return value as `${typeof CUSTOM_FIELD_GROUPS_CATALOG_ENTITY_TYPE_PREFIX}${string}`;
    }
  }
  throw new ExecutorValidationError(
    'entity_type must be an allowed custom-field-group entity type',
  );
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

function compileEntityTypePath(value: CustomFieldGroupEntityType): string {
  if (!value.startsWith(CUSTOM_FIELD_GROUPS_CATALOG_ENTITY_TYPE_PREFIX)) {
    return encodeURIComponent(value);
  }
  const catalogId = value.slice(CUSTOM_FIELD_GROUPS_CATALOG_ENTITY_TYPE_PREFIX.length);
  return `catalogs/${catalogId}`;
}

function compilePath(
  definition: CustomFieldGroupOperationDefinition,
  args: Record<string, unknown>,
): string {
  let path = definitionPath(definition);
  for (const parameter of definition.request.parameters) {
    if (parameter.location !== 'path') continue;
    const value = args[parameter.name];
    if (value === undefined) {
      throw new ExecutorValidationError(`path parameter ${parameter.name} is missing`);
    }
    const replacement =
      parameter.name === 'entity_type'
        ? compileEntityTypePath(assertEntityType(value))
        : encodeURIComponent(String(assertPositiveId(value, parameter.name)));
    path = path.replaceAll(`{${parameter.name}}`, replacement);
  }
  if (path.includes('{') || path.includes('}')) {
    throw new ExecutorValidationError('custom-field-group path is unresolved');
  }
  return path;
}

function serializeBody(value: unknown): string {
  try {
    const serialized = JSON.stringify(value);
    if (serialized === undefined) throw new Error('undefined');
    return serialized;
  } catch {
    throw new ExecutorValidationError('custom-field-group request body cannot be serialized');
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
export const customFieldGroupsReadRetryPolicy = readRetryPolicy;

export type CustomFieldGroupResponseCorrelation =
  | {
      readonly kind: 'create';
      readonly count: number;
      readonly requestIds: readonly { readonly requestId: string; readonly provided: boolean }[];
    }
  | {
      readonly kind: 'update-by-id';
      readonly entityId: number;
    };

function correlateCreateArguments(
  argumentsValue: unknown,
  inputSchema: JsonSchema,
): {
  readonly arguments: Record<string, unknown>;
  readonly correlation: CustomFieldGroupResponseCorrelation;
} {
  const args = assertArguments(
    customFieldGroupOperationDefinitions[customFieldGroupsCreateId]!,
    argumentsValue,
    inputSchema,
  );
  const body = args['body'];
  if (!Array.isArray(body))
    throw new ExecutorValidationError('custom-field-group create body must be an array');
  const seen = new Set<string>();
  const requestIds: { requestId: string; provided: boolean }[] = [];
  const correlatedBody = body.map((item, index) => {
    if (!isRecord(item))
      throw new ExecutorValidationError('custom-field-group create item is invalid');
    const provided = item['request_id'] !== undefined;
    const requestId = provided ? item['request_id'] : `${GENERATED_REQUEST_ID_PREFIX}${index + 1}`;
    if (typeof requestId !== 'string' || requestId.length === 0) {
      throw new ExecutorValidationError('custom-field-group request_id is invalid');
    }
    if (seen.has(requestId)) {
      throw new ExecutorValidationError('custom-field-group request_id values must be unique');
    }
    seen.add(requestId);
    requestIds.push({ requestId, provided });
    return provided ? item : { ...item, request_id: requestId };
  });
  return {
    arguments: { ...args, body: correlatedBody },
    correlation: { kind: 'create', count: body.length, requestIds },
  };
}

function normalizeMutationArguments(
  definition: CustomFieldGroupOperationDefinition,
  value: unknown,
  inputSchema: JsonSchema,
): {
  readonly arguments: Record<string, unknown>;
  readonly correlation?: CustomFieldGroupResponseCorrelation;
} {
  if (definition.id === customFieldGroupsCreateId)
    return correlateCreateArguments(value, inputSchema);
  const args = assertArguments(definition, value, inputSchema);
  if (definition.id === customFieldGroupsUpdateByIdId) {
    return {
      arguments: args,
      correlation: { kind: 'update-by-id', entityId: assertPositiveId(args['id'], 'id') },
    };
  }
  return { arguments: args };
}

export function compileCustomFieldGroupsRequest(
  operationId: unknown,
  argumentsValue: unknown,
  accountId: AccountId,
  signal: AbortSignal,
  composedOperation?: RegistryOperation,
): TransportRequest {
  const definition = customFieldGroupOperationDefinition(operationId);
  const inputSchema = composedOperation?.request.inputSchema ?? definition.request.inputSchema;
  if (!validateJsonValue(argumentsValue, inputSchema).success || !isRecord(argumentsValue)) {
    throw new ExecutorValidationError('custom-field-group arguments are invalid');
  }
  const identity = operationIdentityFromId(definition.id);
  const args =
    identity.method === 'POST'
      ? correlateCreateArguments(argumentsValue, inputSchema).arguments
      : argumentsValue;
  if (
    identity.method !== 'GET' &&
    identity.method !== 'POST' &&
    identity.method !== 'PATCH' &&
    identity.method !== 'DELETE'
  ) {
    throw new ExecutorValidationError('custom-field-group operation method is not callable');
  }
  const query = new URLSearchParams();
  for (const parameter of definition.request.parameters) {
    if (parameter.location !== 'query') continue;
    const value = args[parameter.name];
    if (value !== undefined) query.append(parameter.name, scalarQueryValue(value, parameter.name));
  }
  const requestBody = composedOperation?.request.body ?? definition.request.body;
  const body = requestBody === null ? undefined : serializeBody(args['body']);
  return {
    accountId,
    method: identity.method,
    path: compilePath(definition, args),
    effect:
      composedOperation?.metadata.risk.effect ??
      (identity.method === 'GET'
        ? 'read'
        : identity.method === 'POST'
          ? 'create-or-action'
          : identity.method === 'DELETE'
            ? 'delete-or-unlink'
            : 'update'),
    operationId: definition.id,
    signal,
    headers: {
      accept: composedOperation?.response?.mediaType ?? definition.response.mediaType,
      ...(body === undefined ? {} : { 'content-type': requestBody?.mediaType ?? JSON_MEDIA_TYPE }),
    },
    ...(body === undefined ? {} : { body }),
    ...(query.size === 0 ? {} : { query }),
    ...(identity.method === 'GET' ? { retryPolicy: readRetryPolicy } : {}),
  };
}

export const compileCustomFieldGroupRequest = compileCustomFieldGroupsRequest;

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

function groupResponseItems(value: unknown): readonly Record<string, unknown>[] {
  if (!isRecord(value)) return [];
  const embedded = value['_embedded'];
  if (!isRecord(embedded) || !Array.isArray(embedded['groups'])) return [];
  return embedded['groups'].filter(isRecord);
}

function responseRequestIdKey(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function assertBatchCorrelation(
  items: readonly Record<string, unknown>[],
  correlation: Extract<CustomFieldGroupResponseCorrelation, { readonly kind: 'create' }>,
): void {
  if (items.length !== correlation.count)
    throw new Error('custom-field-group response count does not match the submitted batch');
  const expectedIds = correlation.requestIds.map(({ requestId }) => requestId);
  if (new Set(expectedIds).size !== expectedIds.length)
    throw new Error('custom-field-group request IDs are not unique');
  const actualIds = items.map((item) => responseRequestIdKey(item['request_id']));
  if (actualIds.some((requestId) => requestId === undefined))
    throw new Error('custom-field-group response request ID is missing');
  const actual = actualIds as readonly string[];
  if (new Set(actual).size !== actual.length)
    throw new Error('custom-field-group response request IDs are not unique');
  items.forEach((item, index) => {
    const expected = correlation.requestIds[index];
    const actualId = actual[index];
    if (expected === undefined || actualId === undefined)
      throw new Error('custom-field-group response correlation is incomplete');
    if (expected.provided && actualId !== expected.requestId)
      throw new Error('custom-field-group response request IDs do not match the submitted batch');
    if (!expected.provided && actualId !== expected.requestId && actualId !== String(index))
      throw new Error(
        'custom-field-group response ordinal correlation does not match the submitted batch',
      );
  });
}

function assertResponseCorrelation(
  value: unknown,
  correlation: CustomFieldGroupResponseCorrelation | undefined,
): void {
  if (correlation === undefined) return;
  if (correlation.kind === 'create') {
    assertBatchCorrelation(groupResponseItems(value), correlation);
    return;
  }
  if (!isRecord(value) || !Object.hasOwn(value, 'id')) return;
  if (value['id'] !== correlation.entityId)
    throw new Error('custom-field-group response ID does not match the submitted target');
}

export function parseCustomFieldGroupsResponse(
  operationId: unknown,
  response: BoundedHttpResponse,
  correlation?: CustomFieldGroupResponseCorrelation,
): ResultEnvelope {
  const definition = customFieldGroupOperationDefinition(operationId);
  const identity = operationIdentityFromId(definition.id);
  const read = identity.method === 'GET';
  const error = responseError(response, read);
  if (error !== undefined) return errorResult(definition.id, error);
  if (response.body.byteLength === 0) {
    if (read || (identity.method === 'DELETE' && response.status === 204))
      return successResult(definition.id);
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
  const validator = customFieldGroupResponseValidators[definition.id];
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

export const parseCustomFieldGroupResponse = parseCustomFieldGroupsResponse;

function effectiveDefinition(
  definition: CustomFieldGroupOperationDefinition,
  composedOperation: RegistryOperation | undefined,
): CustomFieldGroupOperationDefinition {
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

function validatedMaxBatchSize(options: CustomFieldGroupHandlerOptions | undefined): number {
  const maximum = options?.maxBatchSize ?? CUSTOM_FIELD_GROUPS_BATCH_MAX;
  if (!Number.isSafeInteger(maximum) || maximum < 1 || maximum > CUSTOM_FIELD_GROUPS_BATCH_MAX) {
    throw new TypeError(
      `custom-field-group batch max must be between 1 and ${CUSTOM_FIELD_GROUPS_BATCH_MAX}`,
    );
  }
  return maximum;
}

export function createCustomFieldGroupsWorkflowHandlers(
  transport: ExecutorTransport,
  options?: CustomFieldGroupHandlerOptions,
  composedRegistry?: Registry,
): CustomFieldGroupWorkflowHandlers {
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
      let correlation: CustomFieldGroupResponseCorrelation | undefined;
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
        throw new ExecutorValidationError(
          `custom-field-group batch contains more than ${maximum} items`,
        );
      }
      const request = compileCustomFieldGroupsRequest(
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
          result: parseCustomFieldGroupsResponse(baseDefinition.id, response, correlation),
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

export const createCustomFieldGroupWorkflowHandlers = createCustomFieldGroupsWorkflowHandlers;

export const customFieldGroupsMutationFieldExtractors: Readonly<
  Record<string, MutationFieldExtractor>
> = Object.freeze({
  [customFieldGroupsUpdateByIdId]: collectBodyMutatedFieldPaths,
  [customFieldGroupsCreateId]: collectBodyMutatedFieldPaths,
  [customFieldGroupsDeleteByIdId]: () =>
    normalizeMutatedFieldPaths([CUSTOM_FIELD_GROUPS_DELETE_ACTION_FIELD_PATH]),
});
export const customFieldGroupMutationFieldExtractors = customFieldGroupsMutationFieldExtractors;
export const mutationFieldExtractors: MutationFieldExtractors =
  customFieldGroupsMutationFieldExtractors;

export type CustomFieldGroupsComposition = {
  readonly registry: Registry;
  readonly customWorkflowHandlers: CustomFieldGroupWorkflowHandlers;
  readonly mutationFieldExtractors: MutationFieldExtractors;
};
export type CustomFieldGroupComposition = CustomFieldGroupsComposition;

export function composeCustomFieldGroups(
  registry: Registry,
  transport: ExecutorTransport,
  options?: CustomFieldGroupHandlerOptions,
  overlayInput: unknown = customFieldGroupsOverlayProjection,
): CustomFieldGroupsComposition {
  const composedRegistry = composeCustomFieldGroupsRegistry(registry, overlayInput);
  return Object.freeze({
    registry: composedRegistry,
    customWorkflowHandlers: createCustomFieldGroupsWorkflowHandlers(
      transport,
      options,
      composedRegistry,
    ),
    mutationFieldExtractors: customFieldGroupsMutationFieldExtractors,
  });
}

export const composeCustomFieldGroup = composeCustomFieldGroups;
export const composeCustomFieldGroupOperations = composeCustomFieldGroups;
export const composeCustomFieldGroupsOperations = composeCustomFieldGroups;
export const customFieldGroupsNormalizedOverlay = defaultOverlay;
