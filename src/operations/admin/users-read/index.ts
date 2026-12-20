import {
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
import {
  errorCodeFromUnknown,
  executorError,
  transportResultError,
} from '../../../executor/errors.js';
import type { CustomWorkflowHandler, ExecutorTransport } from '../../../executor/types.js';
import { normalizeOverlay, type NormalizedOverlay } from '../../../registry/overlay.js';
import type {
  JsonSchema,
  Registry,
  RegistryOperation,
  RegistryParameter,
  RegistryResponseProjection,
  ValidationResult,
} from '../../../registry/types.js';
import { validateJsonValue } from '../../../registry/validator.js';
import type { BoundedHttpResponse, TransportRequest } from '../../../transport/client.js';
import { usersGetByIdId, usersListId, usersReadOverlayProjection } from './overlay.js';

export {
  Users_getById,
  Users_list,
  userGetByIdId,
  userListId,
  userOperationIds,
  userOverlayOperationIds,
  userOverlayOperations,
  userOverlayProjection,
  userReadOverlayProjection,
  usersGetByIdId,
  usersListId,
  usersOperationIds,
  usersOverlay,
  usersOverlayProjection,
  usersReadOperationIds,
  usersReadOverlay,
  usersReadOverlayOperationIds,
  usersReadOverlayOperations,
  usersReadOverlayProjection,
} from './overlay.js';

const MAX_SAFE_ID = Number.MAX_SAFE_INTEGER;
const MAX_INT32 = 2_147_483_647;
const MAX_LIST_LIMIT = 250;
const MAX_TEXT_LENGTH = 4096;
const MAX_QUERY_LENGTH = 256;
const MAX_LINK_PROPERTIES = 64;
const MAX_RIGHTS_PROPERTIES = 128;
const MAX_RESPONSE_ITEMS = MAX_LIST_LIMIT;
const JSON_MEDIA_TYPE = 'application/json';

export type UsersReadQueryStyle = 'scalar';

export type UserOperationDefinition = {
  readonly id: OperationId;
  readonly request: {
    readonly parameters: readonly RegistryParameter[];
    readonly body: null;
    readonly inputSchema: JsonSchema;
    readonly queryStyle: UsersReadQueryStyle;
  };
  readonly response: RegistryResponseProjection;
};

export type UsersReadOperationDefinition = UserOperationDefinition;
export type UsersOperationDefinition = UserOperationDefinition;
export type UserResponseValidator = (value: unknown) => ValidationResult;
export type UsersReadResponseValidator = UserResponseValidator;
export type UsersResponseValidator = UserResponseValidator;
export type UserWorkflowHandlers = Readonly<Record<string, CustomWorkflowHandler>>;
export type UsersReadWorkflowHandlers = UserWorkflowHandlers;
export type UsersWorkflowHandlers = UserWorkflowHandlers;
export type UserHandlerOptions = Record<never, never>;
export type UsersReadHandlerOptions = UserHandlerOptions;
export type UsersHandlerOptions = UserHandlerOptions;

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
  maximum: MAX_LIST_LIMIT,
};

const withSchema: JsonSchema = {
  type: 'string',
  minLength: 1,
  maxLength: MAX_QUERY_LENGTH,
};

const textSchema: JsonSchema = { type: 'string', maxLength: MAX_TEXT_LENGTH };
const nullableTextSchema: JsonSchema = { anyOf: [textSchema, { type: 'null' }] };
const nullableIdSchema: JsonSchema = { anyOf: [positiveIdSchema, { type: 'null' }] };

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

function arraySchema(item: JsonSchema, minItems = 0, maxItems = MAX_RESPONSE_ITEMS): JsonSchema {
  return { type: 'array', minItems, maxItems, items: item };
}

