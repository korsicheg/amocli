import {
  OperationIdSchema,
  operationIdentityFromId,
  type OperationId,
} from '../../../contracts/operation.js';
import type { AccountId } from '../../../contracts/account.js';
import { JsonValueSchema } from '../../../contracts/request.js';
import {
  ERROR_CODES,
  errorResult,
  redactResult,
  successResult,
  type NormalizedError,
  type ResultEnvelope,
} from '../../../contracts/result.js';
import { executorError, ExecutorValidationError } from '../../../executor/errors.js';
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
  USERS_CREATE_BATCH_MAX,
  USERS_CREATE_MAX_BATCH_SIZE,
  USERS_CREATE_MAX_REQUEST_ID_LENGTH,
  USERS_CREATE_MAX_RIGHTS_PROPERTIES,
  USERS_CREATE_MAX_TEXT_LENGTH,
  USERS_CREATE_PATH,
  usersCreateCompaniesRightsSchema,
  usersCreateContactsRightsSchema,
  usersCreateEmailSchema,
  usersCreateId,
  usersCreateLangSchema,
  usersCreateLeadsRightsSchema,
  usersCreateNameSchema,
  usersCreateOverlayProjection,
  usersCreateRequestIdSchema,
  usersCreateStatusRightSchema,
  usersCreateTasksRightsSchema,
  usersWriteOverlayProjection,
} from './overlay.js';

export {
  DEFAULT_USERS_BATCH_MAX,
  PROJECT_USERS_BATCH_MAX,
  USERS_BATCH_MAX,
  USERS_CREATE_BATCH_MAX,
  USERS_CREATE_MAX_BATCH_SIZE,
  USERS_CREATE_MAX_REQUEST_ID_LENGTH,
  USERS_CREATE_MAX_RIGHTS_PROPERTIES,
  USERS_CREATE_MAX_TEXT_LENGTH,
  USERS_CREATE_NAME_MAX_LENGTH,
  USERS_CREATE_NAME_PATTERN,
  USERS_CREATE_PASSWORD_MIN_LENGTH,
  USERS_CREATE_PASSWORD_PATTERN,
  USERS_CREATE_LANG_VALUES,
  USERS_CREATE_RIGHTS_ACTION_VALUES,
  USERS_CREATE_RIGHTS_ADD_VALUES,
  USERS_CREATE_RIGHTS_STATUS_VALUES,
  USERS_CREATE_ENTITY_RIGHT_ACTIONS,
  USERS_CREATE_TASK_RIGHT_ACTIONS,
  USERS_CREATE_STATUS_RIGHT_ACTIONS,
  USERS_CREATE_PATH,
  Users_create,
  userCreateId,
  usersCreateOperationId,
  usersCreateBodySchema,
  usersCreateCompaniesRightsSchema,
  usersCreateContactsRightsSchema,
  usersCreateEmailSchema,
  usersCreateId,
  usersCreateItemSchema,
  usersCreateLangSchema,
  usersCreateLeadsRightsSchema,
  usersCreateNameSchema,
  usersCreateOverlayProjection,
  usersCreatePasswordSchema,
  usersCreateRequestBodySchema,
  usersCreateRequestIdSchema,
  usersCreateRightsSchema,
  usersCreateStatusRightSchema,
  usersCreateStatusRightsValuesSchema,
  usersCreateTasksRightsSchema,
  usersCreateOperationIds,
  usersOperationIds,
  usersWriteOperationIds,
  usersWriteOverlayProjection,
} from './overlay.js';

const MAX_SAFE_ID = Number.MAX_SAFE_INTEGER;
const MAX_INT32 = 2_147_483_647;
const JSON_MEDIA_TYPE = 'application/json';
const HAL_JSON_MEDIA_TYPE = 'application/hal+json';
const GENERATED_REQUEST_ID_PREFIX = 'amocli-t18b-';

const positiveIdSchema: JsonSchema = {
  type: 'integer',
  format: 'int64',
  minimum: 1,
  maximum: MAX_SAFE_ID,
};

