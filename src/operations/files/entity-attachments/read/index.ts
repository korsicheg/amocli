import {
  AccountConfigSchema,
  AccountIdSchema,
  HostPolicySchema,
  OperationIdSchema,
  RetryPolicySchema,
  operationIdentityFromId,
  type AccountConfig,
  type AccountId,
  type OperationId,
  type RetryPolicy,
} from '../../../../contracts/index.js';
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
import type { CustomWorkflowHandler } from '../../../../executor/types.js';
import { normalizeOverlay, type NormalizedOverlay } from '../../../../registry/overlay.js';
import type {
  JsonSchema,
  Registry,
  RegistryOperation,
  RegistryParameter,
  RegistryResponseProjection,
  ValidationResult,
} from '../../../../registry/types.js';
import { validateJsonValue } from '../../../../registry/validator.js';
import { SafeHttpTransport } from '../../../../transport/client.js';
import type { BoundedHttpResponse, TransportRequest } from '../../../../transport/client.js';
import {
  ENTITY_FILES_PATH,
  entityFilesBeforeIdSchema,
  entityFilesEntityIdSchema,
  entityFilesEntityTypeSchema,
  entityFilesGetId,
  entityFilesGetResponseSchema,
  entityFilesLimitSchema,
  entityFilesReadOverlayProjection,
} from './overlay.js';

export * from './overlay.js';

const SUCCESS_STATUS = 200;
const EMPTY_STATUS = 204;
const HAL_JSON_MEDIA_TYPE = 'application/hal+json';
const PROBLEM_JSON_MEDIA_TYPE = 'application/problem+json';
const MAIN_ENTITY_TYPES = ['leads', 'contacts', 'companies', 'customers'] as const;
const TRUSTED_SAFE_HTTP_REQUEST = Object.getOwnPropertyDescriptor(
  SafeHttpTransport.prototype,
  'request',
)?.value as SafeHttpTransport['request'];

export type EntityFilesReadResponseValidator = (value: unknown) => ValidationResult;
export type EntityFilesReadWorkflowHandlers = Readonly<Record<string, CustomWorkflowHandler>>;
export type EntityFilesReadHandlerOptions = Record<never, never>;

export type EntityFilesReadOperationDefinition = {
  readonly id: OperationId;
  readonly request: {
    readonly parameters: readonly RegistryParameter[];
    readonly body: null;
    readonly inputSchema: JsonSchema;
  };
  readonly response: RegistryResponseProjection;
};
export type EntityFileReadOperationDefinition = EntityFilesReadOperationDefinition;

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

function inputSchema(
  properties: Readonly<Record<string, JsonSchema>>,
  required: readonly string[],
): JsonSchema {
  return {
    type: 'object',
    properties,
    required,
    additionalProperties: false,
    maxProperties: 4,
  };
}

const definitions: readonly EntityFilesReadOperationDefinition[] = [
  {
    id: entityFilesGetId,
    request: {
      parameters: [
        pathParameter('entity_type', entityFilesEntityTypeSchema),
        pathParameter('entity_id', entityFilesEntityIdSchema),
        queryParameter('limit', entityFilesLimitSchema),
        queryParameter('before_id', entityFilesBeforeIdSchema),
      ],
      body: null,
      inputSchema: inputSchema(
        {
          entity_type: entityFilesEntityTypeSchema,
          entity_id: entityFilesEntityIdSchema,
          limit: entityFilesLimitSchema,
          before_id: entityFilesBeforeIdSchema,
        },
        ['entity_type', 'entity_id'],
      ),
    },
    response: { mediaType: HAL_JSON_MEDIA_TYPE, schema: entityFilesGetResponseSchema },
  },
];

function keyed<T extends { readonly id: string }>(
  values: readonly T[],
): Readonly<Record<string, T>> {
  const result: Record<string, T> = {};
  for (const value of values) result[value.id] = value;
  return Object.freeze(result);
}

function definitionsForOverlay(
  overlay: NormalizedOverlay,
): readonly EntityFilesReadOperationDefinition[] {
  const expected: readonly string[] = [entityFilesGetId];
  const actual = Object.keys(overlay.operations);
  if (actual.length !== expected.length || actual.some((id) => !expected.includes(id))) {
    throw new Error('entity-files read overlay must contain exactly EntityFiles_get');
  }
  if (overlay.operations[entityFilesGetId]?.rawBody !== false) {
    throw new Error('entity-files read RAW_BODY projection is invalid');
  }
  return definitions;
}

