import {
  OperationIdSchema,
  operationIdentityFromId,
  type OperationId,
} from '../../../contracts/operation.js';
import { JsonValueSchema } from '../../../contracts/request.js';
import {
  ERROR_CODES,
  errorResult,
  successResult,
  type NormalizedError,
  type ResultEnvelope,
} from '../../../contracts/result.js';
import type { AccountId } from '../../../contracts/account.js';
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
  DEFAULT_ROLES_BATCH_MAX,
  PROJECT_ROLES_BATCH_MAX,
  ROLES_CREATE_BATCH_MAX,
  ROLES_MAX_BATCH_SIZE,
  ROLES_MAX_REQUEST_ID_LENGTH,
  ROLES_MAX_RIGHTS_PROPERTIES,
  ROLES_MAX_TEXT_LENGTH,
  rolesCreateId,
  rolesDeleteByIdId,
  rolesUpdateByIdId,
  rolesWriteOverlayProjection,
  rolesWriteRightsDefinitions,
  rolesWriteRightsPropertySchema,
} from './overlay.js';

export {
  DEFAULT_ROLES_BATCH_MAX,
  PROJECT_ROLES_BATCH_MAX,
  ROLES_BATCH_MAX,
  ROLES_CREATE_BATCH_MAX,
  ROLES_MAX_BATCH_SIZE,
  ROLES_MAX_REQUEST_ID_LENGTH,
  ROLES_MAX_RIGHTS_DEPTH,
  ROLES_MAX_RIGHTS_PROPERTIES,
  ROLES_MAX_TEXT_LENGTH,
  Roles_create,
  Roles_deleteById,
  Roles_updateById,
  roleCreateBodySchema,
  roleCreateId,
  roleCreateNameSchema,
  roleCreateRequestIdSchema,
  roleDeleteByIdId,
  rolesDeleteByIdId,
  roleOperationIds,
  roleRightsSchema,
  roleUpdateByIdBodySchema,
  roleUpdateByIdId,
  roleUpdateNameSchema,
  roleUpdateRequestIdSchema,
  rolesCreateBodySchema,
  rolesCreateId,
  rolesCreateRequestBodySchema,
  rolesMutationOperationIds,
  rolesMutationOverlayOperations,
  rolesUpdateByIdBodySchema,
  rolesUpdateByIdId,
  rolesWriteOperationIds,
  roleWriteOverlayOperations,
  rolesWriteOverlayOperations,
  rolesWriteOverlayProjection,
  rolesWriteRightsDefinitions,
  rolesWriteRightsPropertySchema,
  rolesWriteRightsSchema,
  rolesUpdateByIdRequestBodySchema,
} from './overlay.js';

const MAX_SAFE_ID = Number.MAX_SAFE_INTEGER;
const MAX_INT32 = 2_147_483_647;
const JSON_MEDIA_TYPE = 'application/json';
const GENERATED_REQUEST_ID_PREFIX = 'amocli-t18d-';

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

const requestIdSchema: JsonSchema = {
  type: 'string',
  minLength: 1,
  maxLength: ROLES_MAX_REQUEST_ID_LENGTH,
};

const linksSchema: JsonSchema = {
  type: 'object',
  maxProperties: 64,
  additionalProperties: true,
};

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

function arraySchema(item: JsonSchema, minItems = 0, maxItems = ROLES_MAX_BATCH_SIZE): JsonSchema {
  return { type: 'array', minItems, maxItems, items: item };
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
  required: readonly string[],
): JsonSchema {
  return withRightsDefinitions(objectSchema(properties, required));
}

const roleCreateResponseItemSchema: JsonSchema = {
  allOf: [
    {
      type: 'object',
      properties: {
        _embedded: {
          type: 'object',
          properties: {
            users: arraySchema(
              objectSchema({ id: positiveIdSchema }, ['id'], true),
              0,
              ROLES_MAX_RIGHTS_PROPERTIES,
            ),
          },
          required: [],
          additionalProperties: true,
          maxProperties: ROLES_MAX_RIGHTS_PROPERTIES,
        },
        _links: linksSchema,
        id: positiveIdSchema,
        name: { type: 'string', maxLength: ROLES_MAX_TEXT_LENGTH },
        rights: rolesWriteRightsPropertySchema,
      },
      required: ['id'],
      additionalProperties: true,
      maxProperties: ROLES_MAX_RIGHTS_PROPERTIES,
    },
    {
      type: 'object',
      properties: { request_id: requestIdSchema },
      required: [],
      additionalProperties: true,
      maxProperties: ROLES_MAX_RIGHTS_PROPERTIES,
    },
  ],
};

