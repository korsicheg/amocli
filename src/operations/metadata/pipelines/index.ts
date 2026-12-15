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
import { collectBodyMutatedFieldPaths } from '../../../executor/mutated-fields.js';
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
  pipelinesCreateId,
  pipelinesDeleteByIdId,
  pipelinesOverlayProjection,
  pipelinesUpdateByIdId,
  pipelinesUpdateId,
} from './overlay.js';

export {
  Pipelines_create,
  Pipelines_deleteById,
  Pipelines_update,
  Pipelines_updateById,
  pipelineMutationOperationIds,
  pipelineOverlay,
  pipelineOverlayOperations,
  pipelineOverlayProjection,
  pipelineOperationIds,
  pipelinesCreateBodySchema,
  pipelinesCreateId,
  pipelinesDeleteByIdId,
  pipelinesOperationIds,
  pipelinesOverlayOperations,
  pipelinesOverlayProjection,
  pipelinesUpdateBodySchema,
  pipelinesUpdateByIdBodySchema,
  pipelinesUpdateByIdId,
  pipelinesUpdateId,
} from './overlay.js';

const MAX_SAFE_ID = Number.MAX_SAFE_INTEGER;
const MAX_BATCH_SIZE = 50;
const JSON_MEDIA_TYPE = 'application/json';
const GENERATED_REQUEST_ID_PREFIX = 'amocli-t14a-';
export const PIPELINE_DELETE_ACTION_FIELD_PATH = '/action';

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

const pipelineMutationResponseSchema: JsonSchema = objectSchema(
  {
    _embedded: objectSchema(
      { pipelines: arraySchema(mutationResponseItemSchema, 1) },
      ['pipelines'],
      true,
    ),
    _links: linksSchema,
  },
  ['_embedded'],
  true,
);

