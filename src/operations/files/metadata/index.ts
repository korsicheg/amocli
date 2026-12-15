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
} from '../../../contracts/index.js';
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
  escapeJsonPointerSegment,
  normalizeMutatedFieldPaths,
} from '../../../executor/mutated-fields.js';
import type {
  CustomWorkflowHandler,
  MutationFieldExtractor,
  MutationFieldExtractors,
} from '../../../executor/types.js';
import { FilesServiceClient, validateFilesOrigin } from '../../../files/client/index.js';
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
import { SafeHttpTransport } from '../../../transport/client.js';
import type { BoundedHttpResponse, TransportRequest } from '../../../transport/client.js';
import {
  FILES_MAX_PROPERTIES,
  FILES_MAX_UUID_LENGTH,
  fileFilterSchema,
  fileLimitSchema,
  filePageSchema,
  fileUpdateBodySchema,
  fileUuidSchema,
  filesGetId,
  filesGetOneId,
  filesGetOneResponseSchema,
  filesGetResponseSchema,
  filesOverlayProjection,
  filesUpdateOneId,
  filesUpdateOneResponseSchema,
  filesWithSchema,
} from './overlay.js';

export {
  FILES_COLLECTION_MAX,
  FILES_MAX_LINKS,
  FILES_MAX_PREVIEWS,
  FILES_MAX_PROPERTIES,
  FILES_MAX_STRING_LENGTH,
  FILES_MAX_UUID_LENGTH,
  FILES_ONE_PATH,
  FILES_PATH,
  fileFilterSchema,
  fileLimitSchema,
  fileMetadataSchema,
  fileNameSchema,
  filePageSchema,
  fileUpdateBodySchema,
  fileUuidSchema,
  fileVersionUuidSchema,
  filesCollectionResponseSchema,
  filesGetId,
  filesGetOneId,
  filesGetOneResponseSchema,
  filesGetResponseSchema,
  filesOperationIds,
  filesOverlayOperations,
  filesOverlayProjection,
  filesUpdateOneId,
  filesUpdateOneResponseSchema,
  filesWithSchema,
} from './overlay.js';

export type FilesMetadataService = FilesServiceClient;
export type FilesMetadataClient = FilesMetadataService;

export type FilesMetadataWorkflowHandlers = Readonly<Record<string, CustomWorkflowHandler>>;
export type FilesMetadataResponseValidator = (value: unknown) => ValidationResult;
export type FilesMetadataHandlerOptions = Record<never, never>;

const JSON_MEDIA_TYPE = 'application/json';
const FILE_UPDATE_TRUSTED_FIELDS = Object.freeze(['name', 'version_uuid'] as const);

function objectSchema(
  properties: Readonly<Record<string, JsonSchema>>,
  required: readonly string[] = [],
  additionalProperties = false,
  extra: Readonly<Record<string, unknown>> = {},
): JsonSchema {
  return {
    type: 'object',
    properties,
    required,
    additionalProperties,
    maxProperties: FILES_MAX_PROPERTIES,
    ...extra,
  };
}

function inputSchema(
  properties: Readonly<Record<string, JsonSchema>>,
  required: readonly string[] = [],
): JsonSchema {
  return objectSchema(properties, required);
}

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

const listParameters: readonly RegistryParameter[] = [
  queryParameter('filter', fileFilterSchema),
  queryParameter('limit', fileLimitSchema),
  queryParameter('page', filePageSchema),
  queryParameter('with', filesWithSchema),
];

const oneParameters: readonly RegistryParameter[] = [
  pathParameter('uuid', fileUuidSchema),
  queryParameter('with', filesWithSchema),
];

const updateParameters: readonly RegistryParameter[] = [pathParameter('uuid', fileUuidSchema)];

const definitions: readonly FilesMetadataOperationDefinition[] = [
  {
    id: filesGetId,
    request: {
      parameters: listParameters,
      body: null,
      inputSchema: inputSchema({
        filter: fileFilterSchema,
        limit: fileLimitSchema,
        page: filePageSchema,
        with: filesWithSchema,
      }),
    },
    response: response(filesGetResponseSchema),
  },
  {
    id: filesGetOneId,
    request: {
      parameters: oneParameters,
      body: null,
      inputSchema: inputSchema({ uuid: fileUuidSchema, with: filesWithSchema }, ['uuid']),
    },
    response: response(filesGetOneResponseSchema),
  },
  {
    id: filesUpdateOneId,
    request: {
      parameters: updateParameters,
      body: jsonBody(fileUpdateBodySchema),
      inputSchema: inputSchema({ uuid: fileUuidSchema, body: fileUpdateBodySchema }, [
        'uuid',
        'body',
      ]),
    },
    response: response(filesUpdateOneResponseSchema),
  },
];