function withRightsDefinitions(schema: JsonSchema): JsonSchema {
  if (typeof schema === 'boolean') throw new TypeError('role response schema must be an object');
  return { $defs: rolesWriteRightsDefinitions, ...schema };
}

const rolesCreateResponseSchema: JsonSchema = withRightsDefinitions(
  objectSchema(
    {
      _embedded: objectSchema(
        { roles: arraySchema(roleCreateResponseItemSchema, 1, ROLES_CREATE_BATCH_MAX) },
        ['roles'],
        true,
        ROLES_MAX_RIGHTS_PROPERTIES,
      ),
      _links: linksSchema,
      _total_items: nonNegativeInt32Schema,
    },
    ['_embedded'],
    true,
    ROLES_MAX_RIGHTS_PROPERTIES,
  ),
);

const rolesUpdateResponseSchema: JsonSchema = withRightsDefinitions({
  type: 'object',
  properties: {
    _embedded: {
      type: 'object',
      properties: {
        users: arraySchema(
          objectSchema({ id: positiveIdSchema }, ['id'], true),
          0,
          ROLES_MAX_RIGHTS_PROPERTIES,
        ),
      },
      required: [],
      additionalProperties: true,
      maxProperties: ROLES_MAX_RIGHTS_PROPERTIES,
    },
    _links: linksSchema,
    id: positiveIdSchema,
    name: { type: 'string', minLength: 1, maxLength: ROLES_MAX_TEXT_LENGTH },
    rights: rolesWriteRightsPropertySchema,
  },
  required: ['id'],
  additionalProperties: true,
  maxProperties: ROLES_MAX_RIGHTS_PROPERTIES,
});

const rolesDeleteResponseSchema: JsonSchema = objectSchema(
  { _embedded: objectSchema({}, [], true), _links: linksSchema },
  [],
  true,
  ROLES_MAX_RIGHTS_PROPERTIES,
);

export const roleCreateResponseSchema = rolesCreateResponseSchema;
export const rolesCreateResponseProjectionSchema = rolesCreateResponseSchema;
export const rolesUpdateByIdResponseSchema = rolesUpdateResponseSchema;
export const roleUpdateByIdResponseSchema = rolesUpdateResponseSchema;
export const rolesDeleteByIdResponseSchema = rolesDeleteResponseSchema;
export const roleDeleteByIdResponseSchema = rolesDeleteResponseSchema;

const createResponse: RegistryResponseProjection = {
  mediaType: JSON_MEDIA_TYPE,
  schema: rolesCreateResponseSchema,
};
const updateResponse: RegistryResponseProjection = {
  mediaType: JSON_MEDIA_TYPE,
  schema: rolesUpdateResponseSchema,
};
const deleteResponse: RegistryResponseProjection = {
  mediaType: JSON_MEDIA_TYPE,
  schema: rolesDeleteResponseSchema,
};

export type RolesWriteOperationDefinition = {
  readonly id: OperationId;
  readonly request: {
    readonly parameters: readonly RegistryParameter[];
    readonly body: RegistryRequestBody | null;
    readonly inputSchema: JsonSchema;
  };
  readonly response: RegistryResponseProjection;
};
export type RoleWriteOperationDefinition = RolesWriteOperationDefinition;
export type RolesMutationOperationDefinition = RolesWriteOperationDefinition;
export type RolesWriteResponseValidator = (value: unknown) => ValidationResult;
export type RoleWriteResponseValidator = RolesWriteResponseValidator;
export type RolesWriteWorkflowHandlers = Readonly<Record<string, CustomWorkflowHandler>>;
export type RoleWriteWorkflowHandlers = RolesWriteWorkflowHandlers;
export type RolesWriteHandlerOptions = { readonly maxBatchSize?: number };
export type RoleWriteHandlerOptions = RolesWriteHandlerOptions;

