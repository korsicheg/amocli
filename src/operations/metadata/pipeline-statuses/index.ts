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
import { executorError } from '../../../executor/errors.js';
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
  pipelineStatusesCreateId,
  pipelineStatusesDeleteByIdId,
  pipelineStatusesOverlayProjection,
  pipelineStatusesUpdateByIdId,
  pipelineStatusesUpdateId,
} from './overlay.js';

export {
  PipelineStatuses_create,
  PipelineStatuses_deleteById,
  PipelineStatuses_update,
  PipelineStatuses_updateById,
  pipelineStatusCreateBodySchema,
  pipelineStatusCreateId,
  pipelineStatusDeleteByIdId,
  pipelineStatusDescriptionSchema,
  pipelineStatusCreateItemSchema,
  pipelineStatusMutationOperationIds,
  pipelineStatusMutationOverlayProjection,
  pipelineStatusOperationIds,
  pipelineStatusOverlay,
  pipelineStatusOverlayOperations,
  pipelineStatusOverlayProjection,
  pipelineStatusUpdateBodySchema,
  pipelineStatusUpdateByIdBodySchema,
  pipelineStatusUpdateByIdId,
  pipelineStatusUpdateId,
  pipelineStatusUpdateItemSchema,
  pipelineStatusesCreateBodySchema,
  pipelineStatusesCreateId,
  pipelineStatusesDeleteByIdId,
  pipelineStatusesMutationOverlayProjection,
  pipelineStatusesOperationIds,
  pipelineStatusesOverlay,
  pipelineStatusesOverlayOperations,
  pipelineStatusesOverlayProjection,
  pipelineStatusesUpdateBodySchema,
  pipelineStatusesUpdateByIdBodySchema,
  pipelineStatusesUpdateByIdId,
  pipelineStatusesUpdateId,
} from './overlay.js';

const MAX_SAFE_ID = Number.MAX_SAFE_INTEGER;
const MAX_BATCH_SIZE = 50;
const JSON_MEDIA_TYPE = 'application/json';
const GENERATED_REQUEST_ID_PREFIX = 'amocli-t14b-';

export const PIPELINE_STATUSES_DELETE_ACTION_FIELD_PATH = '/action';
export const PIPELINE_STATUS_DELETE_ACTION_FIELD_PATH = PIPELINE_STATUSES_DELETE_ACTION_FIELD_PATH;

const timestampSchema: JsonSchema = {
  type: 'integer',
  format: 'int64',
  minimum: 0,
  maximum: MAX_SAFE_ID,
};
const positiveIdSchema: JsonSchema = {
  type: 'integer',
  format: 'int64',
  minimum: 1,
  maximum: MAX_SAFE_ID,
};
const requestIdSchema: JsonSchema = { type: 'string', minLength: 1, maxLength: 128 };
const linksSchema: JsonSchema = { type: 'object', additionalProperties: true };

function objectSchema(
  properties: Readonly<Record<string, JsonSchema>>,
  required: readonly string[] = [],
  additionalProperties = true,
): JsonSchema {
  return { type: 'object', properties, required, additionalProperties };
}

function arraySchema(item: JsonSchema, minItems = 0, maxItems = MAX_BATCH_SIZE): JsonSchema {
  return { type: 'array', items: item, minItems, maxItems };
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
  required: readonly string[] = [],
): JsonSchema {
  return objectSchema(properties, required, false);
}

function pathParameter(name: string): RegistryParameter {
  return {
    name,
    location: 'path',
    required: true,
    repeated: false,
    nullable: false,
    schema: positiveIdSchema,
  };
}

function response(schema: JsonSchema): RegistryResponseProjection {
  return { mediaType: JSON_MEDIA_TYPE, schema };
}

const mutationResponseItemSchema: JsonSchema = objectSchema(
  {
    _links: linksSchema,
    id: positiveIdSchema,
    request_id: requestIdSchema,
    updated_at: timestampSchema,
  },
  ['id'],
  true,
);

const pipelineStatusMutationResponseSchema: JsonSchema = objectSchema(
  {
    _embedded: objectSchema(
      { statuses: arraySchema(mutationResponseItemSchema, 1) },
      ['statuses'],
      true,
    ),
    _links: linksSchema,
  },
  ['_embedded'],
  true,
);

