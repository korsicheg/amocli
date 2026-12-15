import {
  AccountConfigSchema,
  AccountIdSchema,
  HostPolicySchema,
  OperationIdSchema,
  operationIdentityFromId,
  type AccountConfig,
  type AccountId,
  type OperationId,
} from '../../../../contracts/index.js';
import {
  ERROR_CODES,
  errorResult,
  successResult,
  type NormalizedError,
  type ResultEnvelope,
} from '../../../../contracts/result.js';
import {
  executorError,
  ExecutorValidationError,
  transportResultError,
} from '../../../../executor/errors.js';
import { normalizeMutatedFieldPaths } from '../../../../executor/mutated-fields.js';
import type {
  CustomWorkflowHandler,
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
import { SafeHttpTransport } from '../../../../transport/client.js';
import type { BoundedHttpResponse, TransportRequest } from '../../../../transport/client.js';
import {
  ENTITY_FILES_WRITE_BATCH_MAX,
  ENTITY_FILES_WRITE_PATH,
  EntityFile_add,
  EntityFile_delete,
  EntityFiles_add,
  EntityFiles_delete,
  entityFilesAddId,
  entityFilesAddResponseSchema,
  entityFilesDeleteId,
  entityFilesDeleteResponseSchema,
  entityFilesEntityIdSchema,
  entityFilesEntityTypeSchema,
  entityFilesFileUuidSchema,
  entityFilesWriteBodySchema,
  entityFilesWriteInputSchema,
  entityFilesWriteOverlayProjection,
  entityFilesWriteOperationIds,
} from './overlay.js';

export * from './overlay.js';

const SUCCESS_STATUS = 202;
const HAL_JSON_MEDIA_TYPE = 'application/hal+json';
const JSON_MEDIA_TYPE = 'application/json';
const PROBLEM_JSON_MEDIA_TYPE = 'application/problem+json';
const MAIN_ENTITY_TYPES = ['leads', 'contacts', 'companies', 'customers'] as const;
const TRUSTED_SAFE_HTTP_REQUEST = Object.getOwnPropertyDescriptor(
  SafeHttpTransport.prototype,
  'request',
)?.value as SafeHttpTransport['request'];

export type EntityFilesWriteResponseValidator = (value: unknown) => ValidationResult;
export type EntityFilesWriteWorkflowHandlers = Readonly<Record<string, CustomWorkflowHandler>>;
export type EntityFilesWriteHandlerOptions = Record<never, never>;

export type EntityFilesWriteOperationDefinition = {
  readonly id: OperationId;
  readonly request: {
    readonly parameters: readonly RegistryParameter[];
    readonly body: RegistryRequestBody;
    readonly inputSchema: JsonSchema;
  };
  readonly response: RegistryResponseProjection;
};
export type EntityFileWriteOperationDefinition = EntityFilesWriteOperationDefinition;

function jsonBody(schema: JsonSchema): RegistryRequestBody {
  return {
    required: true,
    mediaType: JSON_MEDIA_TYPE,
    schema,
    rawBodyUnwrapped: false,
  };
}

function response(schema: JsonSchema, mediaType = JSON_MEDIA_TYPE): RegistryResponseProjection {
  return { mediaType, schema };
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

const definitions: readonly EntityFilesWriteOperationDefinition[] = [
  {
    id: entityFilesAddId,
    request: {
      parameters: [
        pathParameter('entity_type', entityFilesEntityTypeSchema),
        pathParameter('entity_id', entityFilesEntityIdSchema),
      ],
      body: jsonBody(entityFilesWriteBodySchema),
      inputSchema: entityFilesWriteInputSchema,
    },
    response: response(entityFilesAddResponseSchema, HAL_JSON_MEDIA_TYPE),
  },
  {
    id: entityFilesDeleteId,
    request: {
      parameters: [
        pathParameter('entity_type', entityFilesEntityTypeSchema),
        pathParameter('entity_id', entityFilesEntityIdSchema),
      ],
      body: jsonBody(entityFilesWriteBodySchema),
      inputSchema: entityFilesWriteInputSchema,
    },
    response: response(entityFilesDeleteResponseSchema, HAL_JSON_MEDIA_TYPE),
  },
];

function keyed<T extends { readonly id: string }>(
  values: readonly T[],
): Readonly<Record<string, T>> {
  const result: Record<string, T> = {};
  for (const value of values) result[value.id] = value;
  return Object.freeze(result);
}

function bodySchema(overlay: NormalizedOverlay, operationId: OperationId): JsonSchema {
  const schema = overlay.operations[operationId]?.requestBodySchema;
  if (schema === undefined) {
    throw new Error(`entity-files write body projection is missing: ${operationId}`);
  }
  return schema;
}

function definitionsForOverlay(
  overlay: NormalizedOverlay,
): readonly EntityFilesWriteOperationDefinition[] {
  const expected = [entityFilesAddId, entityFilesDeleteId].sort();
  const actual = Object.keys(overlay.operations).sort();
  if (expected.length !== actual.length || expected.some((id, index) => id !== actual[index])) {
    throw new Error(
      'entity-files write overlay must contain exactly EntityFiles_add and EntityFiles_delete',
    );
  }
  for (const operationId of expected) {
    if (overlay.operations[operationId]?.rawBody !== false) {
      throw new Error(`entity-files write RAW_BODY projection is invalid: ${operationId}`);
    }
  }
  const writeBody = bodySchema(overlay, entityFilesAddId);
  const deleteBody = bodySchema(overlay, entityFilesDeleteId);
  if (JSON.stringify(writeBody) !== JSON.stringify(deleteBody)) {
    throw new Error('entity-files add and delete body projections must match');
  }
  if (typeof entityFilesWriteInputSchema === 'boolean') {
    throw new Error('entity-files write input schema must be an object');
  }
  const inputSchema: JsonSchema = {
    ...entityFilesWriteInputSchema,
    properties: {
      entity_type: entityFilesEntityTypeSchema,
      entity_id: entityFilesEntityIdSchema,
      body: writeBody,
    },
  };
  return definitions.map((definition) => ({
    ...definition,
    request: {
      ...definition.request,
      body: jsonBody(writeBody),
      inputSchema,
    },
  }));
}

export function normalizeEntityFilesWriteOverlay(
  input: unknown = entityFilesWriteOverlayProjection,
): NormalizedOverlay {
  return normalizeOverlay(input, 't22d-entity-files-write');
}
export const normalizeEntityFileWriteOverlay = normalizeEntityFilesWriteOverlay;
export const normalizeEntityFilesMutationOverlay = normalizeEntityFilesWriteOverlay;

const defaultOverlay = normalizeEntityFilesWriteOverlay();
const effectiveDefinitions = definitionsForOverlay(defaultOverlay);

export const entityFilesWriteOperationDefinitions = keyed(effectiveDefinitions);
export const entityFileWriteOperationDefinitions = entityFilesWriteOperationDefinitions;
export const entityFilesMutationOperationDefinitions = entityFilesWriteOperationDefinitions;
export const entityFilesOperationDefinitions = entityFilesWriteOperationDefinitions;

export const entityFilesWriteArgumentSchemas = Object.freeze(
  Object.fromEntries(
    effectiveDefinitions.map((definition) => [definition.id, definition.request.inputSchema]),
  ),
) as Readonly<Record<string, JsonSchema>>;
export const entityFileWriteArgumentSchemas = entityFilesWriteArgumentSchemas;
export const entityFilesMutationArgumentSchemas = entityFilesWriteArgumentSchemas;
export const entityFilesArgumentSchemas = entityFilesWriteArgumentSchemas;

export const entityFilesWriteResponseValidators = Object.freeze(
  Object.fromEntries(
    effectiveDefinitions.map((definition) => [
      definition.id,
      (value: unknown) =>
        value === undefined
          ? { success: true, data: undefined }
          : validateJsonValue(value, definition.response.schema),
    ]),
  ),
) as Readonly<Record<string, EntityFilesWriteResponseValidator>>;
export const entityFileWriteResponseValidators = entityFilesWriteResponseValidators;
export const entityFilesMutationResponseValidators = entityFilesWriteResponseValidators;
export const entityFilesResponseValidators = entityFilesWriteResponseValidators;

export function entityFilesWriteOperationDefinition(
  operationId: unknown,
): EntityFilesWriteOperationDefinition {
  const parsed = OperationIdSchema.safeParse(operationId);
  if (!parsed.success) throw new TypeError('entity-files write operation ID is invalid');
  const definition = entityFilesWriteOperationDefinitions[parsed.data];
  if (definition === undefined) {
    throw new TypeError(`entity-files write operation is not defined: ${parsed.data}`);
  }
  return { ...definition, id: parsed.data };
}
export const entityFileWriteOperationDefinition = entityFilesWriteOperationDefinition;
export const entityFilesMutationOperationDefinition = entityFilesWriteOperationDefinition;
export const entityFilesOperationDefinition = entityFilesWriteOperationDefinition;

const addRisk = Object.freeze({
  effect: 'link-or-replace' as const,
  level: 'medium' as const,
  reversible: true as const,
  blastRadius: 'single' as const,
  externalEffect: 'association-change' as const,
  confirmation: 'conditional' as const,
});
const deleteRisk = Object.freeze({
  effect: 'delete-or-unlink' as const,
  level: 'high' as const,
  reversible: false as const,
  blastRadius: 'single' as const,
  externalEffect: 'association-change' as const,
  confirmation: 'required' as const,
});

export const entityFilesAddRisk = addRisk;
export const entityFilesDeleteRisk = deleteRisk;

function expectedRisk(operationId: OperationId) {
  return operationId === entityFilesAddId ? addRisk : deleteRisk;
}

export function composeEntityFilesWriteOperation(
  operation: RegistryOperation,
  definition: EntityFilesWriteOperationDefinition,
): RegistryOperation {
  if (operation.metadata.id !== definition.id) {
    throw new Error(`entity-files write definition does not match ${definition.id}`);
  }
  const identity = operationIdentityFromId(definition.id);
  const risk = expectedRisk(definition.id);
  if (
    !operation.dispatchable ||
    identity.product !== 'amocrm' ||
    identity.service !== 'crm' ||
    identity.method !== (definition.id === entityFilesAddId ? 'PUT' : 'DELETE') ||
    operation.metadata.product !== 'amocrm' ||
    operation.metadata.service !== 'crm' ||
    operation.metadata.family !== 'entity-files' ||
    operation.metadata.method !== identity.method ||
    operation.metadata.path !== ENTITY_FILES_WRITE_PATH ||
    operation.metadata.scope !== 'included' ||
    operation.metadata.availability !== 'documented' ||
    operation.metadata.risk.effect !== risk.effect ||
    operation.metadata.risk.level !== risk.level ||
    operation.metadata.risk.reversible !== risk.reversible ||
    operation.metadata.risk.blastRadius !== risk.blastRadius ||
    operation.metadata.risk.externalEffect !== risk.externalEffect ||
    operation.metadata.risk.confirmation !== risk.confirmation
  ) {
    throw new Error(`entity-files write route or coverage is not owned: ${definition.id}`);
  }
  return {
    ...operation,
    metadata: {
      ...operation.metadata,
      implementation: 'custom-workflow',
      verification: 'wire-tested',
      auth: {
        ...operation.metadata.auth,
        serviceOrigin: 'account-subdomain',
        credentialAudience: 'crm-service',
      },
      risk,
    },
    request: {
      ...operation.request,
      parameters: definition.request.parameters,
      body: definition.request.body,
      inputSchema: definition.request.inputSchema,
    },
    response: definition.response,
    routing: {
      serviceOrigin: 'account-subdomain',
      credentialAudience: 'crm-service',
    },
  };
}
export const composeEntityFileWriteOperation = composeEntityFilesWriteOperation;
export const composeEntityFilesMutationOperation = composeEntityFilesWriteOperation;

export function composeEntityFilesWriteRegistry(
  registry: Registry,
  overlayInput: unknown = entityFilesWriteOverlayProjection,
): Registry {
  const overlay = normalizeEntityFilesWriteOverlay(overlayInput);
  const operations: Record<string, RegistryOperation> = { ...registry.operations };
  for (const definition of definitionsForOverlay(overlay)) {
    const operation = operations[definition.id];
    if (operation === undefined) {
      throw new Error(`entity-files write operation is missing: ${definition.id}`);
    }
    operations[definition.id] = composeEntityFilesWriteOperation(operation, definition);
  }
  return { ...registry, operations };
}
export const composeEntityFileWriteRegistry = composeEntityFilesWriteRegistry;
export const composeEntityFilesMutationRegistry = composeEntityFilesWriteRegistry;
export const composeEntityFilesRegistry = composeEntityFilesWriteRegistry;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function assertArguments(inputSchema: JsonSchema, value: unknown): Record<string, unknown> {
  if (!isRecord(value) || !validateJsonValue(value, inputSchema).success) {
    throw new ExecutorValidationError('entity-files write arguments are invalid');
  }
  return value;
}

function assertEntityId(value: unknown, name: string): number {
  if (
    typeof value !== 'number' ||
    !Number.isSafeInteger(value) ||
    value < 1 ||
    value > Number.MAX_SAFE_INTEGER
  ) {
    throw new ExecutorValidationError(`${name} must be a positive safe integer`);
  }
  return value;
}

function entityTypePath(value: unknown): string {
  if (typeof value !== 'string') {
    throw new ExecutorValidationError('entity_type must be an evidenced entity type');
  }
  if ((MAIN_ENTITY_TYPES as readonly string[]).includes(value)) return value;
  throw new ExecutorValidationError(
    'entity_type must be one of leads, contacts, companies, customers',
  );
}

function compilePath(args: Record<string, unknown>): string {
  const type = entityTypePath(args['entity_type']);
  const entityId = assertEntityId(args['entity_id'], 'entity_id');
  return ENTITY_FILES_WRITE_PATH.replace('{entity_type}', type).replace(
    '{entity_id}',
    encodeURIComponent(String(entityId)),
  );
}

function safeUuid(value: unknown): string {
  if (typeof value !== 'string' || !validateJsonValue(value, entityFilesFileUuidSchema).success) {
    throw new ExecutorValidationError('entity file UUID is invalid');
  }
  return value;
}

export type EntityFilesWriteResponseCorrelation = {
  readonly fileUuids?: readonly string[];
  readonly uuids?: readonly string[];
  readonly entityType?: string;
  readonly entityId?: number;
};
export type EntityFilesResponseCorrelation = EntityFilesWriteResponseCorrelation;
export type EntityFileWriteResponseCorrelation = EntityFilesWriteResponseCorrelation;
export type EntityFilesAddResponseCorrelation = EntityFilesWriteResponseCorrelation;
export type EntityFilesDeleteResponseCorrelation = EntityFilesWriteResponseCorrelation;

function normalizeWriteArguments(
  inputSchema: JsonSchema,
  argumentsValue: unknown,
): {
  readonly arguments: Record<string, unknown>;
  readonly correlation: EntityFilesWriteResponseCorrelation;
} {
  const args = assertArguments(inputSchema, argumentsValue);
  const entityType = args['entity_type'];
  const entityId = assertEntityId(args['entity_id'], 'entity_id');
  entityTypePath(entityType);
  const body = args['body'];
  if (!Array.isArray(body) || body.length === 0 || body.length > ENTITY_FILES_WRITE_BATCH_MAX) {
    throw new ExecutorValidationError('entity-files write body must be a bounded non-empty array');
  }
  const fileUuids: string[] = [];
  const normalizedBody = body.map((item) => {
    if (!isRecord(item) || Object.keys(item).length !== 1 || Object.keys(item)[0] !== 'file_uuid') {
      throw new ExecutorValidationError('entity-files write accepts only file_uuid fields');
    }
    const fileUuid = safeUuid(item['file_uuid']);
    fileUuids.push(fileUuid);
    return { file_uuid: fileUuid };
  });
  if (new Set(fileUuids).size !== fileUuids.length) {
    throw new ExecutorValidationError('entity-files write UUIDs must be unique');
  }
  return {
    arguments: { ...args, body: normalizedBody },
    correlation:
      typeof entityType === 'string'
        ? { fileUuids, entityType, entityId }
        : { fileUuids, entityId },
  };
}

function effectiveDefinition(
  definition: EntityFilesWriteOperationDefinition,
  composedOperation: RegistryOperation | undefined,
): EntityFilesWriteOperationDefinition {
  if (composedOperation === undefined) return definition;
  return {
    ...definition,
    request: {
      ...definition.request,
      body: composedOperation.request.body ?? definition.request.body,
      inputSchema: composedOperation.request.inputSchema,
    },
    response: composedOperation.response ?? definition.response,
  };
}

export function compileEntityFilesWriteRequest(
  operationId: unknown,
  argumentsValue: unknown,
  accountId: AccountId,
  signal: AbortSignal,
  composedOperation?: RegistryOperation,
): TransportRequest {
  const baseDefinition = entityFilesWriteOperationDefinition(operationId);
  const definition = effectiveDefinition(baseDefinition, composedOperation);
  const normalized = normalizeWriteArguments(definition.request.inputSchema, argumentsValue);
  const checkedAccountId = AccountIdSchema.safeParse(accountId);
  if (!checkedAccountId.success) {
    throw new ExecutorValidationError('entity-files write account ID is invalid');
  }
  const identity = operationIdentityFromId(baseDefinition.id);
  if (identity.method !== 'PUT' && identity.method !== 'DELETE') {
    throw new ExecutorValidationError('entity-files write operation method is not callable');
  }
  const requestBody = definition.request.body;
  let body: string;
  try {
    body = JSON.stringify(normalized.arguments['body']);
  } catch {
    throw new ExecutorValidationError('entity-files write request body cannot be serialized');
  }
  return {
    accountId: checkedAccountId.data,
    method: identity.method,
    path: compilePath(normalized.arguments),
    effect: composedOperation?.metadata.risk.effect ?? expectedRisk(baseDefinition.id).effect,
    operationId: baseDefinition.id,
    signal,
    headers: {
      accept: composedOperation?.response?.mediaType ?? definition.response.mediaType,
      'content-type': requestBody.mediaType,
    },
    body,
  };
}
export const compileEntityFileWriteRequest = compileEntityFilesWriteRequest;
export const compileEntityFilesMutationRequest = compileEntityFilesWriteRequest;
export const compileEntityFilesRequest = compileEntityFilesWriteRequest;

export function compileEntityFilesAddRequest(
  argumentsValue: unknown,
  accountId: AccountId,
  signal: AbortSignal,
  composedOperation?: RegistryOperation,
): TransportRequest {
  return compileEntityFilesWriteRequest(
    entityFilesAddId,
    argumentsValue,
    accountId,
    signal,
    composedOperation,
  );
}
export function compileEntityFilesDeleteRequest(
  argumentsValue: unknown,
  accountId: AccountId,
  signal: AbortSignal,
  composedOperation?: RegistryOperation,
): TransportRequest {
  return compileEntityFilesWriteRequest(
    entityFilesDeleteId,
    argumentsValue,
    accountId,
    signal,
    composedOperation,
  );
}
export const compileEntityFileAddRequest = compileEntityFilesAddRequest;
export const compileEntityFileDeleteRequest = compileEntityFilesDeleteRequest;

function mediaType(response: BoundedHttpResponse): string {
  return response.headers.get('content-type')?.toLowerCase().split(';', 1)[0]?.trim() ?? '';
}

function responseError(response: BoundedHttpResponse): NormalizedError | undefined {
  if (response.status === SUCCESS_STATUS) return undefined;
  if (response.status >= 200 && response.status < 300) {
    return executorError(
      ERROR_CODES.UNKNOWN_OUTCOME,
      'after-reconciliation',
      response.status,
      'response-status-invalid',
    );
  }
  if (mediaType(response) !== PROBLEM_JSON_MEDIA_TYPE) {
    return executorError(
      ERROR_CODES.UNKNOWN_OUTCOME,
      'after-reconciliation',
      response.status,
      'response-media-type-invalid',
    );
  }
  if (response.status === 400 || response.status === 422) {
    return executorError(
      ERROR_CODES.UNKNOWN_OUTCOME,
      'after-reconciliation',
      response.status,
      'upstream-validation',
    );
  }
  if (response.status === 401 || response.status === 403) {
    return executorError(
      ERROR_CODES.UNKNOWN_OUTCOME,
      'after-reconciliation',
      response.status,
      'upstream-authentication',
    );
  }
  if (response.status === 402) {
    return executorError(
      ERROR_CODES.UNKNOWN_OUTCOME,
      'after-reconciliation',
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
    return executorError(
      ERROR_CODES.UNKNOWN_OUTCOME,
      'after-reconciliation',
      response.status,
      'upstream-throttled',
    );
  }
  if (response.status === 404) {
    return executorError(
      ERROR_CODES.UNKNOWN_OUTCOME,
      'after-reconciliation',
      response.status,
      'upstream-not-found',
    );
  }
  return executorError(
    ERROR_CODES.UNKNOWN_OUTCOME,
    'after-reconciliation',
    response.status,
    'mutation-upstream-status',
  );
}

function invalidMutationResult(
  operationId: OperationId,
  response: BoundedHttpResponse,
  reason: string,
): ResultEnvelope {
  return errorResult(
    operationId,
    executorError(ERROR_CODES.UNKNOWN_OUTCOME, 'after-reconciliation', response.status, reason),
  );
}

export function parseEntityFilesWriteResponse(
  operationId: unknown,
  response: BoundedHttpResponse,
  _correlation?: EntityFilesWriteResponseCorrelation,
): ResultEnvelope {
  void _correlation;
  const definition = entityFilesWriteOperationDefinition(operationId);
  const error = responseError(response);
  if (error !== undefined) return errorResult(definition.id, error);
  if (mediaType(response) !== HAL_JSON_MEDIA_TYPE) {
    return invalidMutationResult(definition.id, response, 'response-media-type-invalid');
  }
  if (response.body.byteLength !== 0) {
    return invalidMutationResult(definition.id, response, 'response-body-nonempty');
  }
  return successResult(definition.id);
}
export const parseEntityFileWriteResponse = parseEntityFilesWriteResponse;
export const parseEntityFilesMutationResponse = parseEntityFilesWriteResponse;
export const parseEntityFilesResponse = parseEntityFilesWriteResponse;

export function parseEntityFilesAddResponse(
  response: BoundedHttpResponse,
  correlation?: EntityFilesWriteResponseCorrelation,
): ResultEnvelope {
  return parseEntityFilesWriteResponse(entityFilesAddId, response, correlation);
}
export function parseEntityFilesDeleteResponse(
  response: BoundedHttpResponse,
  correlation?: EntityFilesWriteResponseCorrelation,
): ResultEnvelope {
  return parseEntityFilesWriteResponse(entityFilesDeleteId, response, correlation);
}
export const parseEntityFileAddResponse = parseEntityFilesAddResponse;
export const parseEntityFileDeleteResponse = parseEntityFilesDeleteResponse;

function mutationTransportFailure(error: unknown): NormalizedError {
  const rawStatus =
    error instanceof Error ? (error as Error & { readonly status?: unknown }).status : undefined;
  const status =
    typeof rawStatus === 'number' && rawStatus >= 0 && rawStatus <= 599 ? rawStatus : undefined;
  return transportResultError(
    ERROR_CODES.UNKNOWN_OUTCOME,
    true,
    status,
    'mutation-dispatch-failure',
  );
}

type EntityFilesWriteTransportSnapshot = {
  readonly accountId: AccountId;
  readonly crmOrigin: string;
  readonly request: SafeHttpTransport['request'];
};

function snapshotCrmTransport(
  transport: SafeHttpTransport,
  accountInput: AccountConfig,
): EntityFilesWriteTransportSnapshot {
  if (
    !(transport instanceof SafeHttpTransport) ||
    Object.getPrototypeOf(transport) !== SafeHttpTransport.prototype
  ) {
    throw new TypeError('entity-files write requires a trusted CRM SafeHttpTransport instance');
  }
  if (Object.hasOwn(transport, 'request')) {
    throw new TypeError(
      'entity-files write rejects an overridden SafeHttpTransport request method',
    );
  }
  const account = AccountConfigSchema.parse(accountInput);
  const accountId = AccountIdSchema.safeParse(transport.accountId);
  if (!accountId.success || accountId.data !== account.identity.accountId) {
    throw new TypeError('entity-files write transport account binding is invalid');
  }
  const policy = HostPolicySchema.safeParse(transport.hostPolicy);
  const crmOriginBinding = account.origins.find(
    (origin) => origin.serviceOrigin === 'account-subdomain',
  );
  if (!policy.success || crmOriginBinding === undefined) {
    throw new TypeError('entity-files write CRM transport binding is invalid');
  }
  const crmOrigin = new URL(crmOriginBinding.baseUrl).origin;
  if (
    policy.data.serviceOrigin !== 'account-subdomain' ||
    policy.data.credentialAudience !== 'crm-service' ||
    new URL(policy.data.allowedBaseUrl).origin !== crmOrigin
  ) {
    throw new TypeError('entity-files write must use the immutable CRM transport, not Files drive');
  }
  return Object.freeze({
    accountId: accountId.data,
    crmOrigin,
    request: TRUSTED_SAFE_HTTP_REQUEST.bind(transport),
  });
}

function responseHasBoundCrmOrigin(response: BoundedHttpResponse, crmOrigin: string): boolean {
  try {
    return new URL(response.url).origin === crmOrigin;
  } catch {
    return false;
  }
}

export function createEntityFilesWriteWorkflowHandlers(
  transport: SafeHttpTransport,
  account: AccountConfig,
  composedRegistry?: Registry,
  _options?: EntityFilesWriteHandlerOptions,
): EntityFilesWriteWorkflowHandlers {
  void _options;
  const snapshot = snapshotCrmTransport(transport, account);
  const handlers: Record<string, CustomWorkflowHandler> = {};
  for (const baseDefinition of effectiveDefinitions) {
    const operationId = baseDefinition.id;
    handlers[operationId] = async ({ arguments: argumentsValue, accountId, signal, observer }) => {
      if (accountId !== snapshot.accountId) {
        throw new ExecutorValidationError(
          'entity-files write account ID does not match the bound transport',
        );
      }
      const composedOperation = composedRegistry?.operations[operationId];
      const definition = effectiveDefinition(baseDefinition, composedOperation);
      const normalized = normalizeWriteArguments(definition.request.inputSchema, argumentsValue);
      const request = compileEntityFilesWriteRequest(
        operationId,
        normalized.arguments,
        snapshot.accountId,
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
        const upstream = await snapshot.request(request, transportObserver);
        dispatched = true;
        if (!responseHasBoundCrmOrigin(upstream, snapshot.crmOrigin)) {
          return {
            result: invalidMutationResult(operationId, upstream, 'response-origin-invalid'),
            dispatched,
          };
        }
        return {
          result: parseEntityFilesWriteResponse(operationId, upstream, normalized.correlation),
          dispatched,
        };
      } catch (error) {
        if (!dispatched) throw error;
        return {
          result: errorResult(operationId, mutationTransportFailure(error)),
          dispatched: true,
        };
      }
    };
  }
  return Object.freeze(handlers);
}
export const createEntityFileWriteWorkflowHandlers = createEntityFilesWriteWorkflowHandlers;
export const createEntityFilesMutationWorkflowHandlers = createEntityFilesWriteWorkflowHandlers;

function extractEntityFilesWriteMutationFieldPaths(
  argumentsValue: unknown,
  _operation: RegistryOperation,
): readonly string[] {
  void _operation;
  const args = isRecord(argumentsValue) ? argumentsValue : {};
  const body = args['body'];
  if (!Array.isArray(body) || body.length === 0) {
    throw new ExecutorValidationError('entity-files write body is invalid');
  }
  for (const item of body) {
    if (!isRecord(item) || Object.keys(item).length !== 1 || Object.keys(item)[0] !== 'file_uuid') {
      throw new ExecutorValidationError('entity-files write contains an untrusted field');
    }
    safeUuid(item['file_uuid']);
  }
  return normalizeMutatedFieldPaths(['/body/file_uuid']);
}

export const entityFilesWriteMutationFieldExtractors: Readonly<
  Record<string, MutationFieldExtractor>
> = Object.freeze({
  [entityFilesAddId]: extractEntityFilesWriteMutationFieldPaths,
  [entityFilesDeleteId]: extractEntityFilesWriteMutationFieldPaths,
});
export const entityFileWriteMutationFieldExtractors = entityFilesWriteMutationFieldExtractors;
export const entityFilesMutationFieldExtractors = entityFilesWriteMutationFieldExtractors;
export const mutationFieldExtractors: MutationFieldExtractors =
  entityFilesWriteMutationFieldExtractors;

export type EntityFilesWriteComposition = {
  readonly registry: Registry;
  readonly customWorkflowHandlers: EntityFilesWriteWorkflowHandlers;
  readonly mutationFieldExtractors: MutationFieldExtractors;
};
export type EntityFileWriteComposition = EntityFilesWriteComposition;

export function composeEntityFilesWrite(
  registry: Registry,
  transport: SafeHttpTransport,
  account: AccountConfig,
  options?: EntityFilesWriteHandlerOptions,
  overlayInput: unknown = entityFilesWriteOverlayProjection,
): EntityFilesWriteComposition {
  const composedRegistry = composeEntityFilesWriteRegistry(registry, overlayInput);
  return Object.freeze({
    registry: composedRegistry,
    customWorkflowHandlers: createEntityFilesWriteWorkflowHandlers(
      transport,
      account,
      composedRegistry,
      options,
    ),
    mutationFieldExtractors: entityFilesWriteMutationFieldExtractors,
  });
}
export const composeEntityFileWrite = composeEntityFilesWrite;
export const composeEntityFilesMutation = composeEntityFilesWrite;
export const composeEntityFilesWriteOperations = composeEntityFilesWrite;
export const entityFilesWriteNormalizedOverlay = defaultOverlay;

export {
  ENTITY_FILES_WRITE_BATCH_MAX,
  EntityFile_add,
  EntityFile_delete,
  EntityFiles_add,
  EntityFiles_delete,
  entityFilesAddId,
  entityFilesDeleteId,
  entityFilesWriteBodySchema,
  entityFilesWriteInputSchema,
  entityFilesWriteOperationIds,
};