export function normalizeEntityFilesReadOverlay(
  input: unknown = entityFilesReadOverlayProjection,
): NormalizedOverlay {
  return normalizeOverlay(input, 't22c-entity-files-read');
}
export const normalizeEntityFileReadOverlay = normalizeEntityFilesReadOverlay;

const defaultOverlay = normalizeEntityFilesReadOverlay();
const effectiveDefinitions = definitionsForOverlay(defaultOverlay);

export const entityFilesReadOperationDefinitions = keyed(effectiveDefinitions);
export const entityFileReadOperationDefinitions = entityFilesReadOperationDefinitions;
export const entityFilesOperationDefinitions = entityFilesReadOperationDefinitions;
export const entityFileOperationDefinitions = entityFilesOperationDefinitions;

export const entityFilesReadArgumentSchemas = Object.freeze(
  Object.fromEntries(
    effectiveDefinitions.map((definition) => [definition.id, definition.request.inputSchema]),
  ),
) as Readonly<Record<string, JsonSchema>>;
export const entityFileReadArgumentSchemas = entityFilesReadArgumentSchemas;
export const entityFilesArgumentSchemas = entityFilesReadArgumentSchemas;
export const entityFileArgumentSchemas = entityFilesArgumentSchemas;

export const entityFilesReadResponseValidators = Object.freeze(
  Object.fromEntries(
    effectiveDefinitions.map((definition) => [
      definition.id,
      (value: unknown) => validateJsonValue(value, definition.response.schema),
    ]),
  ),
) as Readonly<Record<string, EntityFilesReadResponseValidator>>;
export const entityFileReadResponseValidators = entityFilesReadResponseValidators;
export const entityFilesResponseValidators = entityFilesReadResponseValidators;
export const entityFileResponseValidators = entityFilesResponseValidators;

export function entityFilesReadOperationDefinition(
  operationId: unknown,
): EntityFilesReadOperationDefinition {
  const parsed = OperationIdSchema.safeParse(operationId);
  if (!parsed.success) throw new TypeError('entity-files read operation ID is invalid');
  const definition = entityFilesReadOperationDefinitions[parsed.data];
  if (definition === undefined) {
    throw new TypeError(`entity-files read operation is not defined: ${parsed.data}`);
  }
  return { ...definition, id: parsed.data };
}
export const entityFileReadOperationDefinition = entityFilesReadOperationDefinition;
export const entityFilesOperationDefinition = entityFilesReadOperationDefinition;
export const entityFileOperationDefinition = entityFilesReadOperationDefinition;

const readRisk = {
  effect: 'read' as const,
  level: 'medium' as const,
  reversible: true as const,
  blastRadius: 'single' as const,
  externalEffect: 'none' as const,
  confirmation: 'never' as const,
};

export function composeEntityFilesReadOperation(
  operation: RegistryOperation,
  definition: EntityFilesReadOperationDefinition,
): RegistryOperation {
  if (operation.metadata.id !== definition.id) {
    throw new Error(`entity-files read definition does not match ${definition.id}`);
  }
  const identity = operationIdentityFromId(definition.id);
  if (
    !operation.dispatchable ||
    identity.product !== 'amocrm' ||
    identity.service !== 'crm' ||
    identity.method !== 'GET' ||
    operation.metadata.product !== 'amocrm' ||
    operation.metadata.service !== 'crm' ||
    operation.metadata.family !== 'entity-files' ||
    operation.metadata.method !== 'GET' ||
    operation.metadata.path !== ENTITY_FILES_PATH ||
    operation.metadata.scope !== 'included' ||
    operation.metadata.availability !== 'documented'
  ) {
    throw new Error(`entity-files read route or coverage is not owned: ${definition.id}`);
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
      risk: readRisk,
    },
    request: {
      ...operation.request,
      parameters: definition.request.parameters,
      body: null,
      inputSchema: definition.request.inputSchema,
    },
    response: definition.response,
    routing: {
      serviceOrigin: 'account-subdomain',
      credentialAudience: 'crm-service',
    },
  };
}
export const composeEntityFileReadOperation = composeEntityFilesReadOperation;