const nonNegativeInt32Schema: JsonSchema = {
  type: 'integer',
  format: 'int32',
  minimum: 0,
  maximum: MAX_INT32,
};

const textSchema: JsonSchema = {
  type: 'string',
  minLength: 1,
  maxLength: USERS_CREATE_MAX_TEXT_LENGTH,
};

const nullableTextSchema: JsonSchema = {
  anyOf: [textSchema, { type: 'null' }],
};

const responseStatusRightSchema: JsonSchema = usersCreateStatusRightSchema;

const responseRightsSchema: JsonSchema = {
  type: 'object',
  properties: {
    catalog_access: { type: 'boolean' },
    companies: usersCreateCompaniesRightsSchema,
    contacts: usersCreateContactsRightsSchema,
    group_id: { anyOf: [positiveIdSchema, { type: 'null' }] },
    is_active: { type: 'boolean' },
    is_admin: { type: 'boolean' },
    is_free: { type: 'boolean' },
    leads: usersCreateLeadsRightsSchema,
    mail_access: { type: 'boolean' },
    role_id: { anyOf: [positiveIdSchema, { type: 'null' }] },
    status_rights: {
      anyOf: [
        {
          type: 'array',
          maxItems: USERS_CREATE_MAX_RIGHTS_PROPERTIES,
          items: responseStatusRightSchema,
        },
        { type: 'null' },
      ],
    },
    tasks: usersCreateTasksRightsSchema,
  },
  required: [],
  additionalProperties: true,
  maxProperties: USERS_CREATE_MAX_RIGHTS_PROPERTIES,
};

const responseGroupSchema: JsonSchema = {
  type: 'object',
  properties: {
    id: positiveIdSchema,
    name: usersCreateNameSchema,
    uuid: textSchema,
  },
  required: ['id'],
  additionalProperties: true,
};

const responseRoleSchema: JsonSchema = {
  type: 'object',
  properties: {
    _embedded: {
      type: 'object',
      properties: {
        users: {
          type: 'array',
          maxItems: USERS_CREATE_MAX_RIGHTS_PROPERTIES,
          items: {
            type: 'object',
            properties: { id: positiveIdSchema },
            required: ['id'],
            additionalProperties: true,
          },
        },
      },
      required: [],
      additionalProperties: true,
      maxProperties: USERS_CREATE_MAX_RIGHTS_PROPERTIES,
    },
    _links: { type: 'object', additionalProperties: true },
    id: positiveIdSchema,
    name: usersCreateNameSchema,
    rights: responseRightsSchema,
  },
  required: ['id'],
  additionalProperties: true,
};

const responseEmbeddedSchema: JsonSchema = {
  type: 'object',
  properties: {
    groups: {
      type: 'array',
      maxItems: USERS_CREATE_MAX_RIGHTS_PROPERTIES,
      items: responseGroupSchema,
    },
    roles: {
      type: 'array',
      maxItems: USERS_CREATE_MAX_RIGHTS_PROPERTIES,
      items: responseRoleSchema,
    },
  },
  required: [],
  additionalProperties: true,
  maxProperties: USERS_CREATE_MAX_RIGHTS_PROPERTIES,
};

const responseUserItemSchema: JsonSchema = {
  type: 'object',
  properties: {
    _embedded: responseEmbeddedSchema,
    _links: { type: 'object', additionalProperties: true },
    amojo_id: nullableTextSchema,
    email: usersCreateEmailSchema,
    id: positiveIdSchema,
    lang: usersCreateLangSchema,
    name: usersCreateNameSchema,
    phone_number: nullableTextSchema,
    request_id: usersCreateRequestIdSchema,
    rights: responseRightsSchema,
    user_rank: nullableTextSchema,
    uuid: nullableTextSchema,
  },
  required: ['id'],
  additionalProperties: true,
  maxProperties: USERS_CREATE_MAX_RIGHTS_PROPERTIES,
};