const roleIdParameter: RegistryParameter = {
  name: 'id',
  location: 'path',
  required: true,
  repeated: false,
  nullable: false,
  schema: positiveIdSchema,
};

function bodySchema(overlay: NormalizedOverlay, operationId: OperationId): JsonSchema {
  const schema = overlay.operations[operationId]?.requestBodySchema;
  if (schema === undefined || typeof schema === 'boolean') {
    throw new Error(`roles-write overlay request body schema is missing: ${operationId}`);
  }
  return schema;
}

function definitionsForOverlay(
  overlay: NormalizedOverlay,
): readonly RolesWriteOperationDefinition[] {
  const expected = [rolesCreateId, rolesUpdateByIdId, rolesDeleteByIdId].sort();
  const actual = Object.keys(overlay.operations).sort();
  if (expected.length !== actual.length || expected.some((id, index) => id !== actual[index])) {
    throw new Error('roles-write overlay must contain exactly the operations');
  }
  for (const operationId of expected) {
    if (overlay.operations[operationId]?.rawBody !== false) {
      throw new Error(`roles-write overlay RAW_BODY projection is invalid: ${operationId}`);
    }
  }
  const createBody = bodySchema(overlay, rolesCreateId);
  const updateBody = bodySchema(overlay, rolesUpdateByIdId);
  if (overlay.operations[rolesDeleteByIdId]?.requestBodySchema !== undefined) {
    throw new Error('roles-write delete-by-id must remain bodyless');
  }
  return [
    {
      id: rolesCreateId,
      request: {
        parameters: [],
        body: jsonBody(createBody),
        inputSchema: inputSchema({ body: createBody }, ['body']),
      },
      response: createResponse,
    },
    {
      id: rolesUpdateByIdId,
      request: {
        parameters: [roleIdParameter],
        body: jsonBody(updateBody),
        inputSchema: inputSchema({ body: updateBody, id: positiveIdSchema }, ['body', 'id']),
      },
      response: updateResponse,
    },
    {
      id: rolesDeleteByIdId,
      request: {
        parameters: [roleIdParameter],
        body: null,
        inputSchema: inputSchema({ id: positiveIdSchema }, ['id']),
      },
      response: deleteResponse,
    },
  ];
}

export function normalizeRolesWriteOverlay(
  input: unknown = rolesWriteOverlayProjection,
): NormalizedOverlay {
  const normalized = normalizeOverlay(input, 't18d-roles-write');
  definitionsForOverlay(normalized);
  return normalized;
}

export const normalizeRoleWriteOverlay = normalizeRolesWriteOverlay;
export const normalizeRolesMutationOverlay = normalizeRolesWriteOverlay;

const defaultOverlay = normalizeRolesWriteOverlay();
const definitions = definitionsForOverlay(defaultOverlay);

function keyed<T extends { readonly id: string }>(
  items: readonly T[],
): Readonly<Record<string, T>> {
  const result: Record<string, T> = {};
  for (const item of items) result[item.id] = item;
  return Object.freeze(result);
}

export const rolesWriteOperationDefinitions = keyed(definitions);
export const rolesMutationOperationDefinitions = rolesWriteOperationDefinitions;
export const roleWriteOperationDefinitions = rolesWriteOperationDefinitions;
export const roleOperationDefinitions = rolesWriteOperationDefinitions;
export const rolesOperationDefinitions = rolesWriteOperationDefinitions;

export const rolesWriteArgumentSchemas = Object.freeze(
  Object.fromEntries(
    definitions.map((definition) => [definition.id, definition.request.inputSchema]),
  ),
) as Readonly<Record<string, JsonSchema>>;
export const rolesMutationArgumentSchemas = rolesWriteArgumentSchemas;
export const roleArgumentSchemas = rolesWriteArgumentSchemas;
export const rolesArgumentSchemas = rolesWriteArgumentSchemas;

