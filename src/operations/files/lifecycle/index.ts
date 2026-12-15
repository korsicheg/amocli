import type { Stats } from 'node:fs';
import {
  AccountConfigSchema,
  AccountIdSchema,
  HostPolicySchema,
  OperationIdSchema,
  operationIdentityFromId,
  type AccountConfig,
  type AccountId,
  type OperationId,
} from '../../../contracts/index.js';
import { JsonValueSchema } from '../../../contracts/request.js';
import {
  ERROR_CODES,
  errorResult,
  successResult,
  type NormalizedError,
  type ResultEnvelope,
} from '../../../contracts/result.js';
import { executorError, ExecutorValidationError } from '../../../executor/errors.js';
import {
  escapeJsonPointerSegment,
  normalizeMutatedFieldPaths,
} from '../../../executor/mutated-fields.js';
import type {
  CustomWorkflowHandler,
  MutationFieldExtractor,
  MutationFieldExtractors,
} from '../../../executor/types.js';
import {
  FilesServiceClient,
  MAX_FILE_PART_BYTES,
  MAX_FILE_TRANSFER_BYTES,
  allowedLocalRoot,
  openSafeSourceFile,
  readFileParts,
  sourceFileName,
  validateContentType,
  validateFileName,
  validatePartSize,
  validateFilesContinuationUrl,
  validateFilesOrigin,
  validateFilesUrl,
  urlAsTransportPath,
} from '../../../files/client/index.js';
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
import { TransportError } from '../../../transport/errors.js';
import {
  FILES_DELETE_BATCH_MAX,
  FILES_MAX_UUID_LENGTH,
  FILES_PATH,
  FILES_SESSIONS_PATH,
  FILES_UPLOAD_MAX_BYTES,
  FILES_UPLOAD_MAX_PART_BYTES,
  FILES_UPLOAD_MAX_PARTS,
  fileLifecycleDeleteBodySchema,
  fileLifecycleDeleteInputSchema,
  fileLifecycleUploadInputSchema,
  fileLifecycleUploadSessionBodySchema,
  filesDeleteId,
  filesLifecycleOverlayProjection,
  filesUploadResponseSchema,
  filesUploadSessionId,
} from './overlay.js';

export {
  FILES_DELETE_BATCH_MAX,
  FILES_MAX_PROPERTIES,
  FILES_MAX_UUID_LENGTH,
  FILES_UPLOAD_MAX_BYTES,
  FILES_UPLOAD_MAX_PART_BYTES,
  FILES_UPLOAD_MAX_PARTS,
  Files_delete,
  Files_uploadSession,
  fileLifecycleAbsolutePathSchema,
  fileLifecycleContentTypeSchema,
  fileLifecycleDeleteBodySchema,
  fileLifecycleDeleteId,
  fileLifecycleDeleteInputSchema,
  fileLifecycleDeleteItemSchema,
  fileLifecycleNameSchema,
  fileLifecycleOperationIds,
  fileLifecycleOverlay,
  fileLifecycleOverlayProjection,
  fileLifecycleOverlayOperations,
  fileLifecycleUploadInputSchema,
  fileLifecycleUploadSessionBodySchema,
  fileLifecycleUuidSchema,
  filesDeleteId,
  filesDeleteResponseSchema,
  filesLifecycleOperationIds,
  filesLifecycleOverlay,
  filesLifecycleOverlayOperations,
  filesLifecycleOverlayProjection,
  filesUploadResponseSchema,
  filesUploadSessionId,
} from './overlay.js';

export type FilesLifecycleResponseValidator = (value: unknown) => ValidationResult;
export type FilesLifecycleWorkflowHandlers = Readonly<Record<string, CustomWorkflowHandler>>;

export type FilesLifecycleHandlerOptions = {
  /** Fixed trusted root supplied by the downstream coordinator; never caller input. */
  readonly allowedLocalRoot: string;
  readonly maxUploadBytes?: number;
  readonly maxPartSize?: number;
  readonly maxParts?: number;
};

const JSON_MEDIA_TYPE = 'application/json';
const MAX_UUID_LENGTH = FILES_MAX_UUID_LENGTH;
const DEFAULT_MAX_UPLOAD_BYTES = Math.min(FILES_UPLOAD_MAX_BYTES, MAX_FILE_TRANSFER_BYTES);
const DEFAULT_MAX_PART_SIZE = Math.min(FILES_UPLOAD_MAX_PART_BYTES, MAX_FILE_PART_BYTES);
const DEFAULT_MAX_PARTS = FILES_UPLOAD_MAX_PARTS;

function jsonBody(schema: JsonSchema): RegistryRequestBody {
  return {
    required: true,
    mediaType: JSON_MEDIA_TYPE,
    schema,
    rawBodyUnwrapped: false,
  };
}