export const usersCreateResponseSchema: JsonSchema = {
  type: 'object',
  properties: {
    _embedded: {
      type: 'object',
      properties: {
        users: {
          type: 'array',
          minItems: 1,
          maxItems: USERS_CREATE_BATCH_MAX,
          items: responseUserItemSchema,
        },
      },
      required: ['users'],
      additionalProperties: true,
      maxProperties: USERS_CREATE_MAX_RIGHTS_PROPERTIES,
    },
    _links: { type: 'object', additionalProperties: true },
    _total_items: nonNegativeInt32Schema,
  },
  required: ['_embedded'],
  additionalProperties: true,
  maxProperties: USERS_CREATE_MAX_RIGHTS_PROPERTIES,
};

export const usersCreateResponseProjection: RegistryResponseProjection = {
  mediaType: HAL_JSON_MEDIA_TYPE,
  schema: usersCreateResponseSchema,
};
const responseProjection = usersCreateResponseProjection;

export type UsersCreateOperationDefinition = {
  readonly id: OperationId;
  readonly request: {
    readonly parameters: readonly RegistryParameter[];
    readonly body: RegistryRequestBody;
    readonly inputSchema: JsonSchema;
  };
  readonly response: RegistryResponseProjection;
};
export type UsersWriteOperationDefinition = UsersCreateOperationDefinition;
export type UsersCreateResponseValidator = (value: unknown) => ValidationResult;
export type UsersWriteResponseValidator = UsersCreateResponseValidator;
export type UsersCreateWorkflowHandlers = Readonly<Record<string, CustomWorkflowHandler>>;
export type UsersWriteWorkflowHandlers = UsersCreateWorkflowHandlers;
export type UsersCreateHandlerOptions = { readonly maxBatchSize?: number };
export type UsersWriteHandlerOptions = UsersCreateHandlerOptions;