export type FilesMetadataOperationDefinition = {
  readonly id: OperationId;
  readonly request: {
    readonly parameters: readonly RegistryParameter[];
    readonly body: RegistryRequestBody | null;
    readonly inputSchema: JsonSchema;
  };
  readonly response: RegistryResponseProjection;
};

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
    throw new Error(`files metadata overlay request body schema is missing: ${operationId}`);
  }
  return schema;
}

function definitionsForOverlay(
  overlay: NormalizedOverlay,
): readonly FilesMetadataOperationDefinition[] {
  const expected = [filesGetId, filesGetOneId, filesUpdateOneId].sort();
  const actual = Object.keys(overlay.operations).sort();
  if (expected.length !== actual.length || expected.some((id, index) => id !== actual[index])) {
    throw new Error('files metadata overlay must contain exactly the three operations');
  }
  for (const operationId of expected) {
    if (overlay.operations[operationId]?.rawBody !== false) {
      throw new Error(`files metadata overlay RAW_BODY projection is invalid: ${operationId}`);
    }
  }
  const updateBody = bodySchema(overlay, filesUpdateOneId);
  return [
    definitions[0]!,
    definitions[1]!,
    {
      ...definitions[2]!,
      request: {
        ...definitions[2]!.request,
        body: jsonBody(updateBody),
        inputSchema: inputSchema({ uuid: fileUuidSchema, body: updateBody }, ['uuid', 'body']),
      },
    },
  ];
}

export function normalizeFilesMetadataOverlay(
  input: unknown = filesOverlayProjection,
): NormalizedOverlay {
  return normalizeOverlay(input, 't22a-files-metadata');
}

export const normalizeFilesOverlay = normalizeFilesMetadataOverlay;

const defaultOverlay = normalizeFilesMetadataOverlay();
const effectiveDefinitions = definitionsForOverlay(defaultOverlay);

export const filesMetadataOperationDefinitions = keyed(effectiveDefinitions);
export const fileOperationDefinitions = filesMetadataOperationDefinitions;
export const filesMetadataArgumentSchemas = Object.freeze(
  Object.fromEntries(
    effectiveDefinitions.map((definition) => [definition.id, definition.request.inputSchema]),
  ),
) as Readonly<Record<string, JsonSchema>>;
export const fileArgumentSchemas = filesMetadataArgumentSchemas;
export const filesMetadataResponseValidators = Object.freeze(
  Object.fromEntries(
    effectiveDefinitions.map((definition) => [
      definition.id,
      (value: unknown) => validateJsonValue(value, definition.response.schema),
    ]),
  ),
) as Readonly<Record<string, FilesMetadataResponseValidator>>;
export const fileResponseValidators = filesMetadataResponseValidators;

export const Files_get = filesGetId;
export const Files_getOne = filesGetOneId;
export const Files_updateOne = filesUpdateOneId;
export const File_get = filesGetId;
export const File_getOne = filesGetOneId;
export const File_updateOne = filesUpdateOneId;

export function filesMetadataOperationDefinition(
  operationId: unknown,
): FilesMetadataOperationDefinition {
  const parsed = OperationIdSchema.safeParse(operationId);
  if (!parsed.success) throw new TypeError('files metadata operation ID is invalid');
  const definition = filesMetadataOperationDefinitions[parsed.data];
  if (definition === undefined) {
    throw new TypeError(`files metadata operation is not defined: ${parsed.data}`);
  }
  return definition;
}

export const fileOperationDefinition = filesMetadataOperationDefinition;
export const filesOperationDefinition = filesMetadataOperationDefinition;