export function composeEntityFilesReadRegistry(
  registry: Registry,
  overlayInput: unknown = entityFilesReadOverlayProjection,
): Registry {
  const overlay = normalizeEntityFilesReadOverlay(overlayInput);
  const operations: Record<string, RegistryOperation> = { ...registry.operations };
  for (const definition of definitionsForOverlay(overlay)) {
    const operation = operations[definition.id];
    if (operation === undefined) {
      throw new Error(`entity-files read operation is missing: ${definition.id}`);
    }
    operations[definition.id] = composeEntityFilesReadOperation(operation, definition);
  }
  return { ...registry, operations };
}
export const composeEntityFileReadRegistry = composeEntityFilesReadRegistry;
export const composeEntityFilesRegistry = composeEntityFilesReadRegistry;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function assertArguments(inputSchema: JsonSchema, value: unknown): Record<string, unknown> {
  if (!isRecord(value) || !validateJsonValue(value, inputSchema).success) {
    throw new ExecutorValidationError('entity-files read arguments are invalid');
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
  return ENTITY_FILES_PATH.replace('{entity_type}', type).replace(
    '{entity_id}',
    encodeURIComponent(String(entityId)),
  );
}

function scalarQueryValue(value: unknown, name: string): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value === 'boolean') return String(value);
  throw new ExecutorValidationError(`entity-files query parameter ${name} must be scalar`);
}

function appendDeepQuery(query: URLSearchParams, name: string, value: unknown): void {
  if (name === 'filter[deleted]') {
    if (value === true) query.append(name, '1');
    return;
  }
  if (Array.isArray(value) && name === 'filter[uuid]') {
    query.append(name, value.map((item) => scalarQueryValue(item, name)).join(','));
    return;
  }
  if (Array.isArray(value)) {
    const indexed = value.some(isRecord);
    value.forEach((item, index) => {
      appendDeepQuery(query, indexed ? `${name}[${index}]` : `${name}[]`, item);
    });
    return;
  }
  if (isRecord(value)) {
    for (const key of Object.keys(value).sort()) {
      appendDeepQuery(query, `${name}[${key}]`, value[key]);
    }
    return;
  }
  if (value === null) {
    query.append(name, '');
    return;
  }
  query.append(name, scalarQueryValue(value, name));
}