export const rolesWriteResponseValidators = Object.freeze(
  Object.fromEntries(
    definitions.map((definition) => [
      definition.id,
      (value: unknown) => validateJsonValue(value, definition.response.schema),
    ]),
  ),
) as Readonly<Record<string, RolesWriteResponseValidator>>;
export const rolesMutationResponseValidators = rolesWriteResponseValidators;
export const roleResponseValidators = rolesWriteResponseValidators;
export const rolesResponseValidators = rolesWriteResponseValidators;

export function rolesWriteOperationDefinition(operationId: unknown): RolesWriteOperationDefinition {
  const parsed = OperationIdSchema.safeParse(operationId);
  if (!parsed.success) throw new TypeError('roles-write operation ID is invalid');
  const definition = rolesWriteOperationDefinitions[parsed.data];
  if (definition === undefined) {
    throw new TypeError(`roles-write operation is not defined: ${parsed.data}`);
  }
  return definition;
}

export const roleWriteOperationDefinition = rolesWriteOperationDefinition;
export const rolesMutationOperationDefinition = rolesWriteOperationDefinition;
export const roleOperationDefinition = rolesWriteOperationDefinition;

function definitionPath(definition: RolesWriteOperationDefinition): string {
  return operationIdentityFromId(definition.id).path;
}

function expectedRisk(operationId: OperationId): {
  readonly method: 'POST' | 'PATCH' | 'DELETE';
  readonly effect: 'create-or-action' | 'update' | 'delete-or-unlink';
  readonly confirmation: 'required';
  readonly level: 'high';
  readonly reversible: boolean;
  readonly blastRadius: 'account';
  readonly externalEffect: 'account-configuration-change';
} {
  if (operationId === rolesCreateId) {
    return {
      method: 'POST',
      effect: 'create-or-action',
      confirmation: 'required',
      level: 'high',
      reversible: true,
      blastRadius: 'account',
      externalEffect: 'account-configuration-change',
    };
  }
  if (operationId === rolesUpdateByIdId) {
    return {
      method: 'PATCH',
      effect: 'update',
      confirmation: 'required',
      level: 'high',
      reversible: true,
      blastRadius: 'account',
      externalEffect: 'account-configuration-change',
    };
  }
  return {
    method: 'DELETE',
    effect: 'delete-or-unlink',
    confirmation: 'required',
    level: 'high',
    reversible: false,
    blastRadius: 'account',
    externalEffect: 'account-configuration-change',
  };
}