function objectSchema(
  properties: Readonly<Record<string, JsonSchema>>,
  required: readonly string[] = [],
): JsonSchema {
  return {
    type: 'object',
    properties,
    required,
    additionalProperties: false,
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

function inputSchema(body: JsonSchema): JsonSchema {
  return objectSchema({ body }, ['body']);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function bodySchemaFromOverlay(overlay: NormalizedOverlay): JsonSchema {
  const schema = overlay.operations[usersCreateId]?.requestBodySchema;
  if (schema === undefined) throw new Error('users-create overlay request body schema is missing');
  if (typeof schema === 'boolean' || !isRecord(schema) || schema.type !== 'array') {
    throw new Error('users-create body schema must be an array schema');
  }
  if (
    typeof schema.maxItems !== 'number' ||
    !Number.isSafeInteger(schema.maxItems) ||
    schema.maxItems !== USERS_CREATE_BATCH_MAX
  ) {
    throw new Error(
      `users-create body schema must cap the batch exactly at ${USERS_CREATE_BATCH_MAX}`,
    );
  }
  return schema;
}

function definitionsForOverlay(
  overlay: NormalizedOverlay,
): readonly UsersCreateOperationDefinition[] {
  const actual = Object.keys(overlay.operations);
  if (actual.length !== 1 || actual[0] !== usersCreateId) {
    throw new Error('users-create overlay must contain exactly the operation');
  }
  const bodySchema = bodySchemaFromOverlay(overlay);
  if (overlay.operations[usersCreateId]?.rawBody !== false) {
    throw new Error('users-create overlay must disable raw body handling');
  }
  return [
    {
      id: usersCreateId,
      request: {
        parameters: [],
        body: jsonBody(bodySchema),
        inputSchema: inputSchema(bodySchema),
      },
      response: responseProjection,
    },
  ];
}

export function normalizeUsersCreateOverlay(
  input: unknown = usersCreateOverlayProjection,
): NormalizedOverlay {
  const normalized = normalizeOverlay(input, 't18b-users-write');
  definitionsForOverlay(normalized);
  return normalized;
}

export const normalizeUsersWriteOverlay = normalizeUsersCreateOverlay;
export const normalizeUserCreateOverlay = normalizeUsersCreateOverlay;

const defaultOverlay = normalizeUsersCreateOverlay();
const definitions = definitionsForOverlay(defaultOverlay);

function keyed<T extends { readonly id: string }>(
  items: readonly T[],
): Readonly<Record<string, T>> {
  const result: Record<string, T> = {};
  for (const item of items) result[item.id] = item;
  return Object.freeze(result);
}

export const usersCreateOperationDefinitions = keyed(definitions);
export const usersWriteOperationDefinitions = usersCreateOperationDefinitions;
export const userOperationDefinitions = usersCreateOperationDefinitions;
export const usersOperationDefinitions = usersCreateOperationDefinitions;

export const usersCreateArgumentSchemas = Object.freeze(
  Object.fromEntries(
    definitions.map((definition) => [definition.id, definition.request.inputSchema]),
  ),
) as Readonly<Record<string, JsonSchema>>;
export const usersWriteArgumentSchemas = usersCreateArgumentSchemas;
export const userArgumentSchemas = usersCreateArgumentSchemas;
export const usersArgumentSchemas = usersCreateArgumentSchemas;

export const usersCreateResponseValidators = Object.freeze(
  Object.fromEntries(
    definitions.map((definition) => [
      definition.id,
      (value: unknown) => validateJsonValue(value, definition.response.schema),
    ]),
  ),
) as Readonly<Record<string, UsersCreateResponseValidator>>;
export const usersWriteResponseValidators = usersCreateResponseValidators;
export const userResponseValidators = usersCreateResponseValidators;
export const usersResponseValidators = usersCreateResponseValidators;

export function usersCreateOperationDefinition(
  operationId: unknown,
): UsersCreateOperationDefinition {
  const parsed = OperationIdSchema.safeParse(operationId);
  if (!parsed.success) throw new TypeError('users-create operation ID is invalid');
  const definition = usersCreateOperationDefinitions[parsed.data];
  if (definition === undefined) {
    throw new TypeError(`users-create operation is not defined: ${parsed.data}`);
  }
  return definition;
}

export const usersWriteOperationDefinition = usersCreateOperationDefinition;
export const userCreateOperationDefinition = usersCreateOperationDefinition;
export const userOperationDefinition = usersCreateOperationDefinition;

function definitionPath(definition: UsersCreateOperationDefinition): string {
  return operationIdentityFromId(definition.id).path;
}

export function composeUsersCreateOperation(
  operation: RegistryOperation,
  definition: UsersCreateOperationDefinition,
): RegistryOperation {
  if (operation.metadata.id !== definition.id) {
    throw new Error(`users-create operation definition does not match ${operation.metadata.id}`);
  }
  const identity = operationIdentityFromId(definition.id);
  const risk = operation.metadata.risk;
  if (
    !operation.dispatchable ||
    identity.product !== 'amocrm' ||
    identity.service !== 'crm' ||
    identity.method !== 'POST' ||
    operation.metadata.family !== 'users-roles' ||
    operation.metadata.method !== 'POST' ||
    operation.metadata.path !== definitionPath(definition) ||
    operation.metadata.availability !== 'documented' ||
    operation.metadata.scope !== 'included' ||
    risk.effect !== 'create-or-action' ||
    risk.level !== 'high' ||
    risk.confirmation !== 'required' ||
    risk.blastRadius !== 'account' ||
    risk.externalEffect !== 'account-configuration-change' ||
    risk.reversible !== true
  ) {
    throw new Error(`users-create operation risk or path is not owned: ${definition.id}`);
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

export const composeUsersWriteOperation = composeUsersCreateOperation;
export const composeUserCreateOperation = composeUsersCreateOperation;

export function composeUsersCreateRegistry(
  registry: Registry,
  overlayInput: unknown = usersCreateOverlayProjection,
): Registry {
  const overlay = normalizeUsersCreateOverlay(overlayInput);
  const operations: Record<string, RegistryOperation> = { ...registry.operations };
  for (const definition of definitionsForOverlay(overlay)) {
    const operation = operations[definition.id];
    if (operation === undefined)
      throw new Error(`users-create operation is missing: ${definition.id}`);
    operations[definition.id] = composeUsersCreateOperation(operation, definition);
  }
  return { ...registry, operations };
}

export const composeUsersWriteRegistry = composeUsersCreateRegistry;
export const composeUserCreateRegistry = composeUsersCreateRegistry;
export const composeUserRegistry = composeUsersCreateRegistry;
export const composeUsersRegistry = composeUsersCreateRegistry;

type UserRightValue = 'A' | 'G' | 'M' | 'D';

function rightPriority(value: UserRightValue): number {
  switch (value) {
    case 'A':
      return 0;
    case 'G':
      return 1;
    case 'M':
      return 2;
    case 'D':
      return 3;
  }
}

function assertRightDependencies(
  rights: Record<string, unknown>,
  dependencies: Readonly<Record<string, readonly string[]>>,
): void {
  for (const [action, requiredActions] of Object.entries(dependencies)) {
    const actionValue = rights[action];
    if (actionValue === undefined || actionValue === 'D') continue;
    if (typeof actionValue !== 'string' || !['A', 'G', 'M', 'D'].includes(actionValue)) {
      throw new ExecutorValidationError(`users-create ${action} right is invalid`);
    }
    const actionPriority = rightPriority(actionValue as UserRightValue);
    for (const dependency of requiredActions) {
      const dependencyValue = rights[dependency];
      if (typeof dependencyValue !== 'string' || !['A', 'G', 'M', 'D'].includes(dependencyValue)) {
        throw new ExecutorValidationError(
          `users-create ${dependency} right is required by ${action}`,
        );
      }
      if (rightPriority(dependencyValue as UserRightValue) > actionPriority) {
        throw new ExecutorValidationError(
          `users-create ${dependency} right is insufficient for ${action}`,
        );
      }
    }
  }
}

function assertUsersCreateRightsDependencies(rights: unknown): void {
  if (!isRecord(rights)) return;
  for (const entity of ['leads', 'contacts', 'companies'] as const) {
    const entityRights = rights[entity];
    if (isRecord(entityRights)) {
      assertRightDependencies(entityRights, {
        edit: ['view'],
        delete: ['view', 'edit'],
        export: ['view'],
      });
    }
  }
  const taskRights = rights['tasks'];
  if (isRecord(taskRights)) assertRightDependencies(taskRights, { delete: ['edit'] });
  const statusRights = rights['status_rights'];
  if (Array.isArray(statusRights)) {
    for (const statusRight of statusRights) {
      if (isRecord(statusRight) && isRecord(statusRight['rights'])) {
        assertRightDependencies(statusRight['rights'], {
          edit: ['view'],
          delete: ['view', 'edit'],
          export: ['view'],
        });
      }
    }
  }
}

function assertArguments(value: unknown, schema: JsonSchema): Record<string, unknown> {
  if (!validateJsonValue(value, schema).success || !isRecord(value)) {
    throw new ExecutorValidationError('users-create arguments are invalid');
  }
  const body = value['body'];
  if (Array.isArray(body)) {
    for (const item of body) {
      if (isRecord(item)) assertUsersCreateRightsDependencies(item['rights']);
    }
  }
  return value;
}

function serializeBody(value: unknown): string {
  try {
    const serialized = JSON.stringify(value);
    if (serialized === undefined) throw new Error('undefined');
    return serialized;
  } catch {
    throw new ExecutorValidationError('users-create request body cannot be serialized');
  }
}

function nextGeneratedRequestId(index: number, seen: ReadonlySet<string>): string {
  let candidateIndex = index;
  let candidate = `${GENERATED_REQUEST_ID_PREFIX}${candidateIndex + 1}`;
  while (seen.has(candidate)) {
    candidateIndex += 1;
    candidate = `${GENERATED_REQUEST_ID_PREFIX}${candidateIndex + 1}`;
  }
  return candidate;
}

export type UsersCreateResponseCorrelation = {
  readonly kind: 'create';
  readonly count: number;
  readonly requestIds: readonly {
    readonly requestId: string;
    readonly provided: boolean;
  }[];
};
export type UsersWriteResponseCorrelation = UsersCreateResponseCorrelation;

export function correlateUsersCreateArguments(
  argumentsValue: unknown,
  inputSchema: JsonSchema = usersCreateOperationDefinitions[usersCreateId]!.request.inputSchema,
): {
  readonly arguments: Record<string, unknown>;
  readonly correlation: UsersCreateResponseCorrelation;
} {
  const args = assertArguments(argumentsValue, inputSchema);
  const body = args['body'];
  if (!Array.isArray(body)) {
    throw new ExecutorValidationError('users-create body must be an array');
  }
  const reservedRequestIds = new Set<string>();
  for (const item of body) {
    if (!isRecord(item)) throw new ExecutorValidationError('users-create item is invalid');
    if (!Object.hasOwn(item, 'request_id')) continue;
    const requestId = item['request_id'];
    if (
      typeof requestId !== 'string' ||
      requestId.length === 0 ||
      requestId.length > USERS_CREATE_MAX_REQUEST_ID_LENGTH ||
      reservedRequestIds.has(requestId)
    ) {
      throw new ExecutorValidationError('users-create request_id values must be unique and valid');
    }
    reservedRequestIds.add(requestId);
  }
  const seen = new Set<string>();
  const requestIds: Array<{ requestId: string; provided: boolean }> = [];
  const correlatedBody = body.map((item, index) => {
    if (!isRecord(item)) throw new ExecutorValidationError('users-create item is invalid');
    const provided = Object.hasOwn(item, 'request_id');
    const requestId = provided
      ? item['request_id']
      : nextGeneratedRequestId(index, new Set([...seen, ...reservedRequestIds]));
    if (
      typeof requestId !== 'string' ||
      requestId.length === 0 ||
      requestId.length > USERS_CREATE_MAX_REQUEST_ID_LENGTH
    ) {
      throw new ExecutorValidationError('users-create request_id is invalid');
    }
    if (seen.has(requestId)) {
      throw new ExecutorValidationError('users-create request_id values must be unique');
    }
    seen.add(requestId);
    requestIds.push({ requestId, provided });
    return item;
  });
  return {
    arguments: { ...args, body: correlatedBody },
    correlation: { kind: 'create', count: body.length, requestIds },
  };
}

export const correlateUsersArguments = correlateUsersCreateArguments;
export const correlateUserCreateArguments = correlateUsersCreateArguments;

function effectiveDefinition(
  definition: UsersCreateOperationDefinition,
  composedOperation: RegistryOperation | undefined,
): UsersCreateOperationDefinition {
  if (composedOperation === undefined) return definition;
  if (composedOperation.request.body === null) {
    throw new ExecutorValidationError('users-create request body is missing');
  }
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

export function compileUsersCreateRequest(
  operationId: unknown,
  argumentsValue: unknown,
  accountId: AccountId,
  signal: AbortSignal,
  composedOperation?: RegistryOperation,
): TransportRequest {
  const baseDefinition = usersCreateOperationDefinition(operationId);
  const definition = effectiveDefinition(baseDefinition, composedOperation);
  const correlated = correlateUsersCreateArguments(argumentsValue, definition.request.inputSchema);
  const identity = operationIdentityFromId(definition.id);
  if (identity.method !== 'POST' || identity.path !== USERS_CREATE_PATH) {
    throw new ExecutorValidationError('users-create operation method or path is not callable');
  }
  const body = serializeBody(correlated.arguments['body']);
  return {
    accountId,
    method: 'POST',
    path: USERS_CREATE_PATH,
    effect: composedOperation?.metadata.risk.effect ?? 'create-or-action',
    operationId: definition.id,
    headers: {
      accept: composedOperation?.response?.mediaType ?? definition.response.mediaType,
      'content-type': definition.request.body.mediaType,
    },
    body,
    signal,
  };
}

export const compileUsersWriteRequest = compileUsersCreateRequest;
export const compileUserCreateRequest = compileUsersCreateRequest;
export const compileUserRequest = compileUsersCreateRequest;
export const compileUsersRequest = compileUsersCreateRequest;

function jsonMediaType(mediaType: string | null | undefined): boolean {
  if (mediaType === null || mediaType === undefined) return false;
  const value = mediaType.toLowerCase().split(';', 1)[0] ?? '';
  return value === 'application/json' || value.endsWith('+json');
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
  if (response.status === 403) {
    return executorError(
      ERROR_CODES.AUTHENTICATION_ERROR,
      'never',
      response.status,
      'upstream-rights',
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

function responseUsers(value: unknown): readonly Record<string, unknown>[] {
  if (!isRecord(value)) return [];
  const embedded = value['_embedded'];
  if (!isRecord(embedded) || !Array.isArray(embedded['users'])) return [];
  return embedded['users'].filter(isRecord);
}

function assertUniqueNumbers(values: readonly unknown[], label: string): void {
  if (values.some((value) => typeof value !== 'number') || new Set(values).size !== values.length) {
    throw new Error(`${label} are not unique`);
  }
}

function assertUsersCreateResponseCorrelation(
  value: unknown,
  correlation: UsersCreateResponseCorrelation | undefined,
): void {
  if (correlation === undefined) return;
  const items = responseUsers(value);
  if (items.length !== correlation.count) {
    throw new Error('users-create response item count does not match the submitted batch');
  }
  assertUniqueNumbers(
    items.map((item) => item['id']),
    'users-create response IDs',
  );
  const actualRequestIds = items.map((item) => item['request_id']);
  if (
    actualRequestIds.some(
      (requestId) =>
        typeof requestId !== 'string' ||
        requestId.length === 0 ||
        requestId.length > USERS_CREATE_MAX_REQUEST_ID_LENGTH,
    )
  ) {
    throw new Error('users-create response request ID is missing');
  }
  const actual = actualRequestIds as readonly string[];
  if (new Set(actual).size !== actual.length) {
    throw new Error('users-create response request IDs are not unique');
  }
  items.forEach((_item, index) => {
    const expected = correlation.requestIds[index];
    const actualRequestId = actual[index];
    if (expected === undefined || actualRequestId === undefined) {
      throw new Error('users-create response correlation is incomplete');
    }
    if (expected.provided && actualRequestId === expected.requestId) return;
    if (!expected.provided && actualRequestId === String(index)) return;
    throw new Error(
      'users-create response request IDs do not match submitted explicit IDs or positions',
    );
  });
}

export function parseUsersCreateResponse(
  operationId: unknown,
  response: BoundedHttpResponse,
  correlation?: UsersCreateResponseCorrelation,
): ResultEnvelope {
  const definition = usersCreateOperationDefinition(operationId);
  const error = responseError(response);
  if (error !== undefined) return errorResult(definition.id, error);
  if (response.body.byteLength === 0) {
    return invalidMutationResponse(definition.id, response, 'empty-mutation-response');
  }
  if (!jsonMediaType(response.headers.get('content-type'))) {
    return invalidMutationResponse(definition.id, response, 'response-media-type-invalid');
  }
  let value: unknown;
  try {
    value = response.json();
  } catch {
    return invalidMutationResponse(definition.id, response, 'response-json-invalid');
  }
  const validator = usersCreateResponseValidators[definition.id];
  if (validator === undefined || !validator(value).success) {
    return invalidMutationResponse(definition.id, response, 'response-schema-invalid');
  }
  try {
    assertUsersCreateResponseCorrelation(value, correlation);
  } catch {
    return invalidMutationResponse(definition.id, response, 'response-correlation-invalid');
  }
  const parsed = JsonValueSchema.safeParse(value);
  if (!parsed.success) {
    return invalidMutationResponse(definition.id, response, 'response-value-invalid');
  }
  return redactResult(successResult(definition.id, parsed.data));
}

export const parseUsersWriteResponse = parseUsersCreateResponse;
export const parseUserCreateResponse = parseUsersCreateResponse;
export const parseUserResponse = parseUsersCreateResponse;
export const parseUsersResponse = parseUsersCreateResponse;

function transportMutationFailure(operationId: OperationId): ResultEnvelope {
  return errorResult(
    operationId,
    executorError(
      ERROR_CODES.UNKNOWN_OUTCOME,
      'after-reconciliation',
      undefined,
      'mutation-dispatch-failure',
    ),
  );
}

function validatedMaxBatchSize(options: UsersCreateHandlerOptions | undefined): number {
  const maximum = options?.maxBatchSize ?? USERS_CREATE_MAX_BATCH_SIZE;
  if (!Number.isSafeInteger(maximum) || maximum < 1 || maximum > USERS_CREATE_BATCH_MAX) {
    throw new TypeError(`users-create batch max must be between 1 and ${USERS_CREATE_BATCH_MAX}`);
  }
  return maximum;
}

export function createUsersCreateWorkflowHandlers(
  transport: ExecutorTransport,
  options?: UsersCreateHandlerOptions,
  composedRegistry?: Registry,
): UsersCreateWorkflowHandlers {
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
      const correlated = correlateUsersCreateArguments(
        argumentsValue,
        definition.request.inputSchema,
      );
      const body = correlated.arguments['body'];
      if (!Array.isArray(body) || body.length > maximum) {
        throw new ExecutorValidationError(`users-create batch contains more than ${maximum} items`);
      }
      const request = compileUsersCreateRequest(
        baseDefinition.id,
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
        if (!dispatched) {
          dispatched = true;
          observer.onDispatch();
        }
        return {
          result: parseUsersCreateResponse(baseDefinition.id, response, correlated.correlation),
          dispatched,
        };
      } catch (error) {
        if (!dispatched) throw error;
        return { result: transportMutationFailure(baseDefinition.id), dispatched: true };
      }
    };
  }
  return Object.freeze(handlers);
}

export const createUsersWriteWorkflowHandlers = createUsersCreateWorkflowHandlers;
export const createUserCreateWorkflowHandlers = createUsersCreateWorkflowHandlers;
export const createUserWorkflowHandlers = createUsersCreateWorkflowHandlers;
export const createUsersWorkflowHandlers = createUsersCreateWorkflowHandlers;

export function extractUsersCreateMutationFieldPaths(
  argumentsValue: unknown,
  operation: RegistryOperation,
): readonly string[] {
  void operation;
  return normalizeMutatedFieldPaths(collectBodyMutatedFieldPaths(argumentsValue));
}

export const usersCreateMutationFieldExtractors: Readonly<Record<string, MutationFieldExtractor>> =
  Object.freeze({
    [usersCreateId]: extractUsersCreateMutationFieldPaths,
  });
export const usersWriteMutationFieldExtractors = usersCreateMutationFieldExtractors;
export const userMutationFieldExtractors = usersCreateMutationFieldExtractors;
export const usersMutationFieldExtractors = usersCreateMutationFieldExtractors;
export const mutationFieldExtractors: MutationFieldExtractors = usersCreateMutationFieldExtractors;

export type UsersCreateComposition = {
  readonly registry: Registry;
  readonly customWorkflowHandlers: UsersCreateWorkflowHandlers;
  readonly mutationFieldExtractors: MutationFieldExtractors;
};
export type UsersWriteComposition = UsersCreateComposition;
export type UserCreateComposition = UsersCreateComposition;

export function composeUsersCreate(
  registry: Registry,
  transport: ExecutorTransport,
  options?: UsersCreateHandlerOptions,
  overlayInput: unknown = usersCreateOverlayProjection,
): UsersCreateComposition {
  const composedRegistry = composeUsersCreateRegistry(registry, overlayInput);
  return Object.freeze({
    registry: composedRegistry,
    customWorkflowHandlers: createUsersCreateWorkflowHandlers(transport, options, composedRegistry),
    mutationFieldExtractors: usersCreateMutationFieldExtractors,
  });
}

export const composeUsersWrite = composeUsersCreate;
export const composeUserCreate = composeUsersCreate;
export const composeUser = composeUsersCreate;
export const composeUsers = composeUsersCreate;
export const composeUsersCreateOperations = composeUsersCreate;
export const composeUsersWriteOperations = composeUsersCreate;
export const usersCreateOverlay = usersCreateOverlayProjection;
export const usersWriteOverlay = usersWriteOverlayProjection;
export const userCreateOverlay = usersCreateOverlayProjection;