function nullable(schema: JsonSchema): JsonSchema {
  return { anyOf: [schema, { type: 'null' }] };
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

const halLinksSchema: JsonSchema = {
  type: 'object',
  maxProperties: MAX_LINK_PROPERTIES,
  additionalProperties: true,
};

const rightsMapSchema: JsonSchema = {
  type: 'object',
  maxProperties: MAX_RIGHTS_PROPERTIES,
  additionalProperties: true,
};

const statusRightSchema = objectSchema(
  {
    entity_type: textSchema,
    pipeline_id: positiveIdSchema,
    rights: rightsMapSchema,
    status_id: positiveIdSchema,
  },
  [],
  true,
  MAX_RIGHTS_PROPERTIES,
);

const statusRightsSchema = nullable(arraySchema(statusRightSchema));

const rightsSchema = objectSchema(
  {
    catalog_access: { type: 'boolean' },
    companies: rightsMapSchema,
    contacts: rightsMapSchema,
    group_id: nullable({ ...positiveIdSchema, minimum: 0 }),
    is_active: { type: 'boolean' },
    is_admin: { type: 'boolean' },
    is_free: { type: 'boolean' },
    leads: rightsMapSchema,
    mail_access: { type: 'boolean' },
    role_id: nullableIdSchema,
    status_rights: statusRightsSchema,
    tasks: rightsMapSchema,
  },
  [],
  true,
  MAX_RIGHTS_PROPERTIES,
);

const groupSchema = objectSchema(
  {
    id: positiveIdSchema,
    name: textSchema,
    uuid: textSchema,
  },
  ['id'],
  true,
);

const userReferenceSchema = objectSchema({ id: positiveIdSchema }, ['id'], true);

const roleSchema = objectSchema(
  {
    _embedded: objectSchema(
      { users: arraySchema(userReferenceSchema) },
      [],
      true,
      MAX_RIGHTS_PROPERTIES,
    ),
    _links: halLinksSchema,
    id: positiveIdSchema,
    name: textSchema,
    rights: rightsSchema,
  },
  ['id'],
  true,
);

const userEmbeddedSchema = objectSchema(
  {
    groups: arraySchema(groupSchema),
    roles: arraySchema(roleSchema),
  },
  [],
  true,
  MAX_RIGHTS_PROPERTIES,
);

const userResponseProperties: Readonly<Record<string, JsonSchema>> = {
  _embedded: userEmbeddedSchema,
  _links: halLinksSchema,
  amojo_id: nullableTextSchema,
  email: textSchema,
  id: positiveIdSchema,
  lang: textSchema,
  name: textSchema,
  phone_number: nullableTextSchema,
  rights: rightsSchema,
  user_rank: nullableTextSchema,
  uuid: nullableTextSchema,
};

const userResponseItemSchema: JsonSchema = objectSchema(
  userResponseProperties,
  ['id'],
  true,
  MAX_RIGHTS_PROPERTIES,
);

const usersListResponseSchema: JsonSchema = objectSchema(
  {
    _embedded: objectSchema(
      { users: arraySchema(userResponseItemSchema) },
      ['users'],
      true,
      MAX_RIGHTS_PROPERTIES,
    ),
    _links: halLinksSchema,
    _page: pageSchema,
    _page_count: nonNegativeInt32Schema,
    _total_items: nonNegativeInt32Schema,
  },
  ['_embedded'],
  true,
  MAX_RIGHTS_PROPERTIES,
);

const userEntityResponse: RegistryResponseProjection = {
  mediaType: JSON_MEDIA_TYPE,
  schema: userResponseItemSchema,
};

const usersListResponse: RegistryResponseProjection = {
  mediaType: JSON_MEDIA_TYPE,
  schema: usersListResponseSchema,
};

const listParameters = [
  queryParameter('limit', limitSchema),
  queryParameter('page', pageSchema),
  queryParameter('with', withSchema),
] as const;

const definitions: readonly UserOperationDefinition[] = [
  {
    id: usersListId,
    request: {
      parameters: listParameters,
      body: null,
      inputSchema: objectSchema({ limit: limitSchema, page: pageSchema, with: withSchema }),
      queryStyle: 'scalar',
    },
    response: usersListResponse,
  },
  {
    id: usersGetByIdId,
    request: {
      parameters: [pathParameter('id', positiveIdSchema), queryParameter('with', withSchema)],
      body: null,
      inputSchema: objectSchema({ id: positiveIdSchema, with: withSchema }, ['id']),
      queryStyle: 'scalar',
    },
    response: userEntityResponse,
  },
];

function keyed<T extends { readonly id: string }>(
  items: readonly T[],
): Readonly<Record<string, T>> {
  const result: Record<string, T> = {};
  for (const item of items) result[item.id] = item;
  return Object.freeze(result);
}

export const userOperationDefinitions = keyed(definitions);
export const usersReadOperationDefinitions = userOperationDefinitions;
export const usersOperationDefinitions = userOperationDefinitions;

export const userArgumentSchemas = Object.freeze(
  Object.fromEntries(
    definitions.map((definition) => [definition.id, definition.request.inputSchema]),
  ),
) as Readonly<Record<string, JsonSchema>>;
export const usersReadArgumentSchemas = userArgumentSchemas;
export const usersArgumentSchemas = userArgumentSchemas;

export const userResponseValidators = Object.freeze(
  Object.fromEntries(
    definitions.map((definition) => [
      definition.id,
      (value: unknown) => validateJsonValue(value, definition.response.schema),
    ]),
  ),
) as Readonly<Record<string, UserResponseValidator>>;
export const usersReadResponseValidators = userResponseValidators;
export const usersResponseValidators = userResponseValidators;

export function userOperationDefinition(operationId: unknown): UserOperationDefinition {
  const parsed = OperationIdSchema.safeParse(operationId);
  if (!parsed.success) throw new TypeError('user operation ID is invalid');
  const definition = userOperationDefinitions[parsed.data];
  if (definition === undefined)
    throw new TypeError(`user operation is not defined: ${parsed.data}`);
  return definition;
}

export const usersReadOperationDefinition = userOperationDefinition;
export const usersOperationDefinition = userOperationDefinition;

function definitionPath(definition: UserOperationDefinition): string {
  return operationIdentityFromId(definition.id).path;
}

export function composeUserOperation(
  operation: RegistryOperation,
  definition: UserOperationDefinition,
): RegistryOperation {
  if (operation.metadata.id !== definition.id) {
    throw new Error(`user operation definition does not match ${operation.metadata.id}`);
  }
  const identity = operationIdentityFromId(definition.id);
  if (
    identity.product !== 'amocrm' ||
    identity.service !== 'crm' ||
    identity.method !== 'GET' ||
    operation.metadata.method !== 'GET' ||
    operation.metadata.path !== definitionPath(definition) ||
    operation.metadata.family !== 'users-roles' ||
    operation.metadata.availability !== 'documented' ||
    operation.metadata.risk.effect !== 'read'
  ) {
    throw new Error(`user operation is not an owned documented read: ${definition.id}`);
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
      body: null,
      inputSchema: definition.request.inputSchema,
    },
    response: definition.response,
  };
}