export function composeRolesWriteOperation(
  operation: RegistryOperation,
  definition: RolesWriteOperationDefinition,
): RegistryOperation {
  if (operation.metadata.id !== definition.id) {
    throw new Error(`roles-write operation definition does not match ${definition.id}`);
  }
  const identity = operationIdentityFromId(definition.id);
  const risk = expectedRisk(definition.id);
  if (
    !operation.dispatchable ||
    identity.product !== 'amocrm' ||
    identity.service !== 'crm' ||
    identity.method !== risk.method ||
    operation.metadata.product !== 'amocrm' ||
    operation.metadata.service !== 'crm' ||
    operation.metadata.family !== 'users-roles' ||
    operation.metadata.method !== risk.method ||
    operation.metadata.path !== definitionPath(definition) ||
    operation.metadata.availability !== 'documented' ||
    operation.metadata.scope !== 'included' ||
    operation.metadata.risk.effect !== risk.effect ||
    operation.metadata.risk.level !== risk.level ||
    operation.metadata.risk.confirmation !== risk.confirmation ||
    operation.metadata.risk.blastRadius !== risk.blastRadius ||
    operation.metadata.risk.externalEffect !== risk.externalEffect ||
    operation.metadata.risk.reversible !== risk.reversible
  ) {
    throw new Error(`roles-write operation risk or path is not owned: ${definition.id}`);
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

export const composeRoleWriteOperation = composeRolesWriteOperation;
export const composeRolesMutationOperation = composeRolesWriteOperation;

export function composeRolesWriteRegistry(
  registry: Registry,
  overlayInput: unknown = rolesWriteOverlayProjection,
): Registry {
  const overlay = normalizeRolesWriteOverlay(overlayInput);
  const operations: Record<string, RegistryOperation> = { ...registry.operations };
  for (const definition of definitionsForOverlay(overlay)) {
    const operation = operations[definition.id];
    if (operation === undefined)
      throw new Error(`roles-write operation is missing: ${definition.id}`);
    operations[definition.id] = composeRolesWriteOperation(operation, definition);
  }
  return { ...registry, operations };
}

export const composeRoleWriteRegistry = composeRolesWriteRegistry;
export const composeRolesMutationRegistry = composeRolesWriteRegistry;

export const ROLES_DELETE_ACTION_FIELD_PATH = '/action';
export const ROLE_DELETE_ACTION_FIELD_PATH = ROLES_DELETE_ACTION_FIELD_PATH;

export function extractRolesWriteMutationFieldPaths(
  argumentsValue: unknown,
  operation: RegistryOperation,
): readonly string[] {
  if (operation.metadata.id === rolesDeleteByIdId) {
    return normalizeMutatedFieldPaths([ROLES_DELETE_ACTION_FIELD_PATH]);
  }
  return normalizeMutatedFieldPaths(collectBodyMutatedFieldPaths(argumentsValue));
}

export const extractRoleWriteMutationFieldPaths = extractRolesWriteMutationFieldPaths;
export const rolesMutationFieldPaths = extractRolesWriteMutationFieldPaths;

export const rolesWriteMutationFieldExtractors: Readonly<Record<string, MutationFieldExtractor>> =
  Object.freeze({
    [rolesCreateId]: extractRolesWriteMutationFieldPaths,
    [rolesUpdateByIdId]: extractRolesWriteMutationFieldPaths,
    [rolesDeleteByIdId]: extractRolesWriteMutationFieldPaths,
  });
export const roleWriteMutationFieldExtractors = rolesWriteMutationFieldExtractors;
export const rolesMutationFieldExtractors = rolesWriteMutationFieldExtractors;
export const mutationFieldExtractors: MutationFieldExtractors = rolesWriteMutationFieldExtractors;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function assertArguments(value: unknown, schema: JsonSchema): Record<string, unknown> {
  if (!validateJsonValue(value, schema).success || !isRecord(value)) {
    throw new ExecutorValidationError('roles-write arguments are invalid');
  }
  return value;
}

function assertSafeId(value: unknown, name: string): number {
  if (
    typeof value !== 'number' ||
    !Number.isSafeInteger(value) ||
    value < 1 ||
    value > MAX_SAFE_ID
  ) {
    throw new ExecutorValidationError(`role ${name} must be a positive safe integer`);
  }
  return value;
}

function compilePath(
  definition: RolesWriteOperationDefinition,
  args: Record<string, unknown>,
): string {
  let path = definitionPath(definition);
  for (const parameter of definition.request.parameters) {
    if (parameter.location !== 'path') continue;
    if (!Object.hasOwn(args, parameter.name) || args[parameter.name] === undefined) {
      throw new ExecutorValidationError(`role path parameter ${parameter.name} is missing`);
    }
    path = path.replaceAll(
      `{${parameter.name}}`,
      encodeURIComponent(String(assertSafeId(args[parameter.name], parameter.name))),
    );
  }
  if (path.includes('{') || path.includes('}')) {
    throw new ExecutorValidationError('role path is unresolved');
  }
  return path;
}

function serializeBody(value: unknown): string {
  try {
    const serialized = JSON.stringify(value);
    if (serialized === undefined) throw new Error('undefined');
    return serialized;
  } catch {
    throw new ExecutorValidationError('role request body cannot be serialized');
  }
}

export type RoleRequestIdCorrelation = {
  readonly requestId: string;
  readonly provided: boolean;
};
export type RolesRequestIdCorrelation = RoleRequestIdCorrelation;
export type RolesWriteResponseCorrelation =
  | {
      readonly kind: 'create';
      readonly count: number;
      readonly requestIds: readonly RoleRequestIdCorrelation[];
    }
  | {
      readonly kind: 'update-by-id';
      readonly entityId: number;
    };
export type RoleResponseCorrelation = RolesWriteResponseCorrelation;
export type RolesResponseCorrelation = RolesWriteResponseCorrelation;

function nextGeneratedRequestId(index: number, reserved: ReadonlySet<string>): string {
  let candidateIndex = index;
  let candidate = `${GENERATED_REQUEST_ID_PREFIX}${candidateIndex + 1}`;
  while (reserved.has(candidate)) {
    candidateIndex += 1;
    candidate = `${GENERATED_REQUEST_ID_PREFIX}${candidateIndex + 1}`;
  }
  return candidate;
}

export function correlateRolesCreateArguments(
  argumentsValue: unknown,
  inputSchema: JsonSchema = rolesWriteOperationDefinitions[rolesCreateId]!.request.inputSchema,
): {
  readonly arguments: Record<string, unknown>;
  readonly correlation: Extract<RolesWriteResponseCorrelation, { readonly kind: 'create' }>;
} {
  const args = assertArguments(argumentsValue, inputSchema);
  const body = args['body'];
  if (!Array.isArray(body)) {
    throw new ExecutorValidationError('roles-create body must be an array');
  }
  const reserved = new Set<string>();
  for (const item of body) {
    if (!isRecord(item)) throw new ExecutorValidationError('roles-create item is invalid');
    if (!Object.hasOwn(item, 'request_id')) continue;
    const requestId = item['request_id'];
    if (
      typeof requestId !== 'string' ||
      requestId.length === 0 ||
      requestId.length > ROLES_MAX_REQUEST_ID_LENGTH ||
      reserved.has(requestId)
    ) {
      throw new ExecutorValidationError('roles request_id values must be unique and valid');
    }
    reserved.add(requestId);
  }
  const seen = new Set<string>();
  const requestIds: RoleRequestIdCorrelation[] = [];
  const correlatedBody = body.map((item, index) => {
    if (!isRecord(item)) throw new ExecutorValidationError('roles-create item is invalid');
    const provided = Object.hasOwn(item, 'request_id');
    const requestId = provided
      ? item['request_id']
      : nextGeneratedRequestId(index, new Set([...seen, ...reserved]));
    if (
      typeof requestId !== 'string' ||
      requestId.length === 0 ||
      requestId.length > ROLES_MAX_REQUEST_ID_LENGTH ||
      seen.has(requestId)
    ) {
      throw new ExecutorValidationError('roles request_id values must be unique and valid');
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

function effectiveDefinition(
  definition: RolesWriteOperationDefinition,
  composedOperation: RegistryOperation | undefined,
): RolesWriteOperationDefinition {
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

function normalizedMutationArguments(
  definition: RolesWriteOperationDefinition,
  value: unknown,
  inputSchema: JsonSchema,
): {
  readonly arguments: Record<string, unknown>;
  readonly correlation?: RolesWriteResponseCorrelation;
} {
  const identity = operationIdentityFromId(definition.id);
  if (identity.method === 'POST') return correlateRolesCreateArguments(value, inputSchema);
  const args = assertArguments(value, inputSchema);
  if (definition.id === rolesUpdateByIdId) {
    return {
      arguments: args,
      correlation: { kind: 'update-by-id', entityId: assertSafeId(args['id'], 'id') },
    };
  }
  return { arguments: args };
}

export function compileRolesWriteRequest(
  operationId: unknown,
  argumentsValue: unknown,
  accountId: AccountId,
  signal: AbortSignal,
  composedOperation?: RegistryOperation,
): TransportRequest {
  const baseDefinition = rolesWriteOperationDefinition(operationId);
  const definition = effectiveDefinition(baseDefinition, composedOperation);
  const normalized = normalizedMutationArguments(
    definition,
    argumentsValue,
    definition.request.inputSchema,
  );
  const identity = operationIdentityFromId(definition.id);
  if (identity.method !== 'POST' && identity.method !== 'PATCH' && identity.method !== 'DELETE') {
    throw new ExecutorValidationError('roles-write operation method is not callable');
  }
  const requestBody = composedOperation?.request.body ?? definition.request.body;
  const body = requestBody === null ? undefined : serializeBody(normalized.arguments['body']);
  return {
    accountId,
    method: identity.method,
    path: compilePath(definition, normalized.arguments),
    effect:
      composedOperation?.metadata.risk.effect ??
      (identity.method === 'POST'
        ? 'create-or-action'
        : identity.method === 'PATCH'
          ? 'update'
          : 'delete-or-unlink'),
    operationId: definition.id,
    headers: {
      accept: composedOperation?.response?.mediaType ?? definition.response.mediaType,
      ...(body === undefined ? {} : { 'content-type': requestBody?.mediaType ?? JSON_MEDIA_TYPE }),
    },
    ...(body === undefined ? {} : { body }),
    signal,
  };
}

export const compileRoleWriteRequest = compileRolesWriteRequest;
export const compileRolesMutationRequest = compileRolesWriteRequest;
export const compileRoleRequest = compileRolesWriteRequest;
export const compileRolesRequest = compileRolesWriteRequest;

function jsonMediaType(mediaType: string | null | undefined): boolean {
  if (mediaType === null || mediaType === undefined) return false;
  const value = mediaType.toLowerCase().split(';', 1)[0] ?? '';
  return value === JSON_MEDIA_TYPE || value.endsWith('+json');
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
      ERROR_CODES.UNKNOWN_OUTCOME,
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

function responseRoles(value: unknown): readonly Record<string, unknown>[] {
  if (!isRecord(value)) return [];
  const embedded = value['_embedded'];
  if (!isRecord(embedded) || !Array.isArray(embedded['roles'])) return [];
  return embedded['roles'].filter(isRecord);
}

function assertUnique(values: readonly (string | number)[], label: string): void {
  if (new Set(values).size !== values.length) throw new Error(`${label} are not unique`);
}

function assertCreateResponseCorrelation(
  value: unknown,
  correlation: Extract<RolesWriteResponseCorrelation, { readonly kind: 'create' }>,
): void {
  const items = responseRoles(value);
  if (items.length !== correlation.count || correlation.requestIds.length !== correlation.count) {
    throw new Error('roles response item count does not match the submitted batch');
  }
  const responseIds = items.map((item) => assertSafeId(item['id'], 'response role id'));
  assertUnique(responseIds, 'roles response IDs');
  const actualRequestIds = items.map((item) => item['request_id']);
  if (
    actualRequestIds.some(
      (requestId) =>
        typeof requestId !== 'string' ||
        requestId.length === 0 ||
        requestId.length > ROLES_MAX_REQUEST_ID_LENGTH,
    )
  ) {
    throw new Error('roles response request ID is missing');
  }
  const actual = actualRequestIds as readonly string[];
  assertUnique(actual, 'roles response request IDs');
  items.forEach((_item, index) => {
    const expected = correlation.requestIds[index];
    const actualRequestId = actual[index];
    if (expected === undefined || actualRequestId === undefined) {
      throw new Error('roles response correlation is incomplete');
    }
    if (expected.provided && actualRequestId === expected.requestId) return;
    if (!expected.provided && actualRequestId === String(index)) return;
    throw new Error('roles response request IDs do not match submitted explicit IDs or positions');
  });
}

function assertUpdateResponseCorrelation(
  value: unknown,
  correlation: Extract<RolesWriteResponseCorrelation, { readonly kind: 'update-by-id' }>,
): void {
  if (!isRecord(value) || value['id'] !== correlation.entityId) {
    throw new Error('role response ID does not match the submitted target');
  }
}

function assertResponseCorrelation(
  value: unknown,
  correlation: RolesWriteResponseCorrelation | undefined,
): void {
  if (correlation === undefined) return;
  if (correlation.kind === 'create') {
    assertCreateResponseCorrelation(value, correlation);
    return;
  }
  assertUpdateResponseCorrelation(value, correlation);
}

export function parseRolesWriteResponse(
  operationId: unknown,
  response: BoundedHttpResponse,
  correlation?: RolesWriteResponseCorrelation,
): ResultEnvelope {
  const definition = rolesWriteOperationDefinition(operationId);
  const identity = operationIdentityFromId(definition.id);
  const error = responseError(response);
  if (error !== undefined) return errorResult(definition.id, error);
  if (identity.method === 'DELETE') {
    if (response.status !== 200 || response.body.byteLength === 0) {
      return invalidMutationResponse(definition.id, response, 'delete-response-invalid');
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
    const validator = rolesWriteResponseValidators[definition.id];
    if (validator === undefined || !validator(value).success) {
      return invalidMutationResponse(definition.id, response, 'response-schema-invalid');
    }
    const parsed = JsonValueSchema.safeParse(value);
    if (!parsed.success) {
      return invalidMutationResponse(definition.id, response, 'response-value-invalid');
    }
    return successResult(definition.id, parsed.data);
  }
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
  const validator = rolesWriteResponseValidators[definition.id];
  if (validator === undefined || !validator(value).success) {
    return invalidMutationResponse(definition.id, response, 'response-schema-invalid');
  }
  try {
    assertResponseCorrelation(value, correlation);
  } catch {
    return invalidMutationResponse(definition.id, response, 'response-correlation-invalid');
  }
  const parsed = JsonValueSchema.safeParse(value);
  if (!parsed.success) {
    return invalidMutationResponse(definition.id, response, 'response-value-invalid');
  }
  return successResult(definition.id, parsed.data);
}

export const parseRoleWriteResponse = parseRolesWriteResponse;
export const parseRolesMutationResponse = parseRolesWriteResponse;
export const parseRoleResponse = parseRolesWriteResponse;
export const parseRolesResponse = parseRolesWriteResponse;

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

function validatedMaxBatchSize(options: RolesWriteHandlerOptions | undefined): number {
  const maximum = options?.maxBatchSize ?? DEFAULT_ROLES_BATCH_MAX;
  if (!Number.isSafeInteger(maximum) || maximum < 1 || maximum > PROJECT_ROLES_BATCH_MAX) {
    throw new TypeError(`roles-write batch max must be between 1 and ${PROJECT_ROLES_BATCH_MAX}`);
  }
  return maximum;
}

export function createRolesWriteWorkflowHandlers(
  transport: ExecutorTransport,
  options?: RolesWriteHandlerOptions,
  composedRegistry?: Registry,
): RolesWriteWorkflowHandlers {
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
      const normalized = normalizedMutationArguments(
        definition,
        argumentsValue,
        definition.request.inputSchema,
      );
      const body = normalized.arguments['body'];
      if (Array.isArray(body) && body.length > maximum) {
        throw new ExecutorValidationError(`roles-write batch contains more than ${maximum} items`);
      }
      const request = compileRolesWriteRequest(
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
        const response = await transport.request(request, transportObserver);
        if (!dispatched) {
          dispatched = true;
          observer.onDispatch();
        }
        return {
          result: parseRolesWriteResponse(baseDefinition.id, response, normalized.correlation),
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

export const createRoleWriteWorkflowHandlers = createRolesWriteWorkflowHandlers;
export const createRolesMutationWorkflowHandlers = createRolesWriteWorkflowHandlers;
export const createRoleWorkflowHandlers = createRolesWriteWorkflowHandlers;
export const createRolesWorkflowHandlers = createRolesWriteWorkflowHandlers;

export type RolesWriteComposition = {
  readonly registry: Registry;
  readonly customWorkflowHandlers: RolesWriteWorkflowHandlers;
  readonly mutationFieldExtractors: MutationFieldExtractors;
};
export type RoleWriteComposition = RolesWriteComposition;
export type RolesMutationComposition = RolesWriteComposition;

export function composeRolesWrite(
  registry: Registry,
  transport: ExecutorTransport,
  options?: RolesWriteHandlerOptions,
  overlayInput: unknown = rolesWriteOverlayProjection,
): RolesWriteComposition {
  const composedRegistry = composeRolesWriteRegistry(registry, overlayInput);
  return Object.freeze({
    registry: composedRegistry,
    customWorkflowHandlers: createRolesWriteWorkflowHandlers(transport, options, composedRegistry),
    mutationFieldExtractors: rolesWriteMutationFieldExtractors,
  });
}

export const composeRoleWrite = composeRolesWrite;
export const composeRolesMutation = composeRolesWrite;
export const composeRolesWriteOperations = composeRolesWrite;
export const composeRolesMutationOperations = composeRolesWrite;
export const rolesWriteOverlay = rolesWriteOverlayProjection;
export const rolesMutationOverlay = rolesWriteOverlayProjection;
export const roleWriteOverlay = rolesWriteOverlayProjection;