export const entityFilesReadRetryPolicy: RetryPolicy = Object.freeze(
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
export const entityFileReadRetryPolicy = entityFilesReadRetryPolicy;
export const entityFilesRetryPolicy = entityFilesReadRetryPolicy;

function effectiveDefinition(
  definition: EntityFilesReadOperationDefinition,
  composedOperation: RegistryOperation | undefined,
): EntityFilesReadOperationDefinition {
  if (composedOperation === undefined) return definition;
  return {
    ...definition,
    request: {
      ...definition.request,
      inputSchema: composedOperation.request.inputSchema,
    },
    response: composedOperation.response ?? definition.response,
  };
}

export function compileEntityFilesReadRequest(
  operationId: unknown,
  argumentsValue: unknown,
  accountId: AccountId,
  signal: AbortSignal,
  composedOperation?: RegistryOperation,
): TransportRequest {
  const baseDefinition = entityFilesReadOperationDefinition(operationId);
  const definition = effectiveDefinition(baseDefinition, composedOperation);
  const args = assertArguments(definition.request.inputSchema, argumentsValue);
  const checkedAccountId = AccountIdSchema.safeParse(accountId);
  if (!checkedAccountId.success) {
    throw new ExecutorValidationError('entity-files read account ID is invalid');
  }
  const query = new URLSearchParams();
  for (const parameter of definition.request.parameters) {
    if (parameter.location !== 'query') continue;
    const value = args[parameter.name];
    if (value === undefined) continue;
    if (parameter.name === 'filter') appendDeepQuery(query, parameter.name, value);
    else query.append(parameter.name, scalarQueryValue(value, parameter.name));
  }
  return {
    accountId: checkedAccountId.data,
    method: 'GET',
    path: compilePath(args),
    effect: composedOperation?.metadata.risk.effect ?? 'read',
    operationId: baseDefinition.id,
    signal,
    headers: { accept: composedOperation?.response?.mediaType ?? definition.response.mediaType },
    ...(query.size === 0 ? {} : { query }),
    retryPolicy: entityFilesReadRetryPolicy,
  };
}
export const compileEntityFileReadRequest = compileEntityFilesReadRequest;
export const compileEntityFilesRequest = compileEntityFilesReadRequest;

function mediaType(response: BoundedHttpResponse): string {
  return response.headers.get('content-type')?.toLowerCase().split(';', 1)[0]?.trim() ?? '';
}

function responseError(response: BoundedHttpResponse): NormalizedError | undefined {
  if (response.status === SUCCESS_STATUS || response.status === EMPTY_STATUS) return undefined;
  if (response.status >= 200 && response.status < 300) {
    return executorError(
      ERROR_CODES.UPSTREAM_FAILURE,
      'never',
      response.status,
      'response-status-invalid',
    );
  }
  if (mediaType(response) !== PROBLEM_JSON_MEDIA_TYPE) {
    return executorError(
      ERROR_CODES.UPSTREAM_FAILURE,
      'never',
      response.status,
      'response-media-type-invalid',
    );
  }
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
    return executorError(ERROR_CODES.TIMEOUT, 'safe', response.status, 'upstream-timeout');
  }
  if (response.status === 429) {
    return executorError(ERROR_CODES.THROTTLED, 'safe', response.status, 'upstream-throttled');
  }
  if (response.status === 404) {
    return executorError(
      ERROR_CODES.UPSTREAM_FAILURE,
      'never',
      response.status,
      'upstream-not-found',
    );
  }
  return executorError(ERROR_CODES.UPSTREAM_FAILURE, 'never', response.status, 'upstream-status');
}

function invalidResponseResult(
  operationId: OperationId,
  response: BoundedHttpResponse,
  reason: string,
): ResultEnvelope {
  return errorResult(
    operationId,
    executorError(ERROR_CODES.UPSTREAM_FAILURE, 'never', response.status, reason),
  );
}

export function parseEntityFilesReadResponse(
  operationId: unknown,
  response: BoundedHttpResponse,
): ResultEnvelope {
  const definition = entityFilesReadOperationDefinition(operationId);
  const error = responseError(response);
  if (error !== undefined) return errorResult(definition.id, error);
  if (response.status === EMPTY_STATUS) {
    if (response.body.byteLength !== 0) {
      return invalidResponseResult(definition.id, response, 'response-body-nonempty');
    }
    return successResult(definition.id, []);
  }
  if (response.body.byteLength === 0) {
    return invalidResponseResult(definition.id, response, 'response-body-empty');
  }
  if (mediaType(response) !== HAL_JSON_MEDIA_TYPE) {
    return invalidResponseResult(definition.id, response, 'response-media-type-invalid');
  }
  let value: unknown;
  try {
    value = response.json();
  } catch {
    return invalidResponseResult(definition.id, response, 'response-json-invalid');
  }
  const validator = entityFilesReadResponseValidators[definition.id];
  if (validator === undefined || !validator(value).success) {
    return invalidResponseResult(definition.id, response, 'response-schema-invalid');
  }
  const parsed = JsonValueSchema.safeParse(value);
  if (!parsed.success) {
    return invalidResponseResult(definition.id, response, 'response-value-invalid');
  }
  return successResult(definition.id, parsed.data);
}
export const parseEntityFileReadResponse = parseEntityFilesReadResponse;
export const parseEntityFilesResponse = parseEntityFilesReadResponse;