export const composeUsersReadOperation = composeUserOperation;
export const composeUsersOperation = composeUserOperation;

export function normalizeUsersReadOverlay(
  input: unknown = usersReadOverlayProjection,
): NormalizedOverlay {
  const normalized = normalizeOverlay(input, 't18a-users-read');
  const actual = Object.keys(normalized.operations).sort();
  const expected = definitions.map((definition) => definition.id).sort();
  if (actual.length !== expected.length || actual.some((id, index) => id !== expected[index])) {
    throw new Error('users-read overlay must contain exactly the operations');
  }
  for (const definition of definitions) {
    const operation = normalized.operations[definition.id];
    if (operation?.rawBody !== false || operation.requestBodySchema !== undefined) {
      throw new Error(`users-read overlay projection is invalid: ${definition.id}`);
    }
  }
  return normalized;
}

export const normalizeUserOverlay = normalizeUsersReadOverlay;
export const normalizeUsersOverlay = normalizeUsersReadOverlay;

export function composeUsersReadRegistry(
  registry: Registry,
  overlayInput: unknown = usersReadOverlayProjection,
): Registry {
  normalizeUsersReadOverlay(overlayInput);
  const operations: Record<string, RegistryOperation> = { ...registry.operations };
  for (const definition of definitions) {
    const operation = operations[definition.id];
    if (operation === undefined) throw new Error(`user operation is missing: ${definition.id}`);
    operations[definition.id] = composeUserOperation(operation, definition);
  }
  return { ...registry, operations };
}

export const composeUserRegistry = composeUsersReadRegistry;
export const composeUsersRegistry = composeUsersReadRegistry;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function scalarQueryValue(value: unknown, name: string): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value === 'boolean') return String(value);
  throw new TypeError(`query parameter ${name} must be scalar`);
}

function assertSafeId(value: unknown, name: string): number {
  if (
    typeof value !== 'number' ||
    !Number.isSafeInteger(value) ||
    value < 1 ||
    value > MAX_SAFE_ID
  ) {
    throw new TypeError(`user ${name} must be a positive safe integer`);
  }
  return value;
}