const pipelineMutationEntityResponseSchema: JsonSchema = objectSchema(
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

export const pipelinesMutationResponseSchema = pipelineMutationResponseSchema;
export const pipelinesUpdateByIdResponseSchema = pipelineMutationEntityResponseSchema;
export const pipelinesDeleteResponseSchema = deleteResponseSchema;

export type PipelineOperationDefinition = {
  readonly id: OperationId;
  readonly request: {
    readonly parameters: readonly RegistryParameter[];
    readonly body: RegistryRequestBody | null;
    readonly inputSchema: JsonSchema;
  };
  readonly response: RegistryResponseProjection;
};

export type PipelinesOperationDefinition = PipelineOperationDefinition;
export type PipelineResponseValidator = (value: unknown) => ValidationResult;
export type PipelineWorkflowHandlers = Readonly<Record<string, CustomWorkflowHandler>>;
export type PipelinesWorkflowHandlers = PipelineWorkflowHandlers;
export type PipelineHandlerOptions = Record<never, never>;

const pipelineOperationIdList = [
  pipelinesUpdateId,
  pipelinesUpdateByIdId,
  pipelinesCreateId,
  pipelinesDeleteByIdId,
] as const;

function bodySchema(overlay: NormalizedOverlay, operationId: OperationId): JsonSchema {
  const schema = overlay.operations[operationId]?.requestBodySchema;
  if (schema === undefined) {
    throw new Error(`pipelines overlay request body schema is missing: ${operationId}`);
  }
  return schema;
}

function definitionsForOverlay(overlay: NormalizedOverlay): readonly PipelineOperationDefinition[] {
  const expected = [...pipelineOperationIdList].sort();
  const actual = Object.keys(overlay.operations).sort();
  if (expected.length !== actual.length || expected.some((id, index) => id !== actual[index])) {
    throw new Error('pipelines overlay must contain exactly the four operations');
  }
  for (const operationId of pipelineOperationIdList) {
    const correction = overlay.operations[operationId];
    if (correction?.rawBody !== false) {
      throw new Error(`pipelines overlay RAW_BODY projection is invalid: ${operationId}`);
    }
  }

  const updateBody = bodySchema(overlay, pipelinesUpdateId);
  const updateByIdBody = bodySchema(overlay, pipelinesUpdateByIdId);
  const createBody = bodySchema(overlay, pipelinesCreateId);
  if (overlay.operations[pipelinesDeleteByIdId]?.requestBodySchema !== undefined) {
    throw new Error('pipeline deletion must remain bodyless');
  }

  return [
    {
      id: pipelinesUpdateId,
      request: {
        parameters: [],
        body: jsonBody(updateBody),
        inputSchema: inputSchema({ body: updateBody }, ['body']),
      },
      response: response(pipelineMutationResponseSchema),
    },
    {
      id: pipelinesUpdateByIdId,
      request: {
        parameters: [pathParameter('id')],
        body: jsonBody(updateByIdBody),
        inputSchema: inputSchema({ body: updateByIdBody, id: positiveIdSchema }, ['body', 'id']),
      },
      response: response(pipelineMutationEntityResponseSchema),
    },
    {
      id: pipelinesCreateId,
      request: {
        parameters: [],
        body: jsonBody(createBody),
        inputSchema: inputSchema({ body: createBody }, ['body']),
      },
      response: response(pipelineMutationResponseSchema),
    },
    {
      id: pipelinesDeleteByIdId,
      request: {
        parameters: [pathParameter('id')],
        body: null,
        inputSchema: inputSchema({ id: positiveIdSchema }, ['id']),
      },
      response: response(deleteResponseSchema),
    },
  ];
}

export function normalizePipelinesOverlay(
  input: unknown = pipelinesOverlayProjection,
): NormalizedOverlay {
  const normalized = normalizeOverlay(input, 't14a-pipelines');
  definitionsForOverlay(normalized);
  return normalized;
}

export const normalizePipelineOverlay = normalizePipelinesOverlay;

const defaultOverlay = normalizePipelinesOverlay();
const definitions = definitionsForOverlay(defaultOverlay);

function keyed<T extends { readonly id: string }>(
  items: readonly T[],
): Readonly<Record<string, T>> {
  const result: Record<string, T> = {};
  for (const item of items) result[item.id] = item;
  return Object.freeze(result);
}

export const pipelineOperationDefinitions = keyed(definitions);
export const pipelinesOperationDefinitions = pipelineOperationDefinitions;
export const pipelineMutationOperationDefinitions = pipelineOperationDefinitions;

export const pipelineArgumentSchemas = Object.freeze(
  Object.fromEntries(
    definitions.map((definition) => [definition.id, definition.request.inputSchema]),
  ),
) as Readonly<Record<string, JsonSchema>>;
export const pipelinesArgumentSchemas = pipelineArgumentSchemas;

export const pipelineResponseValidators = Object.freeze(
  Object.fromEntries(
    definitions.map((definition) => [
      definition.id,
      (value: unknown) => validateJsonValue(value, definition.response.schema),
    ]),
  ),
) as Readonly<Record<string, PipelineResponseValidator>>;
export const pipelinesResponseValidators = pipelineResponseValidators;

export function pipelineOperationDefinition(operationId: unknown): PipelineOperationDefinition {
  const parsed = OperationIdSchema.safeParse(operationId);
  if (!parsed.success) throw new TypeError('pipelines operation ID is invalid');
  const definition = pipelineOperationDefinitions[parsed.data];
  if (definition === undefined) {
    throw new TypeError(`pipelines operation is not defined: ${parsed.data}`);
  }
  return definition;
}

export const pipelinesOperationDefinition = pipelineOperationDefinition;

function expectedRisk(operationId: OperationId): {
  readonly method: 'POST' | 'PATCH' | 'DELETE';
  readonly effect: 'create-or-action' | 'update' | 'delete-or-unlink';
  readonly confirmation: 'conditional' | 'required';
  readonly level: 'medium' | 'high';
  readonly reversible: boolean;
} {
  if (operationId === pipelinesDeleteByIdId) {
    return {
      method: 'DELETE',
      effect: 'delete-or-unlink',
      confirmation: 'required',
      level: 'high',
      reversible: false,
    };
  }
  if (operationId === pipelinesCreateId) {
    return {
      method: 'POST',
      effect: 'create-or-action',
      confirmation: 'conditional',
      level: 'medium',
      reversible: true,
    };
  }
  return {
    method: 'PATCH',
    effect: 'update',
    confirmation: 'conditional',
    level: 'medium',
    reversible: true,
  };
}

export function composePipelineOperation(
  operation: RegistryOperation,
  definition: PipelineOperationDefinition,
): RegistryOperation {
  if (operation.metadata.id !== definition.id) {
    throw new Error(`pipelines operation definition does not match ${definition.id}`);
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
    operation.metadata.risk.reversible !== risk.reversible
  ) {
    throw new Error(`pipelines operation risk or path is not owned: ${definition.id}`);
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

export const composePipelinesOperation = composePipelineOperation;

export function composePipelinesRegistry(
  registry: Registry,
  overlayInput: unknown = pipelinesOverlayProjection,
): Registry {
  const overlay = normalizePipelinesOverlay(overlayInput);
  const operations: Record<string, RegistryOperation> = { ...registry.operations };
  for (const definition of definitionsForOverlay(overlay)) {
    const operation = operations[definition.id];
    if (operation === undefined) {
      throw new Error(`pipelines operation is missing: ${definition.id}`);
    }
    operations[definition.id] = composePipelineOperation(operation, definition);
  }
  return { ...registry, operations };
}

export const composePipelineRegistry = composePipelinesRegistry;

export const pipelineMutationFieldExtractors: Readonly<Record<string, MutationFieldExtractor>> =
  Object.freeze({
    [pipelinesUpdateId]: collectBodyMutatedFieldPaths,
    [pipelinesUpdateByIdId]: collectBodyMutatedFieldPaths,
    [pipelinesCreateId]: collectBodyMutatedFieldPaths,
    [pipelinesDeleteByIdId]: () => Object.freeze([PIPELINE_DELETE_ACTION_FIELD_PATH]),
  });
export const pipelinesMutationFieldExtractors = pipelineMutationFieldExtractors;
export const mutationFieldExtractors: MutationFieldExtractors = pipelineMutationFieldExtractors;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function assertArguments(value: unknown): Record<string, unknown> {
  if (!isRecord(value)) throw new TypeError('pipelines arguments are invalid');
  return value;
}

function assertSafeId(value: unknown, name: string): number {
  if (
    typeof value !== 'number' ||
    !Number.isSafeInteger(value) ||
    value < 1 ||
    value > MAX_SAFE_ID
  ) {
    throw new TypeError(`pipelines ${name} must be a positive safe integer`);
  }
  return value;
}

function compilePath(
  definition: PipelineOperationDefinition,
  args: Record<string, unknown>,
): string {
  let path = operationIdentityFromId(definition.id).path;
  for (const parameter of definition.request.parameters) {
    if (parameter.location !== 'path') continue;
    if (!Object.hasOwn(args, parameter.name) || args[parameter.name] === undefined) {
      throw new TypeError(`pipelines path parameter ${parameter.name} is missing`);
    }
    path = path.replaceAll(
      `{${parameter.name}}`,
      encodeURIComponent(String(assertSafeId(args[parameter.name], parameter.name))),
    );
  }
  if (path.includes('{') || path.includes('}')) {
    throw new TypeError('pipelines operation path is unresolved');
  }
  return path;
}

function serializeBody(value: unknown): string {
  try {
    const serialized = JSON.stringify(value);
    if (serialized === undefined) throw new Error('undefined');
    return serialized;
  } catch {
    throw new TypeError('pipelines request body cannot be serialized');
  }
}

export type PipelineResponseCorrelation = {
  readonly responseKey: 'pipelines';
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
): { readonly body: readonly unknown[]; readonly correlation: PipelineResponseCorrelation } {
  const records = body.map((item) => {
    if (!isRecord(item)) throw new TypeError('pipelines request item is invalid');
    return item;
  });
  const supplied = records.map((item) => item['request_id']);
  const hasRequestIds = supplied.some((item) => item !== undefined);
  if (hasRequestIds && supplied.some((item) => item === undefined)) {
    throw new TypeError(
      'pipelines request IDs must be explicit for every item or omitted for every item',
    );
  }
  const requestIds = records.map((item, index) => {
    const requestId = item['request_id'] ?? generatedRequestId(index);
    if (typeof requestId !== 'string' || requestId.length === 0 || requestId.length > 128) {
      throw new TypeError('pipelines request_id is invalid');
    }
    return requestId;
  });
  if (new Set(requestIds).size !== requestIds.length) {
    throw new TypeError('pipelines request IDs must be unique');
  }
  const entityIds = requireEntityIds
    ? records.map((item) => assertSafeId(item['id'], 'id'))
    : undefined;
  return {
    body: records.map((item, index) => ({ ...item, request_id: requestIds[index] })),
    correlation: {
      responseKey: 'pipelines',
      responseShape: 'collection',
      count: records.length,
      requestIds,
      ...(entityIds === undefined ? {} : { entityIds }),
    },
  };
}

function normalizedArguments(
  definition: PipelineOperationDefinition,
  argumentsValue: unknown,
  composedOperation?: RegistryOperation,
): {
  readonly arguments: Record<string, unknown>;
  readonly correlation?: PipelineResponseCorrelation;
} {
  const inputSchema = composedOperation?.request.inputSchema ?? definition.request.inputSchema;
  if (!validateJsonValue(argumentsValue, inputSchema).success) {
    throw new TypeError('pipelines arguments are invalid');
  }
  const args = assertArguments(argumentsValue);
  const method = operationIdentityFromId(definition.id).method;
  if (method === 'DELETE') return { arguments: args };
  const body = args['body'];
  if (!Array.isArray(body) && method === 'POST') {
    throw new TypeError('pipelines create body must be a root array');
  }
  if (definition.id === pipelinesUpdateId || definition.id === pipelinesCreateId) {
    if (!Array.isArray(body)) throw new TypeError('pipelines batch body must be a root array');
    const normalized = normalizeBatchBody(body, definition.id === pipelinesUpdateId);
    return {
      arguments: { ...args, body: normalized.body },
      correlation: normalized.correlation,
    };
  }
  return {
    arguments: args,
    ...(isRecord(body) && typeof body['request_id'] === 'string'
      ? {
          correlation: {
            responseKey: 'pipelines',
            responseShape: 'entity',
            count: 1,
            entityIds: [assertSafeId(args['id'], 'id')],
            requestIds: [body['request_id']],
          },
        }
      : {
          correlation: {
            responseKey: 'pipelines',
            responseShape: 'entity',
            count: 1,
            entityIds: [assertSafeId(args['id'], 'id')],
          },
        }),
  };
}

export function compilePipelineRequest(
  operationId: unknown,
  argumentsValue: unknown,
  accountId: AccountId,
  signal: AbortSignal,
  composedOperation?: RegistryOperation,
): TransportRequest {
  const definition = pipelineOperationDefinition(operationId);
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

export const compilePipelinesRequest = compilePipelineRequest;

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
  responseShape: PipelineResponseCorrelation['responseShape'],
): readonly Record<string, unknown>[] {
  if (responseShape === 'entity') return isRecord(value) ? [value] : [];
  if (!isRecord(value)) return [];
  const embedded = value['_embedded'];
  if (!isRecord(embedded) || !Array.isArray(embedded['pipelines'])) return [];
  return embedded['pipelines'].filter(isRecord);
}

function assertResponseCorrelation(
  value: unknown,
  correlation: PipelineResponseCorrelation | undefined,
): void {
  if (correlation === undefined) return;
  const items = responseItems(value, correlation.responseShape);
  if (items.length !== correlation.count)
    throw new Error('pipeline response item count does not match request');
  const responseIds = items.map((item) => assertSafeId(item['id'], 'response id'));
  if (new Set(responseIds).size !== responseIds.length)
    throw new Error('pipeline response IDs are not unique');
  if (
    correlation.entityIds !== undefined &&
    correlation.entityIds.some((id, index) => responseIds[index] !== id)
  ) {
    throw new Error('pipeline response IDs do not match the request');
  }
  if (correlation.requestIds !== undefined) {
    const responseRequestIds = items.map((item) => item['request_id']);
    if (
      responseRequestIds.some((item) => typeof item !== 'string') ||
      responseRequestIds.some((item, index) => item !== correlation.requestIds?.[index])
    ) {
      throw new Error('pipeline response request IDs do not match the request');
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

export function parsePipelineResponse(
  operationId: unknown,
  response: BoundedHttpResponse,
  correlation?: PipelineResponseCorrelation,
): ResultEnvelope {
  const definition = pipelineOperationDefinition(operationId);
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
  const validator = pipelineResponseValidators[definition.id];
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

export const parsePipelinesResponse = parsePipelineResponse;

export function createPipelineWorkflowHandlers(
  transport: ExecutorTransport,
  _options?: PipelineHandlerOptions,
  composedRegistry?: Registry,
): PipelineWorkflowHandlers {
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
      const request = compilePipelineRequest(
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
          result: parsePipelineResponse(baseDefinition.id, upstream, normalized.correlation),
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

export const createPipelinesWorkflowHandlers = createPipelineWorkflowHandlers;

export type PipelineComposition = {
  readonly registry: Registry;
  readonly customWorkflowHandlers: PipelineWorkflowHandlers;
  readonly mutationFieldExtractors: MutationFieldExtractors;
};
export type PipelinesComposition = PipelineComposition;

export function composePipelines(
  registry: Registry,
  transport: ExecutorTransport,
  options?: PipelineHandlerOptions,
  overlayInput: unknown = pipelinesOverlayProjection,
): PipelineComposition {
  const composedRegistry = composePipelinesRegistry(registry, overlayInput);
  return Object.freeze({
    registry: composedRegistry,
    customWorkflowHandlers: createPipelineWorkflowHandlers(transport, options, composedRegistry),
    mutationFieldExtractors: pipelineMutationFieldExtractors,
  });
}

export const composePipeline = composePipelines;
export const composePipelinesOperations = composePipelines;