function readTransportFailure(error: unknown): NormalizedError {
  const rawStatus =
    error instanceof Error ? (error as Error & { readonly status?: unknown }).status : undefined;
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
  if (code !== undefined) {
    return transportResultError(code, false, status, 'read-transport-failure');
  }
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

type EntityFilesReadTransportSnapshot = {
  readonly accountId: AccountId;
  readonly crmOrigin: string;
  readonly request: SafeHttpTransport['request'];
};

function snapshotCrmTransport(
  transport: SafeHttpTransport,
  accountInput: AccountConfig,
): EntityFilesReadTransportSnapshot {
  if (
    !(transport instanceof SafeHttpTransport) ||
    Object.getPrototypeOf(transport) !== SafeHttpTransport.prototype
  ) {
    throw new TypeError('entity-files read requires a trusted CRM SafeHttpTransport instance');
  }
  if (Object.hasOwn(transport, 'request')) {
    throw new TypeError('entity-files read rejects an overridden SafeHttpTransport request method');
  }
  const account = AccountConfigSchema.parse(accountInput);
  const accountId = AccountIdSchema.safeParse(transport.accountId);
  if (!accountId.success || accountId.data !== account.identity.accountId) {
    throw new TypeError('entity-files read transport account binding is invalid');
  }
  const policy = HostPolicySchema.safeParse(transport.hostPolicy);
  const crmOriginBinding = account.origins.find(
    (origin) => origin.serviceOrigin === 'account-subdomain',
  );
  if (!policy.success || crmOriginBinding === undefined) {
    throw new TypeError('entity-files read CRM transport binding is invalid');
  }
  const crmOrigin = new URL(crmOriginBinding.baseUrl).origin;
  if (
    policy.data.serviceOrigin !== 'account-subdomain' ||
    policy.data.credentialAudience !== 'crm-service' ||
    new URL(policy.data.allowedBaseUrl).origin !== crmOrigin
  ) {
    throw new TypeError('entity-files read must use the immutable CRM transport, not Files drive');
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

export function createEntityFilesReadWorkflowHandlers(
  transport: SafeHttpTransport,
  account: AccountConfig,
  composedRegistry?: Registry,
  _options?: EntityFilesReadHandlerOptions,
): EntityFilesReadWorkflowHandlers {
  void _options;
  const snapshot = snapshotCrmTransport(transport, account);
  const handlers: Record<string, CustomWorkflowHandler> = {};
  for (const baseDefinition of effectiveDefinitions) {
    const operationId = baseDefinition.id;
    handlers[operationId] = async ({ arguments: argumentsValue, accountId, signal, observer }) => {
      if (accountId !== snapshot.accountId) {
        throw new ExecutorValidationError(
          'entity-files read account ID does not match the bound transport',
        );
      }
      const composedOperation = composedRegistry?.operations[operationId];
      const definition = effectiveDefinition(baseDefinition, composedOperation);
      const args = assertArguments(definition.request.inputSchema, argumentsValue);
      const request = compileEntityFilesReadRequest(
        operationId,
        args,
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
        const response = await snapshot.request(request, transportObserver);
        dispatched = true;
        if (!responseHasBoundCrmOrigin(response, snapshot.crmOrigin)) {
          return {
            result: invalidResponseResult(operationId, response, 'response-origin-invalid'),
            dispatched,
          };
        }
        return {
          result: parseEntityFilesReadResponse(operationId, response),
          dispatched,
        };
      } catch (error) {
        return {
          result: errorResult(operationId, readTransportFailure(error)),
          dispatched,
        };
      }
    };
  }
  return Object.freeze(handlers);
}
export const createEntityFileReadWorkflowHandlers = createEntityFilesReadWorkflowHandlers;

export type EntityFilesReadComposition = {
  readonly registry: Registry;
  readonly customWorkflowHandlers: EntityFilesReadWorkflowHandlers;
};
export type EntityFileReadComposition = EntityFilesReadComposition;

export function composeEntityFilesRead(
  registry: Registry,
  transport: SafeHttpTransport,
  account: AccountConfig,
  options?: EntityFilesReadHandlerOptions,
  overlayInput: unknown = entityFilesReadOverlayProjection,
): EntityFilesReadComposition {
  const composedRegistry = composeEntityFilesReadRegistry(registry, overlayInput);
  return Object.freeze({
    registry: composedRegistry,
    customWorkflowHandlers: createEntityFilesReadWorkflowHandlers(
      transport,
      account,
      composedRegistry,
      options,
    ),
  });
}
export const composeEntityFileRead = composeEntityFilesRead;
export const composeEntityFiles = composeEntityFilesRead;
export const composeEntityFilesReadOperations = composeEntityFilesRead;
export const entityFilesReadNormalizedOverlay = defaultOverlay;
