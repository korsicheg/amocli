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
import { rolesGetByIdId, rolesListId, rolesReadOverlayProjection } from './overlay.js';

export {
  Roles_getById,
  Roles_list,
  roleGetByIdId,
  roleListId,
  roleOperationIds,
  roleOverlay,
  roleOverlayOperationIds,
  roleOverlayOperations,
  roleOverlayProjection,
  roleReadOperationIds,
  roleReadOverlayOperationIds,
  roleReadOverlayOperations,
  roleReadOverlayProjection,
  rolesGetByIdId,
  rolesListId,
  rolesOperationIds,
  rolesOverlay,
  rolesOverlayOperations,
  rolesOverlayProjection,
  rolesReadOperationIds,
  rolesReadOperationIdsMap,
  rolesReadOverlay,
  rolesReadOverlayOperationIds,
  rolesReadOverlayOperations,
  rolesReadOverlayProjection,
} from './overlay.js';

export const ROLES_MAX_LIST_LIMIT = 250;
export const ROLES_MAX_PAGE = 2_147_483_647;
export const ROLES_MAX_QUERY_LENGTH = 256;
export const ROLES_MAX_TEXT_LENGTH = 4096;
export const ROLES_MAX_LINK_PROPERTIES = 64;
export const ROLES_MAX_RIGHTS_PROPERTIES = 128;
export const ROLES_MAX_RIGHTS_DEPTH = 8;
export const ROLES_MAX_RESPONSE_ITEMS = ROLES_MAX_LIST_LIMIT;

const MAX_SAFE_ID = Number.MAX_SAFE_INTEGER;
const MAX_INT32 = ROLES_MAX_PAGE;
const MAX_LIST_LIMIT = ROLES_MAX_LIST_LIMIT;
const MAX_QUERY_LENGTH = ROLES_MAX_QUERY_LENGTH;
const MAX_TEXT_LENGTH = ROLES_MAX_TEXT_LENGTH;
const MAX_LINK_PROPERTIES = ROLES_MAX_LINK_PROPERTIES;
const MAX_RIGHTS_PROPERTIES = ROLES_MAX_RIGHTS_PROPERTIES;
const MAX_RIGHTS_DEPTH = ROLES_MAX_RIGHTS_DEPTH;
const MAX_RESPONSE_ITEMS = ROLES_MAX_RESPONSE_ITEMS;
const JSON_MEDIA_TYPE = 'application/json';

export type RolesReadQueryStyle = 'scalar';

export type RoleOperationDefinition = {
  readonly id: OperationId;
  readonly request: {
    readonly parameters: readonly RegistryParameter[];
    readonly body: null;
    readonly inputSchema: JsonSchema;
    readonly queryStyle: RolesReadQueryStyle;
  };
  readonly response: RegistryResponseProjection;
};

export type RolesReadOperationDefinition = RoleOperationDefinition;
export type RolesOperationDefinition = RoleOperationDefinition;
export type RoleResponseValidator = (value: unknown) => ValidationResult;
export type RolesReadResponseValidator = RoleResponseValidator;
export type RolesResponseValidator = RoleResponseValidator;
export type RoleWorkflowHandlers = Readonly<Record<string, CustomWorkflowHandler>>;
export type RolesReadWorkflowHandlers = RoleWorkflowHandlers;
export type RolesWorkflowHandlers = RoleWorkflowHandlers;
export type RoleHandlerOptions = Record<never, never>;
export type RolesReadHandlerOptions = RoleHandlerOptions;
export type RolesHandlerOptions = RoleHandlerOptions;

export const rolesPositiveIdSchema: JsonSchema = {
  type: 'integer',
  format: 'int64',
  minimum: 1,
  maximum: MAX_SAFE_ID,
};

export const rolesNonNegativeInt32Schema: JsonSchema = {
  type: 'integer',
  format: 'int32',
  minimum: 0,
  maximum: MAX_INT32,
};

export const rolesPageSchema: JsonSchema = {
  type: 'integer',
  format: 'int32',
  minimum: 1,
  maximum: MAX_INT32,
};

export const rolesLimitSchema: JsonSchema = {
  type: 'integer',
  format: 'int32',
  minimum: 1,
  maximum: MAX_LIST_LIMIT,
};

export const rolesWithSchema: JsonSchema = {
  type: 'string',
  minLength: 1,
  maxLength: MAX_QUERY_LENGTH,
};

const textSchema: JsonSchema = { type: 'string', maxLength: MAX_TEXT_LENGTH };