function expectedRisk(operationId: OperationId): {
  readonly method: 'GET' | 'PATCH';
  readonly effect: 'read' | 'update';
  readonly confirmation: 'never' | 'conditional';
  readonly level: 'low' | 'medium';
  readonly reversible: true;
  readonly blastRadius: 'single';
  readonly externalEffect: 'none' | 'internal-crm-change';
} {
  if (operationId === filesUpdateOneId) {
    return {
      method: 'PATCH',
      effect: 'update',
      confirmation: 'conditional',
      level: 'medium',
      reversible: true,
      blastRadius: 'single',
      externalEffect: 'internal-crm-change',
    };
  }
  return {
    method: 'GET',
    effect: 'read',
    confirmation: 'never',
    level: 'low',
    reversible: true,
    blastRadius: 'single',
    externalEffect: 'none',
  };
}

export function composeFilesMetadataOperation(
  operation: RegistryOperation,
  definition: FilesMetadataOperationDefinition,
): RegistryOperation {
  if (operation.metadata.id !== definition.id) {
    throw new Error(`files metadata operation definition does not match ${definition.id}`);
  }
  const identity = operationIdentityFromId(definition.id);
  const risk = expectedRisk(definition.id);
  if (
    identity.product !== 'amocrm' ||
    identity.service !== 'files' ||
    identity.method !== risk.method ||
    operation.metadata.family !== 'files' ||
    operation.metadata.method !== risk.method ||
    operation.metadata.path !== identity.path ||
    operation.metadata.auth.serviceOrigin !== 'drive-subdomain' ||
    operation.metadata.auth.credentialAudience !== 'files-service' ||
    operation.metadata.risk.effect !== risk.effect ||
    operation.metadata.risk.confirmation !== risk.confirmation ||
    operation.metadata.risk.level !== risk.level ||
    operation.metadata.risk.reversible !== risk.reversible ||
    operation.metadata.risk.blastRadius !== risk.blastRadius ||
    operation.metadata.risk.externalEffect !== risk.externalEffect
  ) {
    throw new Error(
      `files metadata operation risk, route, or binding is not owned: ${definition.id}`,
    );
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
    routing: {
      serviceOrigin: 'drive-subdomain',
      credentialAudience: 'files-service',
    },
  };
}

export const composeFileMetadataOperation = composeFilesMetadataOperation;

export function composeFilesMetadataRegistry(
  registry: Registry,
  overlayInput: unknown = filesOverlayProjection,
): Registry {
  const overlay = normalizeFilesMetadataOverlay(overlayInput);
  const operations: Record<string, RegistryOperation> = { ...registry.operations };
  for (const definition of definitionsForOverlay(overlay)) {
    const operation = operations[definition.id];
    if (operation === undefined)
      throw new Error(`files metadata operation is missing: ${definition.id}`);
    operations[definition.id] = composeFilesMetadataOperation(operation, definition);
  }
  return { ...registry, operations };
}

export const composeFilesRegistry = composeFilesMetadataRegistry;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function assertArguments(
  definition: FilesMetadataOperationDefinition,
  value: unknown,
): Record<string, unknown> {
  if (!isRecord(value) || !validateJsonValue(value, definition.request.inputSchema).success) {
    throw new ExecutorValidationError('files metadata arguments are invalid');
  }
  return value;
}

function safeUuid(value: unknown): string {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.length > FILES_MAX_UUID_LENGTH ||
    value === '.' ||
    value === '..' ||
    value.includes('/') ||
    value.includes('\\') ||
    value.includes('?') ||
    value.includes('#') ||
    [...value].some((character) => {
      const codePoint = character.codePointAt(0);
      return codePoint !== undefined && (codePoint <= 0x1f || codePoint === 0x7f);
    })
  ) {
    throw new ExecutorValidationError('file UUID is invalid');
  }
  return value;
}

function scalarQueryValue(value: unknown, name: string): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value === 'boolean') return String(value);
  throw new ExecutorValidationError(`files metadata query parameter ${name} must be scalar`);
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

function appendWithQuery(query: URLSearchParams, value: unknown): void {
  if (Array.isArray(value)) {
    query.append('with', value.map((item) => scalarQueryValue(item, 'with')).join(','));
    return;
  }
  query.append('with', scalarQueryValue(value, 'with'));
}