function response(schema: JsonSchema): RegistryResponseProjection {
  return { mediaType: JSON_MEDIA_TYPE, schema };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function keyed<T extends { readonly id: string }>(
  values: readonly T[],
): Readonly<Record<string, T>> {
  const result: Record<string, T> = {};
  for (const value of values) result[value.id] = value;
  return Object.freeze(result);
}

function inputSchemaForUpload(): JsonSchema {
  return fileLifecycleUploadInputSchema;
}

function inputSchemaForDelete(): JsonSchema {
  return fileLifecycleDeleteInputSchema;
}

export type FilesLifecycleOperationDefinition = {
  readonly id: OperationId;
  readonly request: {
    readonly parameters: readonly RegistryParameter[];
    readonly body: RegistryRequestBody;
    readonly inputSchema: JsonSchema;
  };
  readonly response: RegistryResponseProjection | null;
};

function definitionsForOverlay(
  overlay: NormalizedOverlay,
): readonly FilesLifecycleOperationDefinition[] {
  const expected = [filesDeleteId, filesUploadSessionId].sort();
  const actual = Object.keys(overlay.operations).sort();
  if (expected.length !== actual.length || expected.some((id, index) => id !== actual[index])) {
    throw new Error('files lifecycle overlay must contain exactly the two operations');
  }
  if (overlay.operations[filesDeleteId]?.rawBody !== false) {
    throw new Error('files lifecycle delete RAW_BODY projection is invalid');
  }
  if (overlay.operations[filesUploadSessionId]?.rawBody !== false) {
    throw new Error('files lifecycle upload RAW_BODY projection is invalid');
  }
  if (overlay.operations[filesDeleteId]?.requestBodySchema === undefined) {
    throw new Error('files lifecycle delete body projection is missing');
  }
  if (overlay.operations[filesUploadSessionId]?.requestBodySchema === undefined) {
    throw new Error('files lifecycle upload body projection is missing');
  }
  return [
    {
      id: filesUploadSessionId,
      request: {
        parameters: [],
        body: jsonBody(
          overlay.operations[filesUploadSessionId]!.requestBodySchema ??
            fileLifecycleUploadSessionBodySchema,
        ),
        inputSchema: inputSchemaForUpload(),
      },
      response: response(filesUploadResponseSchema),
    },
    {
      id: filesDeleteId,
      request: {
        parameters: [],
        body: jsonBody(
          overlay.operations[filesDeleteId]!.requestBodySchema ?? fileLifecycleDeleteBodySchema,
        ),
        inputSchema: inputSchemaForDelete(),
      },
      response: null,
    },
  ];
}

export function normalizeFilesLifecycleOverlay(
  input: unknown = filesLifecycleOverlayProjection,
): NormalizedOverlay {
  return normalizeOverlay(input, 't22b-files-lifecycle');
}

export const normalizeFileLifecycleOverlay = normalizeFilesLifecycleOverlay;

const defaultOverlay = normalizeFilesLifecycleOverlay();
const definitions = definitionsForOverlay(defaultOverlay);

export const filesLifecycleOperationDefinitions = keyed(definitions);
export const fileLifecycleOperationDefinitions = filesLifecycleOperationDefinitions;
export const filesLifecycleArgumentSchemas = Object.freeze(
  Object.fromEntries(
    definitions.map((definition) => [definition.id, definition.request.inputSchema]),
  ),
) as Readonly<Record<string, JsonSchema>>;
export const fileLifecycleArgumentSchemas = filesLifecycleArgumentSchemas;
export const filesLifecycleResponseValidators = Object.freeze(
  Object.fromEntries(
    definitions.map((definition) => [
      definition.id,
      definition.response === null
        ? (): ValidationResult => ({ success: true, data: undefined })
        : (value: unknown) => validateJsonValue(value, definition.response!.schema),
    ]),
  ),
) as Readonly<Record<string, FilesLifecycleResponseValidator>>;
export const fileLifecycleResponseValidators = filesLifecycleResponseValidators;

export function filesLifecycleOperationDefinition(
  operationId: unknown,
): FilesLifecycleOperationDefinition {
  const parsed = OperationIdSchema.safeParse(operationId);
  if (!parsed.success) throw new TypeError('files lifecycle operation ID is invalid');
  const definition = filesLifecycleOperationDefinitions[parsed.data];
  if (definition === undefined) {
    throw new TypeError(`files lifecycle operation is not defined: ${parsed.data}`);
  }
  return definition;
}

export const fileLifecycleOperationDefinition = filesLifecycleOperationDefinition;

function expectedRisk(operationId: string): {
  readonly method: 'POST' | 'DELETE';
  readonly effect: 'create-or-action' | 'delete-or-unlink';
  readonly confirmation: 'conditional' | 'required';
  readonly level: 'medium' | 'high';
  readonly reversible: boolean;
  readonly blastRadius: 'batch-or-account';
  readonly externalEffect: 'internal-crm-change' | 'file-data-change';
} {
  if (operationId === filesDeleteId) {
    return {
      method: 'DELETE',
      effect: 'delete-or-unlink',
      confirmation: 'required',
      level: 'high',
      reversible: false,
      blastRadius: 'batch-or-account',
      externalEffect: 'file-data-change',
    };
  }
  return {
    method: 'POST',
    effect: 'create-or-action',
    confirmation: 'conditional',
    level: 'medium',
    reversible: true,
    blastRadius: 'batch-or-account',
    externalEffect: 'internal-crm-change',
  };
}

export function composeFilesLifecycleOperation(
  operation: RegistryOperation,
  definition: FilesLifecycleOperationDefinition,
): RegistryOperation {
  if (operation.metadata.id !== definition.id) {
    throw new Error(`files lifecycle operation definition does not match ${definition.id}`);
  }
  const identity = operationIdentityFromId(definition.id);
  const risk = expectedRisk(definition.id);
  if (
    !operation.dispatchable ||
    identity.product !== 'amocrm' ||
    identity.service !== 'files' ||
    identity.method !== risk.method ||
    operation.metadata.product !== 'amocrm' ||
    operation.metadata.service !== 'files' ||
    operation.metadata.family !== 'files' ||
    operation.metadata.method !== risk.method ||
    operation.metadata.path !== identity.path ||
    operation.metadata.scope !== 'included' ||
    operation.metadata.availability !== 'documented' ||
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
      `files lifecycle operation risk, route, or binding is not owned: ${definition.id}`,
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

export const composeFileLifecycleOperation = composeFilesLifecycleOperation;

export function composeFilesLifecycleRegistry(
  registry: Registry,
  overlayInput: unknown = filesLifecycleOverlayProjection,
): Registry {
  const overlay = normalizeFilesLifecycleOverlay(overlayInput);
  const operations: Record<string, RegistryOperation> = { ...registry.operations };
  for (const definition of definitionsForOverlay(overlay)) {
    const operation = operations[definition.id];
    if (operation === undefined) {
      throw new Error(`files lifecycle operation is missing: ${definition.id}`);
    }
    operations[definition.id] = composeFilesLifecycleOperation(operation, definition);
  }
  return { ...registry, operations };
}

export const composeFileLifecycleRegistry = composeFilesLifecycleRegistry;

function assertArguments(
  definition: FilesLifecycleOperationDefinition,
  value: unknown,
): Record<string, unknown> {
  if (!isRecord(value) || !validateJsonValue(value, definition.request.inputSchema).success) {
    throw new ExecutorValidationError('files lifecycle arguments are invalid');
  }
  return value;
}

function safeUuid(value: unknown): string {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.length > MAX_UUID_LENGTH ||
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

function boundedLimit(value: unknown, configured: number, label: string): number {
  if (value === undefined) return configured;
  if (
    typeof value !== 'number' ||
    !Number.isSafeInteger(value) ||
    value <= 0 ||
    value > configured
  ) {
    throw new ExecutorValidationError(`${label} exceeds its configured bound`);
  }
  return value;
}

function serializeBody(value: unknown): string {
  try {
    const serialized = JSON.stringify(value);
    if (serialized === undefined) throw new Error('undefined');
    return serialized;
  } catch {
    throw new ExecutorValidationError('files lifecycle request body cannot be serialized');
  }
}

export type FilesDeleteResponseCorrelation = {
  readonly uuids: readonly string[];
};
export type FilesUploadResponseCorrelation = {
  readonly bytesUploaded: number;
  readonly parts: number;
};
export type FilesLifecycleResponseCorrelation =
  FilesDeleteResponseCorrelation | FilesUploadResponseCorrelation;

function normalizeDeleteArguments(
  argumentsValue: unknown,
  inputSchema: JsonSchema,
): {
  readonly arguments: Record<string, unknown>;
  readonly correlation: FilesDeleteResponseCorrelation;
} {
  const args = assertArguments(filesLifecycleOperationDefinitions[filesDeleteId]!, argumentsValue);
  if (!validateJsonValue(args, inputSchema).success) {
    throw new ExecutorValidationError('files delete arguments are invalid');
  }
  const body = args['body'];
  if (!Array.isArray(body) || body.length === 0 || body.length > FILES_DELETE_BATCH_MAX) {
    throw new ExecutorValidationError('files delete body must be a bounded non-empty array');
  }
  const uuids = body.map((item) => {
    if (!isRecord(item)) throw new ExecutorValidationError('files delete item is invalid');
    const keys = Object.keys(item);
    if (keys.length !== 1 || keys[0] !== 'uuid') {
      throw new ExecutorValidationError('files delete accepts only uuid fields');
    }
    return safeUuid(item['uuid']);
  });
  if (new Set(uuids).size !== uuids.length) {
    throw new ExecutorValidationError('files delete UUIDs must be unique');
  }
  return {
    arguments: { ...args, body: body.map((item, index) => ({ uuid: uuids[index] })) },
    correlation: { uuids },
  };
}

function effectiveDefinition(
  definition: FilesLifecycleOperationDefinition,
  composedOperation: RegistryOperation | undefined,
): FilesLifecycleOperationDefinition {
  if (composedOperation === undefined) return definition;
  return {
    ...definition,
    request: {
      ...definition.request,
      body: composedOperation.request.body ?? definition.request.body,
      inputSchema: composedOperation.request.inputSchema,
    },
    response: composedOperation.response,
  };
}

export function compileFilesDeleteRequest(
  argumentsValue: unknown,
  accountId: AccountId,
  signal: AbortSignal,
  composedOperation?: RegistryOperation,
): TransportRequest {
  const baseDefinition = filesLifecycleOperationDefinitions[filesDeleteId]!;
  const definition = effectiveDefinition(baseDefinition, composedOperation);
  const normalized = normalizeDeleteArguments(argumentsValue, definition.request.inputSchema);
  const requestBody = definition.request.body;
  return {
    accountId,
    method: 'DELETE',
    path: FILES_PATH,
    effect: composedOperation?.metadata.risk.effect ?? 'delete-or-unlink',
    operationId: filesDeleteId,
    headers: {
      accept:
        composedOperation?.response?.mediaType ?? definition.response?.mediaType ?? JSON_MEDIA_TYPE,
      'content-type': requestBody.mediaType,
    },
    body: serializeBody(normalized.arguments['body']),
    signal,
  };
}

export const compileFileDeleteRequest = compileFilesDeleteRequest;

function jsonMediaType(mediaType: string | null | undefined): boolean {
  if (mediaType === null || mediaType === undefined) return false;
  const value = mediaType.toLowerCase().split(';', 1)[0]?.trim() ?? '';
  return value === JSON_MEDIA_TYPE || value.endsWith('+json');
}

function responseError(
  response: BoundedHttpResponse,
  operationId: OperationId = filesUploadSessionId,
): NormalizedError | undefined {
  const isDelete = operationId === filesDeleteId;
  if ((isDelete && response.status === 204) || (!isDelete && response.status === 200)) {
    return undefined;
  }
  if (response.status >= 200 && response.status < 300) {
    return executorError(
      ERROR_CODES.UNKNOWN_OUTCOME,
      'after-reconciliation',
      response.status,
      isDelete ? 'delete-status-invalid' : 'upload-status-invalid',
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
      isDelete ? 'upstream-deletion-scope' : 'upstream-files-scope',
      isDelete ? { required_scope: 'Удаление файлов' } : { required_scope: 'Доступ к файлам' },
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
  if (response.status === 404) {
    return executorError(
      ERROR_CODES.UPSTREAM_FAILURE,
      'never',
      response.status,
      'upstream-not-found',
    );
  }
  if (response.status === 408 || (response.status >= 500 && response.status <= 599)) {
    return executorError(
      ERROR_CODES.UNKNOWN_OUTCOME,
      'after-reconciliation',
      response.status,
      'mutation-upstream-status',
    );
  }
  if (response.status === 429) {
    return executorError(ERROR_CODES.THROTTLED, 'never', response.status, 'upstream-throttled');
  }
  return executorError(ERROR_CODES.UPSTREAM_FAILURE, 'never', response.status, 'upstream-status');
}

function invalidMutationResult(
  operationId: string,
  response: BoundedHttpResponse,
  reason: string,
): ResultEnvelope {
  return errorResult(
    operationId,
    executorError(ERROR_CODES.UNKNOWN_OUTCOME, 'after-reconciliation', response.status, reason),
  );
}

function responseJson(response: BoundedHttpResponse, operationId: string): unknown {
  if (response.body.byteLength === 0) {
    throw new TransportError(
      ERROR_CODES.UNKNOWN_OUTCOME,
      `${operationId} returned an empty response`,
      'after-reconciliation',
      response.status,
    );
  }
  if (!jsonMediaType(response.headers.get('content-type'))) {
    throw new TransportError(
      ERROR_CODES.UNKNOWN_OUTCOME,
      `${operationId} returned an invalid response media type`,
      'after-reconciliation',
      response.status,
    );
  }
  try {
    return response.json();
  } catch {
    throw new TransportError(
      ERROR_CODES.UNKNOWN_OUTCOME,
      `${operationId} returned invalid JSON`,
      'after-reconciliation',
      response.status,
    );
  }
}

function assertCompletedUpload(value: unknown): Record<string, unknown> {
  if (!isRecord(value)) throw new Error('files upload completion was not an object');
  safeUuid(value['uuid']);
  safeUuid(value['version_uuid']);
  return value;
}

function parseUploadPartResponse(response: BoundedHttpResponse): Record<string, unknown> {
  const error = responseError(response, filesUploadSessionId);
  if (error !== undefined)
    throw new TransportError(error.code, error.message, error.retryability, error.status);
  const value = responseJson(response, filesUploadSessionId);
  if (!isRecord(value)) throw new Error('files upload part response was not an object');
  return value;
}

function parseUploadCompletionResponse(
  response: BoundedHttpResponse,
  correlation: FilesUploadResponseCorrelation,
): ResultEnvelope {
  const error = responseError(response, filesUploadSessionId);
  if (error !== undefined) return errorResult(filesUploadSessionId, error);
  let value: unknown;
  try {
    value = responseJson(response, filesUploadSessionId);
    value = assertCompletedUpload(value);
  } catch {
    return invalidMutationResult(filesUploadSessionId, response, 'response-body-invalid');
  }
  const output = {
    file: value,
    bytes_uploaded: correlation.bytesUploaded,
    parts: correlation.parts,
  };
  if (!validateJsonValue(output, filesUploadResponseSchema).success) {
    return invalidMutationResult(filesUploadSessionId, response, 'response-schema-invalid');
  }
  const parsed = JsonValueSchema.safeParse(output);
  if (!parsed.success)
    return invalidMutationResult(filesUploadSessionId, response, 'response-value-invalid');
  return successResult(filesUploadSessionId, parsed.data);
}

export function parseFilesUploadResponse(
  response: BoundedHttpResponse,
  correlation: FilesUploadResponseCorrelation,
): ResultEnvelope {
  return parseUploadCompletionResponse(response, correlation);
}

export const parseFileUploadResponse = parseFilesUploadResponse;

export function parseFilesDeleteResponse(
  response: BoundedHttpResponse,
  correlation: FilesDeleteResponseCorrelation,
): ResultEnvelope {
  const error = responseError(response, filesDeleteId);
  if (error !== undefined) return errorResult(filesDeleteId, error);
  if (response.body.byteLength !== 0) {
    return invalidMutationResult(filesDeleteId, response, 'response-body-nonempty');
  }
  if (correlation.uuids.length === 0) {
    return invalidMutationResult(filesDeleteId, response, 'response-correlation-invalid');
  }
  return successResult(filesDeleteId);
}

export const parseFileDeleteResponse = parseFilesDeleteResponse;

function mutationTransportFailure(error: unknown): NormalizedError {
  const rawStatus =
    error instanceof Error ? (error as Error & { status?: unknown }).status : undefined;
  const status =
    typeof rawStatus === 'number' && rawStatus >= 0 && rawStatus <= 599 ? rawStatus : undefined;
  return executorError(
    ERROR_CODES.UNKNOWN_OUTCOME,
    'after-reconciliation',
    status,
    'mutation-dispatch-failure',
  );
}

type FilesServiceSnapshot = {
  readonly accountId: AccountId;
  readonly driveOrigin: string;
  readonly request: SafeHttpTransport['request'];
};

function snapshotFilesService(
  filesClient: FilesServiceClient,
  accountInput: AccountConfig,
): FilesServiceSnapshot {
  if (!(filesClient instanceof FilesServiceClient)) {
    throw new TypeError('Files lifecycle requires a trusted FilesServiceClient instance');
  }
  const account = AccountConfigSchema.parse(accountInput);
  const accountId = AccountIdSchema.parse(filesClient.accountId);
  if (accountId !== account.identity.accountId) {
    throw new TypeError('Files lifecycle client account binding is invalid');
  }
  const driveOrigin = validateFilesOrigin(filesClient.driveOrigin, account);
  const transport = filesClient.transport;
  if (!(transport instanceof SafeHttpTransport)) {
    throw new TypeError('Files lifecycle client transport is not a trusted transport');
  }
  const hostPolicy = HostPolicySchema.safeParse(transport.hostPolicy);
  if (!hostPolicy.success) throw new TypeError('Files lifecycle client host policy is invalid');
  if (
    transport.accountId !== accountId ||
    hostPolicy.data.serviceOrigin !== 'drive-subdomain' ||
    hostPolicy.data.credentialAudience !== 'files-service' ||
    new URL(hostPolicy.data.allowedBaseUrl).origin !== driveOrigin
  ) {
    throw new TypeError('Files lifecycle client is not bound to the Files drive service');
  }
  return Object.freeze({ accountId, driveOrigin, request: transport.request.bind(transport) });
}

function validatedHandlerOptions(options: FilesLifecycleHandlerOptions | undefined): {
  readonly allowedLocalRoot: string;
  readonly maxUploadBytes: number;
  readonly maxPartSize: number;
  readonly maxParts: number;
} {
  if (
    options === undefined ||
    typeof options.allowedLocalRoot !== 'string' ||
    options.allowedLocalRoot.length === 0 ||
    !options.allowedLocalRoot.startsWith('/')
  ) {
    throw new TypeError('Files lifecycle requires a fixed trusted allowedLocalRoot');
  }
  const maxUploadBytes = boundedLimit(
    options?.maxUploadBytes,
    DEFAULT_MAX_UPLOAD_BYTES,
    'maximum upload size',
  );
  const maxPartSize = validatePartSize(
    boundedLimit(options?.maxPartSize, DEFAULT_MAX_PART_SIZE, 'maximum upload part size'),
    'maximum upload part size',
  );
  const maxParts = boundedLimit(options?.maxParts, DEFAULT_MAX_PARTS, 'maximum upload parts');
  return {
    allowedLocalRoot: options.allowedLocalRoot,
    maxUploadBytes,
    maxPartSize,
    maxParts,
  };
}

function throwIfAborted(signal: AbortSignal): void {
  if (signal.aborted) {
    throw signal.reason instanceof Error
      ? signal.reason
      : new DOMException('aborted', 'AbortError');
  }
}

type SourceFingerprint = {
  readonly dev: number;
  readonly ino: number;
  readonly size: number;
  readonly mtimeMs: number;
  readonly ctimeMs: number;
};

function sourceFingerprint(stats: Stats): SourceFingerprint {
  if (
    !stats.isFile() ||
    stats.isSymbolicLink() ||
    !Number.isSafeInteger(stats.dev) ||
    !Number.isSafeInteger(stats.ino) ||
    !Number.isSafeInteger(stats.size) ||
    stats.size < 0 ||
    !Number.isFinite(stats.mtimeMs) ||
    !Number.isFinite(stats.ctimeMs)
  ) {
    throw new ExecutorValidationError('source file metadata is not safe to compare');
  }
  return {
    dev: stats.dev,
    ino: stats.ino,
    size: stats.size,
    mtimeMs: stats.mtimeMs,
    ctimeMs: stats.ctimeMs,
  };
}

function sameSourceFingerprint(left: SourceFingerprint, right: SourceFingerprint): boolean {
  return (
    left.dev === right.dev &&
    left.ino === right.ino &&
    left.size === right.size &&
    left.mtimeMs === right.mtimeMs &&
    left.ctimeMs === right.ctimeMs
  );
}

async function assertStableSource(
  handle: Awaited<ReturnType<typeof openSafeSourceFile>>['handle'],
  expected: SourceFingerprint,
): Promise<void> {
  const current = sourceFingerprint(await handle.stat());
  if (!sameSourceFingerprint(current, expected)) {
    throw new TransportError(
      ERROR_CODES.UNKNOWN_OUTCOME,
      'source file changed during Files upload',
      'after-reconciliation',
    );
  }
}

async function* readStableFileParts(
  handle: Awaited<ReturnType<typeof openSafeSourceFile>>['handle'],
  fileSize: number,
  partSize: number,
  expected: SourceFingerprint,
  signal: AbortSignal,
): AsyncGenerator<Uint8Array> {
  const iterator = readFileParts(handle, fileSize, partSize, signal);
  while (true) {
    await assertStableSource(handle, expected);
    const next = await iterator.next();
    await assertStableSource(handle, expected);
    if (next.done) return;
    yield next.value;
  }
}

async function dispatch(
  snapshot: FilesServiceSnapshot,
  request: TransportRequest,
  signal: AbortSignal,
  onDispatch: () => void,
): Promise<BoundedHttpResponse> {
  let dispatched = false;
  const observer = {
    onDispatch: () => {
      if (dispatched) return;
      dispatched = true;
      onDispatch();
    },
  };
  const response = await snapshot.request(
    { ...request, accountId: snapshot.accountId, signal },
    observer,
  );
  if (!dispatched) {
    dispatched = true;
    onDispatch();
  }
  return response;
}

function uploadSessionBody(
  fileName: string,
  fileSize: number,
  contentType: string | undefined,
  input: Record<string, unknown>,
): Record<string, unknown> {
  const body: Record<string, unknown> = {
    file_name: fileName,
    file_size: fileSize,
  };
  if (contentType !== undefined) body['content_type'] = contentType;
  if (input['with_preview'] !== undefined) body['with_preview'] = input['with_preview'];
  if (input['file_uuid'] !== undefined) body['file_uuid'] = safeUuid(input['file_uuid']);
  return body;
}

function parseUploadSession(
  response: BoundedHttpResponse,
  driveOrigin: string,
): {
  readonly uploadUrl: string;
  readonly maxPartSize: number;
} {
  const error = responseError(response, filesUploadSessionId);
  if (error !== undefined)
    throw new TransportError(error.code, error.message, error.retryability, error.status);
  const value = responseJson(response, filesUploadSessionId);
  if (!isRecord(value) || typeof value['upload_url'] !== 'string') {
    throw new TransportError(
      ERROR_CODES.UNKNOWN_OUTCOME,
      'Files upload session did not contain upload_url',
      'after-reconciliation',
      response.status,
    );
  }
  const uploadUrl = validateFilesUrl(value['upload_url'], driveOrigin).toString();
  const maxPartSize = validatePartSize(value['max_part_size'], 'upstream max_part_size');
  return { uploadUrl, maxPartSize };
}

async function executeUpload(
  snapshot: FilesServiceSnapshot,
  input: Record<string, unknown>,
  options: ReturnType<typeof validatedHandlerOptions>,
  signal: AbortSignal,
  onDispatch: () => void,
): Promise<
  | {
      readonly response: BoundedHttpResponse;
      readonly bytesUploaded: number;
      readonly parts: number;
    }
  | { readonly error: NormalizedError }
> {
  throwIfAborted(signal);
  const maxBytes = boundedLimit(input['max_bytes'], options.maxUploadBytes, 'upload size limit');
  const root = await allowedLocalRoot(options.allowedLocalRoot);
  const source = await openSafeSourceFile(input['source_path'], root);
  try {
    const initialSource = sourceFingerprint(await source.handle.stat());
    if (initialSource.size !== source.size) {
      throw new ExecutorValidationError('source file changed during safe inspection');
    }
    const expectedFileUuid =
      input['file_uuid'] === undefined ? undefined : safeUuid(input['file_uuid']);
    if (source.size > maxBytes) {
      throw new ExecutorValidationError('source file exceeds the configured upload limit');
    }
    const fileName =
      input['name'] === undefined ? sourceFileName(source.path) : validateFileName(input['name']);
    const contentType =
      input['content_type'] === undefined
        ? 'application/octet-stream'
        : validateContentType(input['content_type']);
    const body = uploadSessionBody(fileName, source.size, contentType, input);
    const sessionResponse = await dispatch(
      snapshot,
      {
        method: 'POST',
        path: FILES_SESSIONS_PATH,
        effect: 'create-or-action',
        operationId: filesUploadSessionId,
        headers: { accept: JSON_MEDIA_TYPE, 'content-type': JSON_MEDIA_TYPE },
        body: serializeBody(body),
      },
      signal,
      onDispatch,
    );
    const sessionError = responseError(sessionResponse, filesUploadSessionId);
    if (sessionError !== undefined) return { error: sessionError };
    const session = parseUploadSession(sessionResponse, snapshot.driveOrigin);
    await assertStableSource(source.handle, initialSource);
    const requestedPartSize = boundedLimit(
      input['max_part_size'],
      options.maxPartSize,
      'upload part size',
    );
    const partSize = Math.min(session.maxPartSize, requestedPartSize);
    const maxParts = boundedLimit(input['max_parts'], options.maxParts, 'upload parts');
    const minimumParts = source.size === 0 ? 1 : Math.ceil(source.size / partSize);
    if (minimumParts > maxParts) {
      throw new ExecutorValidationError('upload would exceed the configured part count');
    }

    const iterator = readStableFileParts(
      source.handle,
      source.size,
      partSize,
      initialSource,
      signal,
    );
    let uploadUrl = session.uploadUrl;
    let bytesUploaded = 0;
    let parts = 0;
    while (true) {
      throwIfAborted(signal);
      const nextPart = await iterator.next();
      if (nextPart.done) {
        throw new TransportError(
          ERROR_CODES.UNKNOWN_OUTCOME,
          'Files upload source ended before the declared size',
          'after-reconciliation',
        );
      }
      const part = nextPart.value;
      if (part.byteLength > partSize || part.byteLength > DEFAULT_MAX_PART_SIZE) {
        throw new ExecutorValidationError('upload part exceeded its configured bound');
      }
      parts += 1;
      if (parts > maxParts || parts > DEFAULT_MAX_PARTS) {
        throw new ExecutorValidationError('upload part count exceeded its configured bound');
      }
      bytesUploaded += part.byteLength;
      const continuation = validateFilesUrl(uploadUrl, snapshot.driveOrigin);
      const transportPath = urlAsTransportPath(continuation, snapshot.driveOrigin);
      const response = await dispatch(
        snapshot,
        {
          method: 'POST',
          ...transportPath,
          effect: 'create-or-action',
          operationId: filesUploadSessionId,
          headers: { accept: JSON_MEDIA_TYPE, 'content-type': contentType },
          body: part,
        },
        signal,
        onDispatch,
      );
      const partError = responseError(response, filesUploadSessionId);
      if (partError !== undefined) return { error: partError };
      const partValue = parseUploadPartResponse(response);
      const nextUrl = validateFilesContinuationUrl(partValue['next_url'], snapshot.driveOrigin);
      if (nextUrl === null) {
        if (bytesUploaded !== source.size) {
          throw new TransportError(
            ERROR_CODES.UNKNOWN_OUTCOME,
            'Files upload ended before all source bytes were accepted',
            'after-reconciliation',
          );
        }
        if (expectedFileUuid !== undefined && partValue['uuid'] !== expectedFileUuid) {
          throw new TransportError(
            ERROR_CODES.UNKNOWN_OUTCOME,
            'Files upload completion UUID did not match the supplied file UUID',
            'after-reconciliation',
          );
        }
        await assertStableSource(source.handle, initialSource);
        return { response, bytesUploaded, parts };
      }
      if (bytesUploaded === source.size || parts >= maxParts) {
        throw new TransportError(
          ERROR_CODES.UNKNOWN_OUTCOME,
          'Files upload requested an unsupported continuation after its bound',
          'after-reconciliation',
        );
      }
      uploadUrl = nextUrl.toString();
    }
  } finally {
    await source.handle.close().catch(() => undefined);
  }
}

export function createFilesLifecycleWorkflowHandlers(
  filesClient: FilesServiceClient,
  account: AccountConfig,
  composedRegistry?: Registry,
  options?: FilesLifecycleHandlerOptions,
): FilesLifecycleWorkflowHandlers {
  const snapshot = snapshotFilesService(filesClient, account);
  const limits = validatedHandlerOptions(options);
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
      if (accountId !== snapshot.accountId) {
        throw new ExecutorValidationError(
          'Files lifecycle account ID does not match the bound client',
        );
      }
      const input = assertArguments(definition, argumentsValue);
      let dispatched = false;
      const onDispatch = (): void => {
        if (dispatched) return;
        dispatched = true;
        observer.onDispatch();
      };
      try {
        if (baseDefinition.id === filesUploadSessionId) {
          const upload = await executeUpload(snapshot, input, limits, signal, onDispatch);
          if ('error' in upload) {
            return { result: errorResult(baseDefinition.id, upload.error), dispatched };
          }
          return {
            result: parseUploadCompletionResponse(upload.response, {
              bytesUploaded: upload.bytesUploaded,
              parts: upload.parts,
            }),
            dispatched,
          };
        }
        const normalized = normalizeDeleteArguments(input, definition.request.inputSchema);
        const request = compileFilesDeleteRequest(
          normalized.arguments,
          snapshot.accountId,
          signal,
          composedOperation,
        );
        const upstream = await dispatch(snapshot, request, signal, onDispatch);
        return {
          result: parseFilesDeleteResponse(upstream, normalized.correlation),
          dispatched,
        };
      } catch (error) {
        if (!dispatched) throw error;
        return {
          result: errorResult(baseDefinition.id, mutationTransportFailure(error)),
          dispatched: true,
        };
      }
    };
  }
  return Object.freeze(handlers);
}

export const createFileLifecycleWorkflowHandlers = createFilesLifecycleWorkflowHandlers;

function extractFilesLifecycleMutationFieldPaths(
  argumentsValue: unknown,
  operation: RegistryOperation,
): readonly string[] {
  if (operation.metadata.id === filesDeleteId) {
    const args = isRecord(argumentsValue) ? argumentsValue : {};
    const body = args['body'];
    if (!Array.isArray(body)) throw new ExecutorValidationError('files delete body is invalid');
    for (const item of body) {
      if (!isRecord(item) || Object.keys(item).length !== 1 || Object.keys(item)[0] !== 'uuid') {
        throw new ExecutorValidationError('files delete contains an untrusted field');
      }
      safeUuid(item['uuid']);
    }
    return normalizeMutatedFieldPaths(['/body/uuid']);
  }
  const args = isRecord(argumentsValue) ? argumentsValue : {};
  const allowed = new Set(['source_path', 'name', 'content_type', 'with_preview', 'file_uuid']);
  const paths: string[] = [];
  for (const key of Object.keys(args)) {
    if (key === 'max_bytes' || key === 'max_part_size' || key === 'max_parts') continue;
    if (!allowed.has(key))
      throw new ExecutorValidationError('files upload contains an untrusted field');
    paths.push(`/${escapeJsonPointerSegment(key)}`);
  }
  return normalizeMutatedFieldPaths(paths);
}

export const filesLifecycleMutationFieldExtractors: Readonly<
  Record<string, MutationFieldExtractor>
> = Object.freeze({
  [filesUploadSessionId]: extractFilesLifecycleMutationFieldPaths,
  [filesDeleteId]: extractFilesLifecycleMutationFieldPaths,
});
export const fileLifecycleMutationFieldExtractors = filesLifecycleMutationFieldExtractors;
export const mutationFieldExtractors: MutationFieldExtractors =
  filesLifecycleMutationFieldExtractors;

export type FilesLifecycleComposition = {
  readonly registry: Registry;
  readonly customWorkflowHandlers: FilesLifecycleWorkflowHandlers;
  readonly mutationFieldExtractors: MutationFieldExtractors;
};

export function composeFilesLifecycle(
  registry: Registry,
  filesClient: FilesServiceClient,
  account: AccountConfig,
  options?: FilesLifecycleHandlerOptions,
  overlayInput: unknown = filesLifecycleOverlayProjection,
): FilesLifecycleComposition {
  const composedRegistry = composeFilesLifecycleRegistry(registry, overlayInput);
  return Object.freeze({
    registry: composedRegistry,
    customWorkflowHandlers: createFilesLifecycleWorkflowHandlers(
      filesClient,
      account,
      composedRegistry,
      options,
    ),
    mutationFieldExtractors: filesLifecycleMutationFieldExtractors,
  });
}

export const composeFileLifecycle = composeFilesLifecycle;
export const composeFilesLifecycleOperations = composeFilesLifecycle;
export const filesLifecycleNormalizedOverlay = defaultOverlay;