const pipelineStatusMutationEntityResponseSchema: JsonSchema = objectSchema(
  {
    _links: linksSchema,
    id: positiveIdSchema,
    request_id: requestIdSchema,
    updated_at: timestampSchema,
  },
  ['id'],
  true,
);

const deleteResponseSchema: JsonSchema = objectSchema(
  {
    _embedded: objectSchema({}, [], true),
    _links: linksSchema,
  },
  [],
  true,
);

export const pipelineStatusesMutationResponseSchema = pipelineStatusMutationResponseSchema;
export const pipelineStatusesUpdateByIdResponseSchema = pipelineStatusMutationEntityResponseSchema;
export const pipelineStatusesDeleteResponseSchema = deleteResponseSchema;

export type PipelineStatusOperationDefinition = {
  readonly id: OperationId;
  readonly request: {
    readonly parameters: readonly RegistryParameter[];
    readonly body: RegistryRequestBody | null;
    readonly inputSchema: JsonSchema;
  };
  readonly response: RegistryResponseProjection;
};

export type PipelineStatusesOperationDefinition = PipelineStatusOperationDefinition;
export type PipelineStatusResponseValidator = (value: unknown) => ValidationResult;
export type PipelineStatusesWorkflowHandlers = Readonly<Record<string, CustomWorkflowHandler>>;
export type PipelineStatusWorkflowHandlers = PipelineStatusesWorkflowHandlers;
export type PipelineStatusesHandlerOptions = Record<never, never>;
export type PipelineStatusHandlerOptions = PipelineStatusesHandlerOptions;

const pipelineStatusOperationIdList = [
  pipelineStatusesUpdateId,
  pipelineStatusesUpdateByIdId,
  pipelineStatusesCreateId,
  pipelineStatusesDeleteByIdId,
] as const;

function bodySchema(overlay: NormalizedOverlay, operationId: OperationId): JsonSchema {
  const schema = overlay.operations[operationId]?.requestBodySchema;
  if (schema === undefined) {
    throw new Error(`pipeline-statuses overlay request body schema is missing: ${operationId}`);
  }
  return schema;
}

function definitionsForOverlay(
  overlay: NormalizedOverlay,
): readonly PipelineStatusOperationDefinition[] {
  const expected = [...pipelineStatusOperationIdList].sort();
  const actual = Object.keys(overlay.operations).sort();
  if (expected.length !== actual.length || expected.some((id, index) => id !== actual[index])) {
    throw new Error('pipeline-statuses overlay must contain exactly the four operations');
  }
  for (const operationId of pipelineStatusOperationIdList) {
    const correction = overlay.operations[operationId];
    if (correction?.rawBody !== false) {
      throw new Error(`pipeline-statuses overlay RAW_BODY projection is invalid: ${operationId}`);
    }
  }

  const updateBody = bodySchema(overlay, pipelineStatusesUpdateId);
  const updateByIdBody = bodySchema(overlay, pipelineStatusesUpdateByIdId);
  const createBody = bodySchema(overlay, pipelineStatusesCreateId);
  if (overlay.operations[pipelineStatusesDeleteByIdId]?.requestBodySchema !== undefined) {
    throw new Error('pipeline status deletion must remain bodyless');
  }

  return [
    {
      id: pipelineStatusesUpdateId,
      request: {
        parameters: [pathParameter('pipeline_id')],
        body: jsonBody(updateBody),
        inputSchema: inputSchema({ body: updateBody, pipeline_id: positiveIdSchema }, [
          'body',
          'pipeline_id',
        ]),
      },
      response: response(pipelineStatusMutationResponseSchema),
    },
    {
      id: pipelineStatusesUpdateByIdId,
      request: {
        parameters: [pathParameter('id'), pathParameter('pipeline_id')],
        body: jsonBody(updateByIdBody),
        inputSchema: inputSchema(
          { body: updateByIdBody, id: positiveIdSchema, pipeline_id: positiveIdSchema },
          ['body', 'id', 'pipeline_id'],
        ),
      },
      response: response(pipelineStatusMutationEntityResponseSchema),
    },
    {
      id: pipelineStatusesCreateId,
      request: {
        parameters: [pathParameter('pipeline_id')],
        body: jsonBody(createBody),
        inputSchema: inputSchema({ body: createBody, pipeline_id: positiveIdSchema }, [
          'body',
          'pipeline_id',
        ]),
      },
      response: response(pipelineStatusMutationResponseSchema),
    },
    {
      id: pipelineStatusesDeleteByIdId,
      request: {
        parameters: [pathParameter('id'), pathParameter('pipeline_id')],
        body: null,
        inputSchema: inputSchema({ id: positiveIdSchema, pipeline_id: positiveIdSchema }, [
          'id',
          'pipeline_id',
        ]),
      },
      response: response(deleteResponseSchema),
    },
  ];
}