function compilePath(
  definition: FilesMetadataOperationDefinition,
  args: Record<string, unknown>,
): string {
  let path = operationIdentityFromId(definition.id).path;
  for (const parameter of definition.request.parameters) {
    if (parameter.location !== 'path') continue;
    const value = args[parameter.name];
    if (value === undefined)
      throw new ExecutorValidationError(`file path parameter ${parameter.name} is missing`);
    path = path.replaceAll(`{${parameter.name}}`, encodeURIComponent(safeUuid(value)));
  }
  if (path.includes('{') || path.includes('}')) {
    throw new ExecutorValidationError('files metadata operation path is unresolved');
  }
  return path;
}

function serializeBody(value: unknown): string {
  try {
    const serialized = JSON.stringify(value);
    if (serialized === undefined) throw new Error('undefined');
    return serialized;
  } catch {
    throw new ExecutorValidationError('files metadata request body cannot be serialized');
  }
}

export const filesMetadataReadRetryPolicy: RetryPolicy = Object.freeze(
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
export const filesReadRetryPolicy = filesMetadataReadRetryPolicy;

export function compileFilesMetadataRequest(
  operationId: unknown,
  argumentsValue: unknown,
  accountId: AccountId,
  signal: AbortSignal,
  composedOperation?: RegistryOperation,
): TransportRequest {
  const definition = filesMetadataOperationDefinition(operationId);
  const inputSchema = composedOperation?.request.inputSchema ?? definition.request.inputSchema;
  const args = assertArguments(
    { ...definition, request: { ...definition.request, inputSchema } },
    argumentsValue,
  );
  const identity = operationIdentityFromId(definition.id);
  const requestBody = composedOperation?.request.body ?? definition.request.body;
  const body = requestBody === null ? undefined : serializeBody(args['body']);
  const query = new URLSearchParams();
  for (const parameter of definition.request.parameters) {
    if (parameter.location !== 'query') continue;
    const value = args[parameter.name];
    if (value === undefined) continue;
    if (parameter.name === 'filter') appendDeepQuery(query, parameter.name, value);
    else if (parameter.name === 'with') appendWithQuery(query, value);
    else query.append(parameter.name, scalarQueryValue(value, parameter.name));
  }
  const request: TransportRequest = {
    accountId,
    method: identity.method as 'GET' | 'PATCH',
    path: compilePath(definition, args),
    effect: composedOperation?.metadata.risk.effect ?? expectedRisk(definition.id).effect,
    operationId: definition.id,
    signal,
    headers: {
      accept: composedOperation?.response?.mediaType ?? definition.response.mediaType,
      ...(body === undefined ? {} : { 'content-type': requestBody?.mediaType ?? JSON_MEDIA_TYPE }),
    },
    ...(body === undefined ? {} : { body }),
    ...(query.size === 0 ? {} : { query }),
    ...(identity.method === 'GET' ? { retryPolicy: filesMetadataReadRetryPolicy } : {}),
  };
  return request;
}

export const compileFileMetadataRequest = compileFilesMetadataRequest;

function jsonMediaType(mediaType: string | null | undefined): boolean {
  if (mediaType === null || mediaType === undefined) return false;
  const value = mediaType.toLowerCase().split(';', 1)[0] ?? '';
  return value === JSON_MEDIA_TYPE;
}

function responseError(
  operationId: OperationId,
  response: BoundedHttpResponse,
  read: boolean,
): NormalizedError | undefined {
  if (response.status === 200) return undefined;
  if (operationId === filesGetId && response.status === 204) return undefined;
  if (
    response.status === 404 &&
    (operationId === filesGetOneId || operationId === filesUpdateOneId)
  ) {
    return executorError(
      ERROR_CODES.UPSTREAM_FAILURE,
      'never',
      response.status,
      'upstream-not-found',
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
    return read
      ? executorError(ERROR_CODES.TIMEOUT, 'safe', response.status, 'upstream-timeout')
      : executorError(
          ERROR_CODES.UNKNOWN_OUTCOME,
          'after-reconciliation',
          response.status,
          'mutation-upstream-timeout',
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
  if (response.status >= 500 && response.status <= 599) {
    return read
      ? executorError(ERROR_CODES.UPSTREAM_FAILURE, 'never', response.status, 'upstream-status')
      : executorError(
          ERROR_CODES.UNKNOWN_OUTCOME,
          'after-reconciliation',
          response.status,
          'mutation-upstream-status',
        );
  }
  if (!read && response.status >= 200 && response.status < 300) {
    return executorError(
      ERROR_CODES.UNKNOWN_OUTCOME,
      'after-reconciliation',
      response.status,
      'mutation-status-invalid',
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

function assertResponseCorrelation(value: unknown, expectedUuid: string | undefined): void {
  if (expectedUuid === undefined) return;
  const actual = isRecord(value) ? value['uuid'] : undefined;
  if (actual !== expectedUuid)
    throw new Error('file response UUID does not match the requested UUID');
}

function invalidResponseResult(
  operationId: OperationId,
  response: BoundedHttpResponse,
  read: boolean,
  reason: string,
): ResultEnvelope {
  return errorResult(
    operationId,
    executorError(
      read ? ERROR_CODES.UPSTREAM_FAILURE : ERROR_CODES.UNKNOWN_OUTCOME,
      read ? 'never' : 'after-reconciliation',
      response.status,
      reason,
    ),
  );
}

export type FilesMetadataResponseCorrelation = {
  readonly uuid: string;
};
export type FilesResponseCorrelation = FilesMetadataResponseCorrelation;

export function parseFilesMetadataResponse(
  operationId: unknown,
  response: BoundedHttpResponse,
  correlation?: FilesMetadataResponseCorrelation,
): ResultEnvelope {
  const definition = filesMetadataOperationDefinition(operationId);
  const identity = operationIdentityFromId(definition.id);
  const read = identity.method === 'GET';
  const error = responseError(definition.id, response, read);
  if (error !== undefined) return errorResult(definition.id, error);
  if (definition.id === filesGetId && response.status === 204) {
    if (response.body.byteLength !== 0) {
      return invalidResponseResult(definition.id, response, read, 'nonempty-empty-list-response');
    }
    return successResult(definition.id);
  }
  if (response.body.byteLength === 0) {
    return invalidResponseResult(definition.id, response, read, 'empty-response-body');
  }
  if (!jsonMediaType(response.headers.get('content-type'))) {
    return invalidResponseResult(definition.id, response, read, 'response-media-type-invalid');
  }
  let value: unknown;
  try {
    value = response.json();
  } catch {
    return invalidResponseResult(definition.id, response, read, 'response-json-invalid');
  }
  const validator = filesMetadataResponseValidators[definition.id];
  if (validator === undefined || !validator(value).success) {
    return invalidResponseResult(definition.id, response, read, 'response-schema-invalid');
  }
  try {
    assertResponseCorrelation(value, correlation?.uuid);
  } catch {
    return invalidResponseResult(definition.id, response, read, 'response-correlation-invalid');
  }
  const parsed = JsonValueSchema.safeParse(value);
  if (!parsed.success) {
    return invalidResponseResult(definition.id, response, read, 'response-value-invalid');
  }
  return successResult(definition.id, parsed.data);
}

export const parseFileMetadataResponse = parseFilesMetadataResponse;
export const parseFilesResponse = parseFilesMetadataResponse;

function effectiveDefinition(
  definition: FilesMetadataOperationDefinition,
  composedOperation: RegistryOperation | undefined,
): FilesMetadataOperationDefinition {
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

type FilesServiceSnapshot = {
  readonly accountId: AccountId;
  readonly driveOrigin: string;
  readonly transport: SafeHttpTransport;
  readonly request: SafeHttpTransport['request'];
};

function snapshotFilesService(
  filesClient: FilesMetadataService,
  accountInput: AccountConfig,
): FilesServiceSnapshot {
  if (!(filesClient instanceof FilesServiceClient)) {
    throw new TypeError('Files metadata requires a trusted FilesServiceClient instance');
  }
  const account = AccountConfigSchema.parse(accountInput);
  const accountId = AccountIdSchema.parse(filesClient.accountId);
  if (accountId !== account.identity.accountId) {
    throw new TypeError('Files metadata client account binding is invalid');
  }
  const driveOrigin = validateFilesOrigin(filesClient.driveOrigin, account);
  const transport = filesClient.transport;
  if (!(transport instanceof SafeHttpTransport)) {
    throw new TypeError('Files metadata client transport is not a trusted transport');
  }
  const hostPolicy = HostPolicySchema.safeParse(transport.hostPolicy);
  if (!hostPolicy.success) throw new TypeError('Files metadata client host policy is invalid');
  if (
    transport.accountId !== accountId ||
    hostPolicy.data.serviceOrigin !== 'drive-subdomain' ||
    hostPolicy.data.credentialAudience !== 'files-service' ||
    new URL(hostPolicy.data.allowedBaseUrl).origin !== driveOrigin
  ) {
    throw new TypeError('Files metadata client is not bound to the Files drive service');
  }
  return Object.freeze({
    accountId,
    driveOrigin,
    transport,
    request: transport.request.bind(transport),
  });
}

export function createFilesMetadataWorkflowHandlers(
  filesClient: FilesMetadataService,
  account: AccountConfig,
  composedRegistry?: Registry,
  _options?: FilesMetadataHandlerOptions,
): FilesMetadataWorkflowHandlers {
  void _options;
  const snapshot = snapshotFilesService(filesClient, account);
  const handlers: Record<string, CustomWorkflowHandler> = {};
  for (const baseDefinition of effectiveDefinitions) {
    handlers[baseDefinition.id] = async ({
      arguments: argumentsValue,
      accountId,
      signal,
      observer,
    }) => {
      const composedOperation = composedRegistry?.operations[baseDefinition.id];
      const definition = effectiveDefinition(baseDefinition, composedOperation);
      const args = assertArguments(definition, argumentsValue);
      if (accountId !== snapshot.accountId) {
        throw new ExecutorValidationError(
          'Files metadata account ID does not match the bound client',
        );
      }
      const identity = operationIdentityFromId(baseDefinition.id);
      const request = compileFilesMetadataRequest(
        baseDefinition.id,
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
        const upstream = await snapshot.request(request, transportObserver);
        dispatched = true;
        const correlation =
          identity.method === 'GET' && baseDefinition.id === filesGetOneId
            ? { uuid: safeUuid(args['uuid']) }
            : identity.method === 'PATCH'
              ? { uuid: safeUuid(args['uuid']) }
              : undefined;
        return {
          result: parseFilesMetadataResponse(baseDefinition.id, upstream, correlation),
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

export const createFileMetadataWorkflowHandlers = createFilesMetadataWorkflowHandlers;

function extractFilesUpdateFieldPaths(
  argumentsValue: unknown,
  _operation: RegistryOperation,
): readonly string[] {
  void _operation;
  const body =
    isRecord(argumentsValue) && isRecord(argumentsValue['body']) ? argumentsValue['body'] : {};
  const keys = Object.keys(body);
  if (keys.some((key) => !(FILE_UPDATE_TRUSTED_FIELDS as readonly string[]).includes(key))) {
    throw new Error('files update contains an untrusted field');
  }
  return normalizeMutatedFieldPaths(keys.map((key) => `/body/${escapeJsonPointerSegment(key)}`));
}

export const filesMetadataMutationFieldExtractors: Readonly<
  Record<string, MutationFieldExtractor>
> = Object.freeze({ [filesUpdateOneId]: extractFilesUpdateFieldPaths });
export const filesMutationFieldExtractors = filesMetadataMutationFieldExtractors;
export const mutationFieldExtractors: MutationFieldExtractors =
  filesMetadataMutationFieldExtractors;
export const filesUpdateTrustedFields = FILE_UPDATE_TRUSTED_FIELDS;
export const FILES_UPDATE_TRUSTED_FIELDS = FILE_UPDATE_TRUSTED_FIELDS;

export type FilesMetadataComposition = {
  readonly registry: Registry;
  readonly customWorkflowHandlers: FilesMetadataWorkflowHandlers;
  readonly mutationFieldExtractors: MutationFieldExtractors;
};
export type FilesComposition = FilesMetadataComposition;

export function composeFilesMetadata(
  registry: Registry,
  filesClient: FilesMetadataService,
  account: AccountConfig,
  options?: FilesMetadataHandlerOptions,
  overlayInput: unknown = filesOverlayProjection,
): FilesMetadataComposition {
  const composedRegistry = composeFilesMetadataRegistry(registry, overlayInput);
  return Object.freeze({
    registry: composedRegistry,
    customWorkflowHandlers: createFilesMetadataWorkflowHandlers(
      filesClient,
      account,
      composedRegistry,
      options,
    ),
    mutationFieldExtractors: filesMetadataMutationFieldExtractors,
  });
}

export const composeFileMetadata = composeFilesMetadata;
export const composeFiles = composeFilesMetadata;
export const composeFilesMetadataOperations = composeFilesMetadata;
export const filesMetadataNormalizedOverlay = defaultOverlay;