function objectSchema(
  properties: Readonly<Record<string, JsonSchema>>,
  required: readonly string[] = [],
  additionalProperties: JsonSchema = false,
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

function boundedJsonValueSchema(depth: number): JsonSchema {
  const scalar: JsonSchema = {
    anyOf: [
      { type: 'string', maxLength: MAX_TEXT_LENGTH },
      { type: 'number' },
      { type: 'boolean' },
      { type: 'null' },
    ],
  };
  if (depth === 0) return scalar;
  const nested = boundedJsonValueSchema(depth - 1);
  return {
    anyOf: [
      scalar,
      {
        type: 'array',
        maxItems: MAX_RIGHTS_PROPERTIES,
        items: nested,
      },
      {
        type: 'object',
        maxProperties: MAX_RIGHTS_PROPERTIES,
        propertyNames: { type: 'string', maxLength: MAX_TEXT_LENGTH },
        additionalProperties: nested,
      },
    ],
  };
}

const opaqueRightsValueSchema = boundedJsonValueSchema(MAX_RIGHTS_DEPTH);
const opaqueRightsMapSchema: JsonSchema = {
  type: 'object',
  maxProperties: MAX_RIGHTS_PROPERTIES,
  propertyNames: { type: 'string', maxLength: MAX_TEXT_LENGTH },
  additionalProperties: opaqueRightsValueSchema,
};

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

export const roleHalLinksSchema: JsonSchema = {
  type: 'object',
  maxProperties: MAX_LINK_PROPERTIES,
  additionalProperties: true,
};

export const roleEntityRightsSchema = opaqueRightsMapSchema;
export const roleTaskRightsSchema = opaqueRightsMapSchema;
export const roleStatusRightsSchema = opaqueRightsMapSchema;
export const roleStatusRightSchema = opaqueRightsMapSchema;
export const roleStatusRightsListSchema = opaqueRightsValueSchema;
export const roleRightsSchema = opaqueRightsMapSchema;

export const roleUserReferenceSchema: JsonSchema = objectSchema(
  { id: rolesPositiveIdSchema },
  ['id'],
  true,
);

export const roleEmbeddedSchema: JsonSchema = objectSchema(
  { users: arraySchema(roleUserReferenceSchema) },
  [],
  true,
  MAX_RIGHTS_PROPERTIES,
);

export const roleResponseSchema: JsonSchema = objectSchema(
  {
    _embedded: roleEmbeddedSchema,
    _links: roleHalLinksSchema,
    id: rolesPositiveIdSchema,
    name: textSchema,
    rights: roleRightsSchema,
  },
  ['id'],
  true,
  MAX_RIGHTS_PROPERTIES,
);

export const roleResponseItemSchema = roleResponseSchema;
export const rolesResponseSchema = roleResponseSchema;
export const rolesResponseItemSchema = roleResponseSchema;

export const rolesListResponseSchema: JsonSchema = objectSchema(
  {
    _embedded: objectSchema(
      { roles: arraySchema(roleResponseSchema) },
      ['roles'],
      true,
      MAX_RIGHTS_PROPERTIES,
    ),
    _links: roleHalLinksSchema,
    _page: rolesPageSchema,
    _page_count: rolesNonNegativeInt32Schema,
    _total_items: rolesNonNegativeInt32Schema,
  },
  ['_embedded'],
  true,
  MAX_RIGHTS_PROPERTIES,
);

export const roleListResponseSchema = rolesListResponseSchema;
export const rolesCollectionResponseSchema = rolesListResponseSchema;
export const rolesRightsSchema = roleRightsSchema;

const roleEntityResponse: RegistryResponseProjection = {
  mediaType: JSON_MEDIA_TYPE,
  schema: roleResponseSchema,
};

const rolesListResponse: RegistryResponseProjection = {
  mediaType: JSON_MEDIA_TYPE,
  schema: rolesListResponseSchema,
};

const listParameters = [
  queryParameter('limit', rolesLimitSchema),
  queryParameter('page', rolesPageSchema),
  queryParameter('with', rolesWithSchema),
] as const;

const definitions: readonly RoleOperationDefinition[] = [
  {
    id: rolesListId,
    request: {
      parameters: listParameters,
      body: null,
      inputSchema: objectSchema({
        limit: rolesLimitSchema,
        page: rolesPageSchema,
        with: rolesWithSchema,
      }),
      queryStyle: 'scalar',
    },
    response: rolesListResponse,
  },
  {
    id: rolesGetByIdId,
    request: {
      parameters: [
        pathParameter('id', rolesPositiveIdSchema),
        queryParameter('with', rolesWithSchema),
      ],
      body: null,
      inputSchema: objectSchema({ id: rolesPositiveIdSchema, with: rolesWithSchema }, ['id']),
      queryStyle: 'scalar',
    },
    response: roleEntityResponse,
  },
];

function keyed<T extends { readonly id: string }>(
  items: readonly T[],
): Readonly<Record<string, T>> {
  const result: Record<string, T> = {};
  for (const item of items) result[item.id] = item;
  return Object.freeze(result);
}

export const roleOperationDefinitions = keyed(definitions);
export const rolesReadOperationDefinitions = roleOperationDefinitions;
export const rolesOperationDefinitions = roleOperationDefinitions;

export const roleArgumentSchemas = Object.freeze(
  Object.fromEntries(
    definitions.map((definition) => [definition.id, definition.request.inputSchema]),
  ),
) as Readonly<Record<string, JsonSchema>>;
export const rolesReadArgumentSchemas = roleArgumentSchemas;
export const rolesArgumentSchemas = roleArgumentSchemas;

export const roleResponseValidators = Object.freeze(
  Object.fromEntries(
    definitions.map((definition) => [
      definition.id,
      (value: unknown) => validateJsonValue(value, definition.response.schema),
    ]),
  ),
) as Readonly<Record<string, RoleResponseValidator>>;
export const rolesReadResponseValidators = roleResponseValidators;
export const rolesResponseValidators = roleResponseValidators;

export function roleOperationDefinition(operationId: unknown): RoleOperationDefinition {
  const parsed = OperationIdSchema.safeParse(operationId);
  if (!parsed.success) throw new TypeError('role operation ID is invalid');
  const definition = roleOperationDefinitions[parsed.data];
  if (definition === undefined) {
    throw new TypeError(`role operation is not defined: ${parsed.data}`);
  }
  return definition;
}

export const rolesReadOperationDefinition = roleOperationDefinition;
export const rolesOperationDefinition = roleOperationDefinition;

function definitionPath(definition: RoleOperationDefinition): string {
  return operationIdentityFromId(definition.id).path;
}

export function composeRoleOperation(
  operation: RegistryOperation,
  definition: RoleOperationDefinition,
): RegistryOperation {
  if (operation.metadata.id !== definition.id) {
    throw new Error(`role operation definition does not match ${operation.metadata.id}`);
  }
  const identity = operationIdentityFromId(definition.id);
  const risk = operation.metadata.risk;
  if (
    !operation.dispatchable ||
    identity.product !== 'amocrm' ||
    identity.service !== 'crm' ||
    identity.method !== 'GET' ||
    operation.metadata.method !== 'GET' ||
    operation.metadata.path !== definitionPath(definition) ||
    operation.metadata.family !== 'users-roles' ||
    operation.metadata.availability !== 'documented' ||
    operation.metadata.scope !== 'included' ||
    risk.effect !== 'read' ||
    risk.level !== 'low' ||
    risk.confirmation !== 'never' ||
    risk.blastRadius !== 'single' ||
    risk.externalEffect !== 'none' ||
    risk.reversible !== true
  ) {
    throw new Error(`role operation is not an owned documented read: ${definition.id}`);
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

export const composeRolesOperation = composeRoleOperation;
export const composeRolesReadOperation = composeRoleOperation;

export function normalizeRolesReadOverlay(
  input: unknown = rolesReadOverlayProjection,
): NormalizedOverlay {
  const normalized = normalizeOverlay(input, 't18c-roles-read');
  const actual = Object.keys(normalized.operations).sort();
  const expected = definitions.map((definition) => definition.id).sort();
  if (actual.length !== expected.length || actual.some((id, index) => id !== expected[index])) {
    throw new Error('roles-read overlay must contain exactly the operations');
  }
  for (const definition of definitions) {
    const operation = normalized.operations[definition.id];
    if (operation?.rawBody !== false || operation.requestBodySchema !== undefined) {
      throw new Error(`roles-read overlay projection is invalid: ${definition.id}`);
    }
  }
  return normalized;
}

export const normalizeRoleReadOverlay = normalizeRolesReadOverlay;
export const normalizeRolesOverlay = normalizeRolesReadOverlay;
export const normalizeRoleOverlay = normalizeRolesReadOverlay;

export function composeRolesReadRegistry(
  registry: Registry,
  overlayInput: unknown = rolesReadOverlayProjection,
): Registry {
  normalizeRolesReadOverlay(overlayInput);
  const operations: Record<string, RegistryOperation> = { ...registry.operations };
  for (const definition of definitions) {
    const operation = operations[definition.id];
    if (operation === undefined) throw new Error(`role operation is missing: ${definition.id}`);
    operations[definition.id] = composeRoleOperation(operation, definition);
  }
  return { ...registry, operations };
}

export const composeRoleRegistry = composeRolesReadRegistry;
export const composeRolesRegistry = composeRolesReadRegistry;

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
    throw new TypeError(`role ${name} must be a positive safe integer`);
  }
  return value;
}

function compilePath(definition: RoleOperationDefinition, args: Record<string, unknown>): string {
  let path = definitionPath(definition);
  for (const parameter of definition.request.parameters) {
    if (parameter.location !== 'path') continue;
    if (!Object.hasOwn(args, parameter.name) || args[parameter.name] === undefined) {
      throw new TypeError(`role path parameter ${parameter.name} is missing`);
    }
    path = path.replaceAll(
      `{${parameter.name}}`,
      encodeURIComponent(String(assertSafeId(args[parameter.name], parameter.name))),
    );
  }
  if (path.includes('{') || path.includes('}')) throw new TypeError('role path is unresolved');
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

export const rolesReadRetryPolicy = readRetryPolicy;
export const roleReadRetryPolicy = readRetryPolicy;
export const rolesRetryPolicy = readRetryPolicy;

export function compileRolesReadRequest(
  operationId: unknown,
  argumentsValue: unknown,
  accountId: AccountId,
  signal: AbortSignal,
  composedOperation?: RegistryOperation,
): TransportRequest {
  const definition = roleOperationDefinition(operationId);
  const inputSchema = composedOperation?.request.inputSchema ?? definition.request.inputSchema;
  const validation = validateJsonValue(argumentsValue, inputSchema);
  if (!validation.success || !isRecord(argumentsValue)) {
    throw new TypeError('roles-read arguments are invalid');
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

export const compileRoleRequest = compileRolesReadRequest;
export const compileRolesRequest = compileRolesReadRequest;
export const compileRoleReadRequest = compileRolesReadRequest;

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

export function parseRolesReadResponse(
  operationId: unknown,
  response: BoundedHttpResponse,
): ResultEnvelope {
  const definition = roleOperationDefinition(operationId);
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
  const validator = roleResponseValidators[definition.id];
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

export const parseRoleResponse = parseRolesReadResponse;
export const parseRolesResponse = parseRolesReadResponse;
export const parseRoleReadResponse = parseRolesReadResponse;

export function createRolesReadWorkflowHandlers(
  transport: ExecutorTransport,
  _options?: RoleHandlerOptions,
  composedRegistry?: Registry,
): RolesReadWorkflowHandlers {
  const handlers: Record<string, CustomWorkflowHandler> = {};
  for (const definition of definitions) {
    handlers[definition.id] = async ({
      arguments: argumentsValue,
      accountId,
      signal,
      observer,
    }) => {
      const composedOperation = composedRegistry?.operations[definition.id];
      const request = compileRolesReadRequest(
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
          result: parseRolesReadResponse(definition.id, response),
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

export const createRoleWorkflowHandlers = createRolesReadWorkflowHandlers;
export const createRolesWorkflowHandlers = createRolesReadWorkflowHandlers;
export const createRoleReadWorkflowHandlers = createRolesReadWorkflowHandlers;

export type RolesReadComposition = {
  readonly registry: Registry;
  readonly customWorkflowHandlers: RolesReadWorkflowHandlers;
};
export type RoleComposition = RolesReadComposition;
export type RolesComposition = RolesReadComposition;

export function composeRolesReadOperations(
  registry: Registry,
  transport: ExecutorTransport,
  options?: RoleHandlerOptions,
  overlayInput: unknown = rolesReadOverlayProjection,
): RolesReadComposition {
  const composedRegistry = composeRolesReadRegistry(registry, overlayInput);
  return Object.freeze({
    registry: composedRegistry,
    customWorkflowHandlers: createRolesReadWorkflowHandlers(transport, options, composedRegistry),
  });
}

export const composeRolesRead = composeRolesReadOperations;
export const composeRolesReads = composeRolesReadOperations;
export const composeRoles = composeRolesReadOperations;
export const composeRole = composeRolesReadOperations;
export const composeRoleReads = composeRolesReadOperations;
export const composeRoleRead = composeRolesReadOperations;
export const roleReadOverlay = rolesReadOverlayProjection;