export function normalizePipelineStatusesOverlay(
  input: unknown = pipelineStatusesOverlayProjection,
): NormalizedOverlay {
  const normalized = normalizeOverlay(input, 't14b-pipeline-statuses');
  definitionsForOverlay(normalized);
  return normalized;
}

export const normalizePipelineStatusOverlay = normalizePipelineStatusesOverlay;

const defaultOverlay = normalizePipelineStatusesOverlay();
const definitions = definitionsForOverlay(defaultOverlay);

function keyed<T extends { readonly id: string }>(
  items: readonly T[],
): Readonly<Record<string, T>> {
  const result: Record<string, T> = {};
  for (const item of items) result[item.id] = item;
  return Object.freeze(result);
}

export const pipelineStatusOperationDefinitions = keyed(definitions);
export const pipelineStatusesOperationDefinitions = pipelineStatusOperationDefinitions;
export const pipelineStatusMutationOperationDefinitions = pipelineStatusOperationDefinitions;

export const pipelineStatusArgumentSchemas = Object.freeze(
  Object.fromEntries(
    definitions.map((definition) => [definition.id, definition.request.inputSchema]),
  ),
) as Readonly<Record<string, JsonSchema>>;
export const pipelineStatusesArgumentSchemas = pipelineStatusArgumentSchemas;

export const pipelineStatusResponseValidators = Object.freeze(
  Object.fromEntries(
    definitions.map((definition) => [
      definition.id,
      (value: unknown) => validateJsonValue(value, definition.response.schema),
    ]),
  ),
) as Readonly<Record<string, PipelineStatusResponseValidator>>;
export const pipelineStatusesResponseValidators = pipelineStatusResponseValidators;

export function pipelineStatusOperationDefinition(
  operationId: unknown,
): PipelineStatusOperationDefinition {
  const parsed = OperationIdSchema.safeParse(operationId);
  if (!parsed.success) throw new TypeError('pipeline-statuses operation ID is invalid');
  const definition = pipelineStatusOperationDefinitions[parsed.data];
  if (definition === undefined) {
    throw new TypeError(`pipeline-statuses operation is not defined: ${parsed.data}`);
  }
  return definition;
}

export const pipelineStatusesOperationDefinition = pipelineStatusOperationDefinition;