function compilePath(definition: UserOperationDefinition, args: Record<string, unknown>): string {
  let path = definitionPath(definition);
  for (const parameter of definition.request.parameters) {
    if (parameter.location !== 'path') continue;
    if (!Object.hasOwn(args, parameter.name) || args[parameter.name] === undefined) {
      throw new TypeError(`user path parameter ${parameter.name} is missing`);
    }
    path = path.replaceAll(
      `{${parameter.name}}`,
      encodeURIComponent(String(assertSafeId(args[parameter.name], parameter.name))),
    );
  }
  if (path.includes('{') || path.includes('}')) throw new TypeError('user path is unresolved');
  return path;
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

export const usersReadRetryPolicy = readRetryPolicy;
export const userReadRetryPolicy = readRetryPolicy;
export const usersRetryPolicy = readRetryPolicy;

export function compileUsersReadRequest(
  operationId: unknown,
  argumentsValue: unknown,
  accountId: AccountId,
  signal: AbortSignal,
  composedOperation?: RegistryOperation,
): TransportRequest {
  const definition = userOperationDefinition(operationId);
  const inputSchema = composedOperation?.request.inputSchema ?? definition.request.inputSchema;
  const validation = validateJsonValue(argumentsValue, inputSchema);
  if (!validation.success || !isRecord(argumentsValue)) {
    throw new TypeError('users-read arguments are invalid');
  }
  const query = new URLSearchParams();
  for (const parameter of definition.request.parameters) {
    if (parameter.location !== 'query') continue;
    const value = argumentsValue[parameter.name];
    if (value === undefined) continue;
    query.append(parameter.name, scalarQueryValue(value, parameter.name));
  }
  return {
    accountId,
    method: 'GET',
    path: compilePath(definition, argumentsValue),
    effect: composedOperation?.metadata.risk.effect ?? 'read',
    operationId: definition.id,
    headers: {
      accept: composedOperation?.response?.mediaType ?? definition.response.mediaType,
    },
    ...(query.size === 0 ? {} : { query }),
    retryPolicy: readRetryPolicy,
    signal,
  };
}

export const compileUserRequest = compileUsersReadRequest;
export const compileUsersRequest = compileUsersReadRequest;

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
    return executorError(ERROR_CODES.TIMEOUT, 'safe', response.status, 'upstream-timeout');
  }
  if (response.status === 429) {
    return executorError(ERROR_CODES.THROTTLED, 'safe', response.status, 'upstream-throttled');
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

export function parseUsersReadResponse(
  operationId: unknown,
  response: BoundedHttpResponse,
): ResultEnvelope {
  const definition = userOperationDefinition(operationId);
  const error = responseError(response);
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
  const validator = userResponseValidators[definition.id];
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

export const parseUserResponse = parseUsersReadResponse;
export const parseUsersResponse = parseUsersReadResponse;

export function createUsersReadWorkflowHandlers(
  transport: ExecutorTransport,
  _options?: UserHandlerOptions,
  composedRegistry?: Registry,
): UsersReadWorkflowHandlers {
  const handlers: Record<string, CustomWorkflowHandler> = {};
  for (const definition of definitions) {
    handlers[definition.id] = async ({
      arguments: argumentsValue,
      accountId,
      signal,
      observer,
    }) => {
      const composedOperation = composedRegistry?.operations[definition.id];
      const request = compileUsersReadRequest(
        definition.id,
        argumentsValue,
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
          result: parseUsersReadResponse(definition.id, response),
          dispatched: true,
        };
      } catch (error) {
        return {
          result: errorResult(definition.id, readTransportFailure(error)),
          dispatched,
        };
      }
    };
  }
  return Object.freeze(handlers);
}

export const createUserWorkflowHandlers = createUsersReadWorkflowHandlers;
export const createUsersWorkflowHandlers = createUsersReadWorkflowHandlers;

export type UsersReadComposition = {
  readonly registry: Registry;
  readonly customWorkflowHandlers: UsersReadWorkflowHandlers;
};
export type UserComposition = UsersReadComposition;
export type UsersComposition = UsersReadComposition;

export function composeUsersRead(
  registry: Registry,
  transport: ExecutorTransport,
  options?: UserHandlerOptions,
  overlayInput: unknown = usersReadOverlayProjection,
): UsersReadComposition {
  const composedRegistry = composeUsersReadRegistry(registry, overlayInput);
  return Object.freeze({
    registry: composedRegistry,
    customWorkflowHandlers: createUsersReadWorkflowHandlers(transport, options, composedRegistry),
  });
}

export const composeUsers = composeUsersRead;
export const composeUser = composeUsersRead;
export const composeUserReads = composeUsersRead;
export const composeUsersReadOperations = composeUsersRead;
export const userOverlay = usersReadOverlayProjection;