function expectedRisk(operationId: OperationId): {
  readonly method: 'POST' | 'PATCH' | 'DELETE';
  readonly effect: 'create-or-action' | 'update' | 'delete-or-unlink';
  readonly confirmation: 'conditional' | 'required';
  readonly level: 'medium' | 'high';
  readonly reversible: boolean;
  readonly blastRadius: 'batch-or-account' | 'single';
  readonly externalEffect: 'internal-crm-change';
} {
  if (operationId === pipelineStatusesDeleteByIdId) {
    return {
      method: 'DELETE',
      effect: 'delete-or-unlink',
      confirmation: 'required',
      level: 'high',
      reversible: false,
      blastRadius: 'single',
      externalEffect: 'internal-crm-change',
    };
  }
  if (operationId === pipelineStatusesCreateId) {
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
  return {
    method: 'PATCH',
    effect: 'update',
    confirmation: 'conditional',
    level: 'medium',
    reversible: true,
    blastRadius: operationId === pipelineStatusesUpdateId ? 'batch-or-account' : 'single',
    externalEffect: 'internal-crm-change',
  };
}

export function composePipelineStatusOperation(
  operation: RegistryOperation,
  definition: PipelineStatusOperationDefinition,
): RegistryOperation {
  if (operation.metadata.id !== definition.id) {
    throw new Error(`pipeline-statuses operation definition does not match ${definition.id}`);
  }
  const identity = operationIdentityFromId(definition.id);
  const risk = expectedRisk(definition.id);
  if (
    identity.product !== 'amocrm' ||
    identity.service !== 'crm' ||
    identity.method !== risk.method ||
    operation.metadata.family !== 'pipelines-statuses' ||
    operation.metadata.path !== identity.path ||
    operation.metadata.method !== risk.method ||
    operation.metadata.risk.effect !== risk.effect ||
    operation.metadata.risk.confirmation !== risk.confirmation ||
    operation.metadata.risk.level !== risk.level ||
    operation.metadata.risk.reversible !== risk.reversible ||
    operation.metadata.risk.blastRadius !== risk.blastRadius ||
    operation.metadata.risk.externalEffect !== risk.externalEffect
  ) {
    throw new Error(`pipeline-statuses operation risk or path is not owned: ${definition.id}`);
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

export const composePipelineStatusesOperation = composePipelineStatusOperation;

export function composePipelineStatusesRegistry(
  registry: Registry,
  overlayInput: unknown = pipelineStatusesOverlayProjection,
): Registry {
  const overlay = normalizePipelineStatusesOverlay(overlayInput);
  const operations: Record<string, RegistryOperation> = { ...registry.operations };
  for (const definition of definitionsForOverlay(overlay)) {
    const operation = operations[definition.id];
    if (operation === undefined) {
      throw new Error(`pipeline-statuses operation is missing: ${definition.id}`);
    }
    operations[definition.id] = composePipelineStatusOperation(operation, definition);
  }
  return { ...registry, operations };
}

export const composePipelineStatusRegistry = composePipelineStatusesRegistry;

export const pipelineStatusMutationFieldExtractors: Readonly<
  Record<string, MutationFieldExtractor>
> = Object.freeze({
  [pipelineStatusesUpdateId]: collectBodyMutatedFieldPaths,
  [pipelineStatusesUpdateByIdId]: collectBodyMutatedFieldPaths,
  [pipelineStatusesCreateId]: collectBodyMutatedFieldPaths,
  [pipelineStatusesDeleteByIdId]: () =>
    normalizeMutatedFieldPaths([PIPELINE_STATUSES_DELETE_ACTION_FIELD_PATH]),
});
export const pipelineStatusesMutationFieldExtractors = pipelineStatusMutationFieldExtractors;
export const mutationFieldExtractors: MutationFieldExtractors =
  pipelineStatusMutationFieldExtractors;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function assertArguments(value: unknown): Record<string, unknown> {
  if (!isRecord(value)) throw new TypeError('pipeline-statuses arguments are invalid');
  return value;
}

function assertSafeId(value: unknown, name: string): number {
  if (
    typeof value !== 'number' ||
    !Number.isSafeInteger(value) ||
    value < 1 ||
    value > MAX_SAFE_ID
  ) {
    throw new TypeError(`pipeline-statuses ${name} must be a positive safe integer`);
  }
  return value;
}

function compilePath(
  definition: PipelineStatusOperationDefinition,
  args: Record<string, unknown>,
): string {
  let path = operationIdentityFromId(definition.id).path;
  for (const parameter of definition.request.parameters) {
    if (parameter.location !== 'path') continue;
    if (!Object.hasOwn(args, parameter.name) || args[parameter.name] === undefined) {
      throw new TypeError(`pipeline-statuses path parameter ${parameter.name} is missing`);
    }
    path = path.replaceAll(
      `{${parameter.name}}`,
      encodeURIComponent(String(assertSafeId(args[parameter.name], parameter.name))),
    );
  }
  if (path.includes('{') || path.includes('}')) {
    throw new TypeError('pipeline-statuses operation path is unresolved');
  }
  return path;
}

function serializeBody(value: unknown): string {
  try {
    const serialized = JSON.stringify(value);
    if (serialized === undefined) throw new Error('undefined');
    return serialized;
  } catch {
    throw new TypeError('pipeline-statuses request body cannot be serialized');
  }
}

export type PipelineStatusResponseCorrelation = {
  readonly responseKey: 'statuses';
  readonly responseShape: 'collection' | 'entity';
  readonly count: number;
  readonly entityIds?: readonly number[];
  readonly requestIds?: readonly string[];
};

function generatedRequestId(position: number): string {
  return `${GENERATED_REQUEST_ID_PREFIX}${position + 1}`;
}

function normalizeBatchBody(
  body: readonly unknown[],
  requireEntityIds: boolean,
): { readonly body: readonly unknown[]; readonly correlation: PipelineStatusResponseCorrelation } {
  const records = body.map((item) => {
    if (!isRecord(item)) throw new TypeError('pipeline-statuses request item is invalid');
    return item;
  });
  const supplied = records.map((item) => item['request_id']);
  const hasRequestIds = supplied.some((item) => item !== undefined);
  if (hasRequestIds && supplied.some((item) => item === undefined)) {
    throw new TypeError(
      'pipeline-statuses request IDs must be explicit for every item or omitted for every item',
    );
  }
  const requestIds = records.map((item, index) => {
    const requestId = item['request_id'] ?? generatedRequestId(index);
    if (typeof requestId !== 'string' || requestId.length === 0 || requestId.length > 128) {
      throw new TypeError('pipeline-statuses request_id is invalid');
    }
    return requestId;
  });
  if (new Set(requestIds).size !== requestIds.length) {
    throw new TypeError('pipeline-statuses request IDs must be unique');
  }
  const entityIds = requireEntityIds
    ? records.map((item) => assertSafeId(item['id'], 'status id'))
    : undefined;
  return {
    body: records.map((item, index) => ({ ...item, request_id: requestIds[index] })),
    correlation: {
      responseKey: 'statuses',
      responseShape: 'collection',
      count: records.length,
      requestIds,
      ...(entityIds === undefined ? {} : { entityIds }),
    },
  };
}

function normalizedArguments(
  definition: PipelineStatusOperationDefinition,
  argumentsValue: unknown,
  composedOperation?: RegistryOperation,
): {
  readonly arguments: Record<string, unknown>;
  readonly correlation?: PipelineStatusResponseCorrelation;
} {
  const inputSchema = composedOperation?.request.inputSchema ?? definition.request.inputSchema;
  if (!validateJsonValue(argumentsValue, inputSchema).success) {
    throw new TypeError('pipeline-statuses arguments are invalid');
  }
  const args = assertArguments(argumentsValue);
  const method = operationIdentityFromId(definition.id).method;
  if (method === 'DELETE') return { arguments: args };
  const body = args['body'];
  if (!Array.isArray(body) && method === 'POST') {
    throw new TypeError('pipeline-statuses create body must be a root array');
  }
  if (definition.id === pipelineStatusesUpdateId || definition.id === pipelineStatusesCreateId) {
    if (!Array.isArray(body)) {
      throw new TypeError('pipeline-statuses batch body must be a root array');
    }
    const normalized = normalizeBatchBody(body, definition.id === pipelineStatusesUpdateId);
    return {
      arguments: { ...args, body: normalized.body },
      correlation: normalized.correlation,
    };
  }
  const statusId = assertSafeId(args['id'], 'status id');
  return {
    arguments: args,
    correlation: {
      responseKey: 'statuses',
      responseShape: 'entity',
      count: 1,
      entityIds: [statusId],
      ...(isRecord(body) && typeof body['request_id'] === 'string'
        ? { requestIds: [body['request_id']] }
        : {}),
    },
  };
}

export function compilePipelineStatusesRequest(
  operationId: unknown,
  argumentsValue: unknown,
  accountId: AccountId,
  signal: AbortSignal,
  composedOperation?: RegistryOperation,
): TransportRequest {
  const definition = pipelineStatusOperationDefinition(operationId);
  const normalized = normalizedArguments(definition, argumentsValue, composedOperation);
  const args = normalized.arguments;
  const risk = expectedRisk(definition.id);
  const requestBody = composedOperation?.request.body ?? definition.request.body;
  const body = requestBody === null ? undefined : serializeBody(args['body']);
  return {
    accountId,
    method: risk.method,
    path: compilePath(definition, args),
    effect: composedOperation?.metadata.risk.effect ?? risk.effect,
    operationId: definition.id,
    headers: {
      accept: composedOperation?.response?.mediaType ?? definition.response.mediaType,
      ...(body === undefined ? {} : { 'content-type': requestBody?.mediaType ?? JSON_MEDIA_TYPE }),
    },
    ...(body === undefined ? {} : { body }),
    signal,
  };
}

export const compilePipelineStatusRequest = compilePipelineStatusesRequest;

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

function responseItems(
  value: unknown,
  responseShape: PipelineStatusResponseCorrelation['responseShape'],
): readonly Record<string, unknown>[] {
  if (responseShape === 'entity') return isRecord(value) ? [value] : [];
  if (!isRecord(value)) return [];
  const embedded = value['_embedded'];
  if (!isRecord(embedded) || !Array.isArray(embedded['statuses'])) return [];
  return embedded['statuses'].filter(isRecord);
}

function assertResponseCorrelation(
  value: unknown,
  correlation: PipelineStatusResponseCorrelation | undefined,
): void {
  if (correlation === undefined) return;
  const items = responseItems(value, correlation.responseShape);
  if (items.length !== correlation.count) {
    throw new Error('pipeline-status response item count does not match request');
  }
  const responseIds = items.map((item) => assertSafeId(item['id'], 'response status id'));
  if (new Set(responseIds).size !== responseIds.length) {
    throw new Error('pipeline-status response IDs are not unique');
  }
  if (
    correlation.entityIds !== undefined &&
    correlation.entityIds.some((id, index) => responseIds[index] !== id)
  ) {
    throw new Error('pipeline-status response IDs do not match the request');
  }
  if (correlation.requestIds !== undefined) {
    const responseRequestIds = items.map((item) => item['request_id']);
    if (
      responseRequestIds.some((item) => typeof item !== 'string') ||
      responseRequestIds.some((item, index) => item !== correlation.requestIds?.[index])
    ) {
      throw new Error('pipeline-status response request IDs do not match the request');
    }
  }
}

function emptyMutationResult(operationId: OperationId, status: number): ResultEnvelope {
  return errorResult(
    operationId,
    executorError(
      ERROR_CODES.UNKNOWN_OUTCOME,
      'after-reconciliation',
      status,
      'empty-mutation-response',
    ),
  );
}

export function parsePipelineStatusesResponse(
  operationId: unknown,
  response: BoundedHttpResponse,
  correlation?: PipelineStatusResponseCorrelation,
): ResultEnvelope {
  const definition = pipelineStatusOperationDefinition(operationId);
  const identity = operationIdentityFromId(definition.id);
  const error = responseError(response);
  if (error !== undefined) return errorResult(definition.id, error);
  if (identity.method === 'DELETE' && response.status === 204) return successResult(definition.id);
  if (response.body.byteLength === 0) return emptyMutationResult(definition.id, response.status);
  const contentType = response.headers.get('content-type');
  if (contentType !== null && !jsonMediaType(contentType)) {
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
  const validator = pipelineStatusResponseValidators[definition.id];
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

export const parsePipelineStatusResponse = parsePipelineStatusesResponse;

export function createPipelineStatusesWorkflowHandlers(
  transport: ExecutorTransport,
  _options?: PipelineStatusesHandlerOptions,
  composedRegistry?: Registry,
): PipelineStatusesWorkflowHandlers {
  const handlers: Record<string, CustomWorkflowHandler> = {};
  for (const baseDefinition of definitions) {
    handlers[baseDefinition.id] = async ({
      arguments: argumentsValue,
      accountId,
      signal,
      observer,
    }) => {
      const composedOperation = composedRegistry?.operations[baseDefinition.id];
      const normalized = normalizedArguments(baseDefinition, argumentsValue, composedOperation);
      const request = compilePipelineStatusesRequest(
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
        const upstream = await transport.request(request, transportObserver);
        return {
          result: parsePipelineStatusesResponse(
            baseDefinition.id,
            upstream,
            normalized.correlation,
          ),
          dispatched,
        };
      } catch (error) {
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

export const createPipelineStatusWorkflowHandlers = createPipelineStatusesWorkflowHandlers;

export type PipelineStatusesComposition = {
  readonly registry: Registry;
  readonly customWorkflowHandlers: PipelineStatusesWorkflowHandlers;
  readonly mutationFieldExtractors: MutationFieldExtractors;
};
export type PipelineStatusComposition = PipelineStatusesComposition;

export function composePipelineStatuses(
  registry: Registry,
  transport: ExecutorTransport,
  options?: PipelineStatusesHandlerOptions,
  overlayInput: unknown = pipelineStatusesOverlayProjection,
): PipelineStatusesComposition {
  const composedRegistry = composePipelineStatusesRegistry(registry, overlayInput);
  return Object.freeze({
    registry: composedRegistry,
    customWorkflowHandlers: createPipelineStatusesWorkflowHandlers(
      transport,
      options,
      composedRegistry,
    ),
    mutationFieldExtractors: pipelineStatusMutationFieldExtractors,
  });
}

export const composePipelineStatus = composePipelineStatuses;
export const composePipelineStatusOperations = composePipelineStatuses;
export const composePipelineStatusesOperations = composePipelineStatuses;
