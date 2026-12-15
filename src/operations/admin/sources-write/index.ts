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
  DEFAULT_SOURCES_BATCH_MAX,
  PROJECT_SOURCES_BATCH_MAX,
  SOURCES_MAX_OPAQUE_PROPERTIES,
  SOURCES_MAX_REQUEST_ID_LENGTH,
  SOURCES_MAX_TEXT_LENGTH,
  SOURCES_WRITE_BATCH_MAX,
  sourceCreateId,
  sourcesDeleteId,
  sourcesUpdateId,
  sourcesUpdateByIdId,
  sourcesDeleteByIdId,
  sourceWriteExternalIdSchema,
  sourceWriteNameSchema,
  sourceWriteOpaqueValueDefinitions,
  sourceWriteOpaqueValueSchema,
  sourceWriteRequestIdSchema,
  sourceWriteServicesSchema,
  sourcesWriteOverlayProjection,
  sourcesWritePositiveIdSchema,
} from './overlay.js';

export {
  DEFAULT_SOURCES_BATCH_MAX,
  PROJECT_SOURCES_BATCH_MAX,
  SOURCES_BATCH_MAX,
  SOURCES_BY_ID_PATH,
  SOURCES_CREATE_BATCH_MAX,
  SOURCES_DELETE_BATCH_MAX,
  SOURCES_MAX_OPAQUE_DEPTH,
  SOURCES_MAX_OPAQUE_PROPERTIES,
  SOURCES_MAX_REQUEST_ID_LENGTH,
  SOURCES_MAX_SERVICE_ITEMS,
  SOURCES_MAX_TEXT_LENGTH,
  SOURCES_PATH,
  SOURCES_UPDATE_BATCH_MAX,
  SOURCES_WRITE_BATCH_MAX,
  Sources_create,
  Sources_delete,
  Sources_deleteById,
  Sources_update,
  Sources_updateById,
  sourceCreateBodySchema,
  sourceCreateId,
  sourceCreateItemSchema,
  sourceDeleteBodySchema,
  sourceDeleteByIdId,
  sourceDeleteId,
  sourceDeleteItemSchema,
  sourceUpdateByIdBodySchema,
  sourceUpdateByIdRequestBodySchema,
  sourceUpdateBodySchema,
  sourceUpdateId,
  sourceUpdateItemSchema,
  sourcesCreateBodySchema,
  sourcesCreateRequestBodySchema,
  sourcesCreateId,
  sourcesDeleteBodySchema,
  sourcesDeleteByIdId,
  sourcesDeleteId,
  sourcesDeleteRequestBodySchema,
  sourcesUpdateBodySchema,
  sourcesUpdateByIdBodySchema,
  sourcesUpdateByIdId,
  sourcesUpdateId,
  sourcesUpdateRequestBodySchema,
  sourcesWriteOperationIds,
  sourceWriteExternalIdSchema,
  sourceWriteNameSchema,
  sourceWriteOpaqueValueDefinitions,
  sourceWriteOpaqueValueSchema,
  sourceWriteRequestIdSchema,
  sourceWriteServicesSchema,
  sourcesWriteOverlayOperations,
  sourcesWriteOverlayProjection,
  sourcesWritePositiveIdSchema,
  sourceWriteOperationIds,
  sourceMutationOperationIds,
  sourcesMutationOperationIds,
  sourcesMutationOverlayProjection,
  sourceMutationOverlayProjection,
  sourcesOverlayProjection,
} from './overlay.js';

const MAX_SAFE_ID = Number.MAX_SAFE_INTEGER;
const MAX_INT32 = 2_147_483_647;
const JSON_MEDIA_TYPE = 'application/json';
const GENERATED_REQUEST_ID_PREFIX = 'amocli-t18f-';

export const SOURCES_DELETE_ACTION_FIELD_PATH = '/action';
export const SOURCE_DELETE_ACTION_FIELD_PATH = SOURCES_DELETE_ACTION_FIELD_PATH;

const positiveIdSchema: JsonSchema = sourcesWritePositiveIdSchema;
const requestIdSchema: JsonSchema = sourceWriteRequestIdSchema;
const responseRequestIdSchema: JsonSchema = requestIdSchema;
const responseExternalIdSchema: JsonSchema = {
  anyOf: [sourceWriteExternalIdSchema, positiveIdSchema, { type: 'boolean' }],
};
const responseLinksSchema: JsonSchema = {
  type: 'object',
  maxProperties: 64,
  additionalProperties: sourceWriteOpaqueValueSchema,
};

function withOpaqueDefinitions(schema: JsonSchema): JsonSchema {
  if (typeof schema === 'boolean') throw new TypeError('source response schema must be an object');
  return { $defs: sourceWriteOpaqueValueDefinitions, ...schema };
}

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

function arraySchema(item: JsonSchema, minItems: number, maxItems: number): JsonSchema {
  return { type: 'array', minItems, maxItems, items: item };
}

const responseSourceSchema: JsonSchema = objectSchema(
  {
    _links: responseLinksSchema,
    default: { type: 'boolean' },
    external_id: responseExternalIdSchema,
    id: positiveIdSchema,
    name: sourceWriteNameSchema,
    origin_code: {
      anyOf: [{ type: 'string', maxLength: SOURCES_MAX_TEXT_LENGTH }, { type: 'null' }],
    },
    pipeline_id: { anyOf: [positiveIdSchema, { type: 'null' }] },
    request_id: responseRequestIdSchema,
    services: sourceWriteServicesSchema,
  },
  ['id'],
  sourceWriteOpaqueValueSchema,
  SOURCES_MAX_OPAQUE_PROPERTIES,
);

const responseEmbeddedSchema = objectSchema(
  {
    sources: arraySchema(responseSourceSchema, 1, SOURCES_WRITE_BATCH_MAX),
  },
  ['sources'],
  sourceWriteOpaqueValueSchema,
  SOURCES_MAX_OPAQUE_PROPERTIES,
);

export const sourcesWriteResponseSchema = withOpaqueDefinitions(
  objectSchema(
    {
      _embedded: responseEmbeddedSchema,
      _links: responseLinksSchema,
      _total_items: {
        type: 'integer',
        format: 'int32',
        minimum: 0,
        maximum: MAX_INT32,
      },
    },
    ['_embedded'],
    sourceWriteOpaqueValueSchema,
    SOURCES_MAX_OPAQUE_PROPERTIES,
  ),
);

export const sourceCreateResponseSchema = sourcesWriteResponseSchema;
export const sourceUpdateResponseSchema = sourcesWriteResponseSchema;
export const sourcesCreateResponseSchema = sourcesWriteResponseSchema;
export const sourcesUpdateResponseSchema = sourcesWriteResponseSchema;
export const sourceUpdateByIdResponseSchema = sourcesWriteResponseSchema;
export const sourcesUpdateByIdResponseSchema = sourcesWriteResponseSchema;

export const sourcesWriteEmptyResponseSchema = withOpaqueDefinitions(
  objectSchema(
    {
      _embedded: objectSchema({}, [], sourceWriteOpaqueValueSchema, SOURCES_MAX_OPAQUE_PROPERTIES),
      _links: responseLinksSchema,
    },
    [],
    sourceWriteOpaqueValueSchema,
    SOURCES_MAX_OPAQUE_PROPERTIES,
  ),
);
export const sourceDeleteResponseSchema = sourcesWriteEmptyResponseSchema;
export const sourcesDeleteResponseSchema = sourcesWriteEmptyResponseSchema;
export const sourceDeleteByIdResponseSchema = sourcesWriteEmptyResponseSchema;
export const sourcesDeleteByIdResponseSchema = sourcesWriteEmptyResponseSchema;

const collectionResponse: RegistryResponseProjection = {
  mediaType: JSON_MEDIA_TYPE,
  schema: sourcesWriteResponseSchema,
};
const emptyResponse: RegistryResponseProjection = {
  mediaType: JSON_MEDIA_TYPE,
  schema: sourcesWriteEmptyResponseSchema,
};

export type SourcesWriteOperationDefinition = {
  readonly id: OperationId;
  readonly request: {
    readonly parameters: readonly RegistryParameter[];
    readonly body: RegistryRequestBody | null;
    readonly inputSchema: JsonSchema;
  };
  readonly response: RegistryResponseProjection;
};
export type SourceWriteOperationDefinition = SourcesWriteOperationDefinition;
export type SourcesMutationOperationDefinition = SourcesWriteOperationDefinition;
export type SourcesWriteResponseValidator = (value: unknown) => ValidationResult;
export type SourceWriteResponseValidator = SourcesWriteResponseValidator;
export type SourcesWriteWorkflowHandlers = Readonly<Record<string, CustomWorkflowHandler>>;
export type SourceWriteWorkflowHandlers = SourcesWriteWorkflowHandlers;
export type SourcesWriteHandlerOptions = { readonly maxBatchSize?: number };
export type SourceWriteHandlerOptions = SourcesWriteHandlerOptions;

const sourceIdParameter: RegistryParameter = {
  name: 'id',
  location: 'path',
  required: true,
  repeated: false,
  nullable: false,
  schema: positiveIdSchema,
};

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
  maxProperties: number,
): JsonSchema {
  const body = properties['body'];
  const definitions =
    typeof body !== 'boolean' && isRecord(body) && isRecord(body['$defs'])
      ? (body['$defs'] as Readonly<Record<string, JsonSchema>>)
      : undefined;
  const schema = objectSchema(properties, required, false, maxProperties);
  if (typeof schema === 'boolean') throw new TypeError('source input schema must be an object');
  return definitions === undefined ? schema : { $defs: definitions, ...schema };
}

function definitionsForOverlay(
  overlay: NormalizedOverlay,
): readonly SourcesWriteOperationDefinition[] {
  const expected = [
    sourceCreateId,
    sourcesUpdateId,
    sourcesUpdateByIdId,
    sourcesDeleteId,
    sourcesDeleteByIdId,
  ].sort();
  const actual = Object.keys(overlay.operations).sort();
  if (expected.length !== actual.length || expected.some((id, index) => id !== actual[index])) {
    throw new Error('sources-write overlay must contain exactly the operations');
  }
  for (const operationId of expected) {
    if (overlay.operations[operationId]?.rawBody !== false) {
      throw new Error(`sources-write overlay RAW_BODY projection is invalid: ${operationId}`);
    }
  }
  const createBody = overlay.operations[sourceCreateId]?.requestBodySchema;
  const updateBody = overlay.operations[sourcesUpdateId]?.requestBodySchema;
  const updateByIdBody = overlay.operations[sourcesUpdateByIdId]?.requestBodySchema;
  const deleteBody = overlay.operations[sourcesDeleteId]?.requestBodySchema;
  if (createBody === undefined || updateBody === undefined || updateByIdBody === undefined) {
    throw new Error('sources-write mutation body projections are incomplete');
  }
  if (deleteBody === undefined) throw new Error('sources-write delete body projection is missing');
  if (overlay.operations[sourcesDeleteByIdId]?.requestBodySchema !== undefined) {
    throw new Error('sources-write delete-by-id must remain bodyless');
  }
  return [
    {
      id: sourceCreateId,
      request: {
        parameters: [],
        body: jsonBody(createBody),
        inputSchema: inputSchema({ body: createBody }, ['body'], 1),
      },
      response: collectionResponse,
    },
    {
      id: sourcesUpdateId,
      request: {
        parameters: [],
        body: jsonBody(updateBody),
        inputSchema: inputSchema({ body: updateBody }, ['body'], 1),
      },
      response: collectionResponse,
    },
    {
      id: sourcesUpdateByIdId,
      request: {
        parameters: [sourceIdParameter],
        body: jsonBody(updateByIdBody),
        inputSchema: inputSchema({ body: updateByIdBody, id: positiveIdSchema }, ['body', 'id'], 2),
      },
      response: collectionResponse,
    },
    {
      id: sourcesDeleteId,
      request: {
        parameters: [],
        body: jsonBody(deleteBody),
        inputSchema: inputSchema({ body: deleteBody }, ['body'], 1),
      },
      response: emptyResponse,
    },
    {
      id: sourcesDeleteByIdId,
      request: {
        parameters: [sourceIdParameter],
        body: null,
        inputSchema: inputSchema({ id: positiveIdSchema }, ['id'], 1),
      },
      response: emptyResponse,
    },
  ];
}

export function normalizeSourcesWriteOverlay(
  input: unknown = sourcesWriteOverlayProjection,
): NormalizedOverlay {
  const normalized = normalizeOverlay(input, 't18f-sources-write');
  definitionsForOverlay(normalized);
  return normalized;
}

export const normalizeSourceWriteOverlay = normalizeSourcesWriteOverlay;
export const normalizeSourcesMutationOverlay = normalizeSourcesWriteOverlay;

const defaultOverlay = normalizeSourcesWriteOverlay();
const definitions = definitionsForOverlay(defaultOverlay);

function keyed<T extends { readonly id: string }>(
  items: readonly T[],
): Readonly<Record<string, T>> {
  const result: Record<string, T> = {};
  for (const item of items) result[item.id] = item;
  return Object.freeze(result);
}

export const sourcesWriteOperationDefinitions = keyed(definitions);
export const sourcesMutationOperationDefinitions = sourcesWriteOperationDefinitions;
export const sourceWriteOperationDefinitions = sourcesWriteOperationDefinitions;
export const sourceMutationOperationDefinitions = sourcesWriteOperationDefinitions;
export const sourcesOperationDefinitions = sourcesWriteOperationDefinitions;

export const sourcesWriteArgumentSchemas = Object.freeze(
  Object.fromEntries(
    definitions.map((definition) => [definition.id, definition.request.inputSchema]),
  ),
) as Readonly<Record<string, JsonSchema>>;
export const sourcesMutationArgumentSchemas = sourcesWriteArgumentSchemas;
export const sourceWriteArgumentSchemas = sourcesWriteArgumentSchemas;
export const sourceMutationArgumentSchemas = sourcesWriteArgumentSchemas;
export const sourcesArgumentSchemas = sourcesWriteArgumentSchemas;

export const sourcesWriteResponseValidators = Object.freeze(
  Object.fromEntries(
    definitions.map((definition) => [
      definition.id,
      (value: unknown) => validateJsonValue(value, definition.response.schema),
    ]),
  ),
) as Readonly<Record<string, SourcesWriteResponseValidator>>;
export const sourcesMutationResponseValidators = sourcesWriteResponseValidators;
export const sourceWriteResponseValidators = sourcesWriteResponseValidators;
export const sourceMutationResponseValidators = sourcesWriteResponseValidators;
export const sourcesResponseValidators = sourcesWriteResponseValidators;

export function sourcesWriteOperationDefinition(
  operationId: unknown,
): SourcesWriteOperationDefinition {
  const parsed = OperationIdSchema.safeParse(operationId);
  if (!parsed.success) throw new TypeError('sources-write operation ID is invalid');
  const definition = sourcesWriteOperationDefinitions[parsed.data];
  if (definition === undefined) {
    throw new TypeError(`sources-write operation is not defined: ${parsed.data}`);
  }
  return definition;
}

export const sourceWriteOperationDefinition = sourcesWriteOperationDefinition;
export const sourcesMutationOperationDefinition = sourcesWriteOperationDefinition;
export const sourceMutationOperationDefinition = sourcesWriteOperationDefinition;
export const sourcesOperationDefinition = sourcesWriteOperationDefinition;

function definitionPath(definition: SourcesWriteOperationDefinition): string {
  return operationIdentityFromId(definition.id).path;
}

function expectedRisk(operationId: OperationId): {
  readonly method: 'POST' | 'PATCH' | 'DELETE';
  readonly effect: 'create-or-action' | 'update' | 'delete-or-unlink';
  readonly level: 'high';
  readonly confirmation: 'required';
  readonly blastRadius: 'account';
  readonly externalEffect: 'account-configuration-change';
  readonly reversible: boolean;
} {
  if (operationId === sourceCreateId) {
    return {
      method: 'POST',
      effect: 'create-or-action',
      level: 'high',
      confirmation: 'required',
      blastRadius: 'account',
      externalEffect: 'account-configuration-change',
      reversible: true,
    };
  }
  if (operationId === sourcesUpdateId || operationId === sourcesUpdateByIdId) {
    return {
      method: 'PATCH',
      effect: 'update',
      level: 'high',
      confirmation: 'required',
      blastRadius: 'account',
      externalEffect: 'account-configuration-change',
      reversible: true,
    };
  }
  return {
    method: 'DELETE',
    effect: 'delete-or-unlink',
    level: 'high',
    confirmation: 'required',
    blastRadius: 'account',
    externalEffect: 'account-configuration-change',
    reversible: false,
  };
}

export function composeSourcesWriteOperation(
  operation: RegistryOperation,
  definition: SourcesWriteOperationDefinition,
): RegistryOperation {
  if (operation.metadata.id !== definition.id) {
    throw new Error(`sources-write operation definition does not match ${definition.id}`);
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
    operation.metadata.family !== 'sources' ||
    operation.metadata.method !== risk.method ||
    operation.metadata.path !== definitionPath(definition) ||
    operation.metadata.scope !== 'included' ||
    operation.metadata.availability !== 'documented' ||
    operation.metadata.risk.effect !== risk.effect ||
    operation.metadata.risk.level !== risk.level ||
    operation.metadata.risk.confirmation !== risk.confirmation ||
    operation.metadata.risk.blastRadius !== risk.blastRadius ||
    operation.metadata.risk.externalEffect !== risk.externalEffect ||
    operation.metadata.risk.reversible !== risk.reversible
  ) {
    throw new Error(`sources-write operation risk or path is not owned: ${definition.id}`);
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

export const composeSourceWriteOperation = composeSourcesWriteOperation;
export const composeSourcesMutationOperation = composeSourcesWriteOperation;

export function composeSourcesWriteRegistry(
  registry: Registry,
  overlayInput: unknown = sourcesWriteOverlayProjection,
): Registry {
  const overlay = normalizeSourcesWriteOverlay(overlayInput);
  const operations: Record<string, RegistryOperation> = { ...registry.operations };
  for (const definition of definitionsForOverlay(overlay)) {
    const operation = operations[definition.id];
    if (operation === undefined) {
      throw new Error(`sources-write operation is missing: ${definition.id}`);
    }
    operations[definition.id] = composeSourcesWriteOperation(operation, definition);
  }
  return { ...registry, operations };
}

export const composeSourceWriteRegistry = composeSourcesWriteRegistry;
export const composeSourcesMutationRegistry = composeSourcesWriteRegistry;
export const composeSourceMutationRegistry = composeSourcesWriteRegistry;
export const composeSourcesRegistry = composeSourcesWriteRegistry;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function assertArguments(value: unknown, schema: JsonSchema): Record<string, unknown> {
  if (!validateJsonValue(value, schema).success || !isRecord(value)) {
    throw new ExecutorValidationError('sources-write arguments are invalid');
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
    throw new ExecutorValidationError(`source ${name} must be a positive safe integer`);
  }
  return value;
}

function assertUniqueIds(body: readonly unknown[], label: string): readonly number[] {
  const ids = body.map((item) => {
    if (!isRecord(item)) throw new ExecutorValidationError(`${label} item is invalid`);
    return assertSafeId(item['id'], 'id');
  });
  if (new Set(ids).size !== ids.length) {
    throw new ExecutorValidationError(`${label} IDs must be unique`);
  }
  return ids;
}

function compilePath(
  definition: SourcesWriteOperationDefinition,
  args: Record<string, unknown>,
): string {
  let path = definitionPath(definition);
  for (const parameter of definition.request.parameters) {
    if (parameter.location !== 'path') continue;
    if (!Object.hasOwn(args, parameter.name) || args[parameter.name] === undefined) {
      throw new ExecutorValidationError(`source path parameter ${parameter.name} is missing`);
    }
    path = path.replaceAll(
      `{${parameter.name}}`,
      encodeURIComponent(String(assertSafeId(args[parameter.name], parameter.name))),
    );
  }
  if (path.includes('{') || path.includes('}')) {
    throw new ExecutorValidationError('source path is unresolved');
  }
  return path;
}

function serializeBody(value: unknown): string {
  try {
    const serialized = JSON.stringify(value);
    if (serialized === undefined) throw new Error('undefined');
    return serialized;
  } catch {
    throw new ExecutorValidationError('source request body cannot be serialized');
  }
}

export type SourceRequestIdCorrelation = {
  readonly requestId: string;
  readonly provided: boolean;
};
export type SourcesRequestIdCorrelation = SourceRequestIdCorrelation;
export type SourcesWriteBatchResponseCorrelation = {
  readonly kind: 'create' | 'update';
  readonly responseShape: 'collection';
  readonly count: number;
  readonly requestIds: readonly SourceRequestIdCorrelation[];
  readonly entityIds?: readonly number[];
};
export type SourcesWriteResponseCorrelation =
  | SourcesWriteBatchResponseCorrelation
  | {
      readonly kind: 'update-by-id';
      readonly responseShape: 'collection';
      readonly entityId: number;
      readonly requestId?: string;
    };
export type SourceWriteResponseCorrelation = SourcesWriteResponseCorrelation;
export type SourcesMutationResponseCorrelation = SourcesWriteResponseCorrelation;

function nextGeneratedRequestId(index: number, reserved: ReadonlySet<string>): string {
  let candidateIndex = index;
  let candidate = `${GENERATED_REQUEST_ID_PREFIX}${candidateIndex + 1}`;
  while (reserved.has(candidate)) {
    candidateIndex += 1;
    candidate = `${GENERATED_REQUEST_ID_PREFIX}${candidateIndex + 1}`;
  }
  return candidate;
}

function normalizeBatchArguments(
  definition: SourcesWriteOperationDefinition,
  value: unknown,
  inputSchema: JsonSchema,
): {
  readonly arguments: Record<string, unknown>;
  readonly correlation: SourcesWriteBatchResponseCorrelation;
} {
  const args = assertArguments(value, inputSchema);
  const body = args['body'];
  if (!Array.isArray(body)) throw new ExecutorValidationError('source batch body must be an array');
  const isUpdate = definition.id === sourcesUpdateId;
  const ids = isUpdate || definition.id === sourcesDeleteId ? assertUniqueIds(body, 'source') : [];
  const reserved = new Set<string>();
  for (const item of body) {
    if (!isRecord(item)) throw new ExecutorValidationError('source batch item is invalid');
    if (!Object.hasOwn(item, 'request_id')) continue;
    const requestId = item['request_id'];
    if (
      typeof requestId !== 'string' ||
      requestId.length === 0 ||
      requestId.length > SOURCES_MAX_REQUEST_ID_LENGTH ||
      reserved.has(requestId)
    ) {
      throw new ExecutorValidationError('source request_id values must be unique and valid');
    }
    reserved.add(requestId);
  }
  const seen = new Set<string>();
  const requestIds: SourceRequestIdCorrelation[] = [];
  const normalizedBody = body.map((item, index) => {
    if (!isRecord(item)) throw new ExecutorValidationError('source batch item is invalid');
    const provided = Object.hasOwn(item, 'request_id');
    const requestId = provided
      ? item['request_id']
      : nextGeneratedRequestId(index, new Set([...seen, ...reserved]));
    if (
      typeof requestId !== 'string' ||
      requestId.length === 0 ||
      requestId.length > SOURCES_MAX_REQUEST_ID_LENGTH ||
      seen.has(requestId)
    ) {
      throw new ExecutorValidationError('source request_id values must be unique and valid');
    }
    seen.add(requestId);
    requestIds.push({ requestId, provided });
    return provided ? item : { ...item, request_id: requestId };
  });
  return {
    arguments: { ...args, body: normalizedBody },
    correlation: {
      kind: isUpdate ? 'update' : 'create',
      responseShape: 'collection',
      count: normalizedBody.length,
      requestIds,
      ...(isUpdate ? { entityIds: ids } : {}),
    },
  };
}

function effectiveDefinition(
  definition: SourcesWriteOperationDefinition,
  composedOperation: RegistryOperation | undefined,
): SourcesWriteOperationDefinition {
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
  definition: SourcesWriteOperationDefinition,
  value: unknown,
): {
  readonly arguments: Record<string, unknown>;
  readonly correlation?: SourcesWriteResponseCorrelation;
} {
  const inputSchema = definition.request.inputSchema;
  if (definition.id === sourceCreateId || definition.id === sourcesUpdateId) {
    return normalizeBatchArguments(definition, value, inputSchema);
  }
  const args = assertArguments(value, inputSchema);
  if (definition.id === sourcesUpdateByIdId) {
    const body = args['body'];
    const requestId =
      isRecord(body) && typeof body['request_id'] === 'string' ? body['request_id'] : undefined;
    return {
      arguments: args,
      correlation: {
        kind: 'update-by-id',
        responseShape: 'collection',
        entityId: assertSafeId(args['id'], 'id'),
        ...(requestId === undefined ? {} : { requestId }),
      },
    };
  }
  if (definition.id === sourcesDeleteId) {
    const body = args['body'];
    if (!Array.isArray(body))
      throw new ExecutorValidationError('source delete body must be an array');
    assertUniqueIds(body, 'source delete');
  }
  if (definition.id === sourcesDeleteByIdId) assertSafeId(args['id'], 'id');
  return { arguments: args };
}

export function correlateSourcesCreateArguments(
  argumentsValue: unknown,
  inputSchema: JsonSchema = sourcesWriteOperationDefinitions[sourceCreateId]!.request.inputSchema,
): {
  readonly arguments: Record<string, unknown>;
  readonly correlation: SourcesWriteBatchResponseCorrelation;
} {
  return normalizeBatchArguments(
    sourcesWriteOperationDefinitions[sourceCreateId]!,
    argumentsValue,
    inputSchema,
  );
}

export const correlateSourceCreateArguments = correlateSourcesCreateArguments;

export function correlateSourcesUpdateArguments(
  argumentsValue: unknown,
  inputSchema: JsonSchema = sourcesWriteOperationDefinitions[sourcesUpdateId]!.request.inputSchema,
): {
  readonly arguments: Record<string, unknown>;
  readonly correlation: SourcesWriteBatchResponseCorrelation;
} {
  return normalizeBatchArguments(
    sourcesWriteOperationDefinitions[sourcesUpdateId]!,
    argumentsValue,
    inputSchema,
  );
}

export const correlateSourceUpdateArguments = correlateSourcesUpdateArguments;

export function compileSourcesWriteRequest(
  operationId: unknown,
  argumentsValue: unknown,
  accountId: AccountId,
  signal: AbortSignal,
  composedOperation?: RegistryOperation,
): TransportRequest {
  const baseDefinition = sourcesWriteOperationDefinition(operationId);
  const definition = effectiveDefinition(baseDefinition, composedOperation);
  const normalized = normalizedMutationArguments(definition, argumentsValue);
  const identity = operationIdentityFromId(definition.id);
  const requestBody = definition.request.body;
  if (identity.method !== 'POST' && identity.method !== 'PATCH' && identity.method !== 'DELETE') {
    throw new ExecutorValidationError('sources-write operation method is not callable');
  }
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

export const compileSourceWriteRequest = compileSourcesWriteRequest;
export const compileSourcesMutationRequest = compileSourcesWriteRequest;
export const compileSourceMutationRequest = compileSourcesWriteRequest;
export const compileSourcesRequest = compileSourcesWriteRequest;

function jsonMediaType(mediaType: string | null | undefined): boolean {
  if (mediaType === null || mediaType === undefined) return false;
  return mediaType.toLowerCase().split(';', 1)[0]?.trim() === JSON_MEDIA_TYPE;
}

function responseError(response: BoundedHttpResponse): NormalizedError | undefined {
  if (response.status === 200) return undefined;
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
      response.status === 403 ? 'upstream-rights' : 'upstream-authentication',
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
  if (response.status >= 500 && response.status <= 599) {
    return executorError(
      ERROR_CODES.UNKNOWN_OUTCOME,
      'after-reconciliation',
      response.status,
      'upstream-ambiguous-status',
    );
  }
  if (response.status >= 200 && response.status < 300) {
    return executorError(
      ERROR_CODES.UNKNOWN_OUTCOME,
      'after-reconciliation',
      response.status,
      'response-status-invalid',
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

function responseSources(value: unknown): readonly Record<string, unknown>[] {
  if (!isRecord(value)) return [];
  const embedded = value['_embedded'];
  if (!isRecord(embedded) || !Array.isArray(embedded['sources'])) return [];
  return embedded['sources'].filter(isRecord);
}

function assertPositiveResponseId(value: unknown): number {
  if (
    typeof value !== 'number' ||
    !Number.isSafeInteger(value) ||
    value < 1 ||
    value > MAX_SAFE_ID
  ) {
    throw new Error('source response ID is invalid');
  }
  return value;
}

function assertExactSet<T>(actual: readonly T[], expected: readonly T[], label: string): void {
  if (new Set(expected).size !== expected.length) {
    throw new Error(`${label} expected values are not unique`);
  }
  if (new Set(actual).size !== actual.length) {
    throw new Error(`${label} response values are not unique`);
  }
  const expectedSet = new Set(expected);
  if (actual.length !== expected.length || actual.some((value) => !expectedSet.has(value))) {
    throw new Error(`${label} do not match the request`);
  }
}

function assertBatchResponseCorrelation(
  value: unknown,
  correlation: SourcesWriteBatchResponseCorrelation,
): void {
  if (correlation.responseShape !== 'collection')
    throw new Error('source response shape is invalid');
  const items = responseSources(value);
  if (items.length !== correlation.count || correlation.requestIds.length !== correlation.count) {
    throw new Error('source response item count does not match the submitted batch');
  }
  const responseIds = items.map((item) => assertPositiveResponseId(item['id']));
  if (correlation.kind === 'update') {
    if (correlation.entityIds === undefined || correlation.entityIds.length !== correlation.count) {
      throw new Error('source update correlation targets are incomplete');
    }
    assertExactSet(responseIds, correlation.entityIds, 'source response IDs');
  } else if (new Set(responseIds).size !== responseIds.length) {
    throw new Error('source response IDs are not unique');
  }
  const responseRequestIds = items.map((item) => item['request_id']);
  if (
    responseRequestIds.some(
      (requestId) =>
        typeof requestId !== 'string' ||
        requestId.length === 0 ||
        requestId.length > SOURCES_MAX_REQUEST_ID_LENGTH,
    )
  ) {
    throw new Error('source response request ID is missing');
  }
  const actualRequestIds = responseRequestIds as readonly string[];
  const expectedRequestIds = correlation.requestIds.map(({ requestId }) => requestId);
  assertExactSet(actualRequestIds, expectedRequestIds, 'source response request IDs');
  if (correlation.kind === 'update') {
    const expectedPairs = correlation.entityIds!.map(
      (id, index) => `${id}\u0000${expectedRequestIds[index] ?? ''}`,
    );
    const actualPairs = responseIds.map(
      (id, index) => `${id}\u0000${actualRequestIds[index] ?? ''}`,
    );
    assertExactSet(actualPairs, expectedPairs, 'source response correlations');
  }
}

function assertUpdateByIdResponseCorrelation(
  value: unknown,
  correlation: Extract<SourcesWriteResponseCorrelation, { readonly kind: 'update-by-id' }>,
): void {
  const items = responseSources(value);
  if (items.length !== 1) throw new Error('source update-by-id response count is invalid');
  if (assertPositiveResponseId(items[0]?.['id']) !== correlation.entityId) {
    throw new Error('source response ID does not match the submitted target');
  }
  if (correlation.requestId !== undefined && items[0]?.['request_id'] !== correlation.requestId) {
    throw new Error('source response request ID does not match the submitted target');
  }
}

function assertResponseCorrelation(
  operationId: OperationId,
  value: unknown,
  correlation: SourcesWriteResponseCorrelation | undefined,
): void {
  if (correlation === undefined) return;
  if (correlation.kind === 'update-by-id') {
    assertUpdateByIdResponseCorrelation(value, correlation);
    return;
  }
  if (
    (correlation.kind === 'create' && operationId !== sourceCreateId) ||
    (correlation.kind === 'update' && operationId !== sourcesUpdateId)
  ) {
    throw new Error('source response correlation operation is invalid');
  }
  assertBatchResponseCorrelation(value, correlation);
}

export function parseSourcesWriteResponse(
  operationId: unknown,
  response: BoundedHttpResponse,
  correlation?: SourcesWriteResponseCorrelation,
): ResultEnvelope {
  const definition = sourcesWriteOperationDefinition(operationId);
  const identity = operationIdentityFromId(definition.id);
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
  const validator = sourcesWriteResponseValidators[definition.id];
  if (validator === undefined || !validator(value).success) {
    return invalidMutationResponse(definition.id, response, 'response-schema-invalid');
  }
  if (identity.method !== 'DELETE') {
    try {
      assertResponseCorrelation(definition.id, value, correlation);
    } catch {
      return invalidMutationResponse(definition.id, response, 'response-correlation-invalid');
    }
  }
  const parsed = JsonValueSchema.safeParse(value);
  if (!parsed.success)
    return invalidMutationResponse(definition.id, response, 'response-value-invalid');
  return successResult(definition.id, parsed.data);
}

export const parseSourceWriteResponse = parseSourcesWriteResponse;
export const parseSourcesMutationResponse = parseSourcesWriteResponse;
export const parseSourceMutationResponse = parseSourcesWriteResponse;
export const parseSourcesResponse = parseSourcesWriteResponse;

function transportMutationFailure(error: unknown): NormalizedError {
  const rawStatus =
    error instanceof Error ? (error as Error & { status?: unknown }).status : undefined;
  const status =
    typeof rawStatus === 'number' && rawStatus >= 0 && rawStatus <= 599 ? rawStatus : undefined;
  const reason =
    status === 408
      ? 'upstream-timeout'
      : status !== undefined && status >= 500
        ? 'upstream-ambiguous-status'
        : 'mutation-dispatch-failure';
  return executorError(ERROR_CODES.UNKNOWN_OUTCOME, 'after-reconciliation', status, reason);
}

function validatedMaxBatchSize(options: SourcesWriteHandlerOptions | undefined): number {
  const maximum = options?.maxBatchSize ?? DEFAULT_SOURCES_BATCH_MAX;
  if (!Number.isSafeInteger(maximum) || maximum < 1 || maximum > PROJECT_SOURCES_BATCH_MAX) {
    throw new TypeError(
      `sources-write batch max must be between 1 and ${PROJECT_SOURCES_BATCH_MAX}`,
    );
  }
  return maximum;
}

export function createSourcesWriteWorkflowHandlers(
  transport: ExecutorTransport,
  options?: SourcesWriteHandlerOptions,
  composedRegistry?: Registry,
): SourcesWriteWorkflowHandlers {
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
      const normalized = normalizedMutationArguments(definition, argumentsValue);
      const body = normalized.arguments['body'];
      if (Array.isArray(body) && body.length > maximum) {
        throw new ExecutorValidationError(
          `sources-write batch contains more than ${maximum} items`,
        );
      }
      const request = compileSourcesWriteRequest(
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
          result: parseSourcesWriteResponse(baseDefinition.id, response, normalized.correlation),
          dispatched: true,
        };
      } catch (error) {
        if (!dispatched) throw error;
        return {
          result: errorResult(baseDefinition.id, transportMutationFailure(error)),
          dispatched: true,
        };
      }
    };
  }
  return Object.freeze(handlers);
}

export const createSourceWriteWorkflowHandlers = createSourcesWriteWorkflowHandlers;
export const createSourcesMutationWorkflowHandlers = createSourcesWriteWorkflowHandlers;
export const createSourceMutationWorkflowHandlers = createSourcesWriteWorkflowHandlers;
export const createSourcesWorkflowHandlers = createSourcesWriteWorkflowHandlers;

function trustedBodyMutationFieldPaths(argumentsValue: unknown): readonly string[] {
  return normalizeMutatedFieldPaths(
    collectBodyMutatedFieldPaths(argumentsValue).filter(
      (path) => path !== '/body/id' && path !== '/body/request_id',
    ),
  );
}

export function extractSourcesWriteMutationFieldPaths(
  argumentsValue: unknown,
  operation: RegistryOperation,
): readonly string[] {
  const operationId = operation.metadata.id;
  if (operationId === sourcesDeleteId || operationId === sourcesDeleteByIdId) {
    return normalizeMutatedFieldPaths([SOURCES_DELETE_ACTION_FIELD_PATH]);
  }
  return trustedBodyMutationFieldPaths(argumentsValue);
}

export const extractSourceWriteMutationFieldPaths = extractSourcesWriteMutationFieldPaths;
export const extractSourcesMutationFieldPaths = extractSourcesWriteMutationFieldPaths;

export const sourcesWriteMutationFieldExtractors: Readonly<Record<string, MutationFieldExtractor>> =
  Object.freeze({
    [sourceCreateId]: extractSourcesWriteMutationFieldPaths,
    [sourcesUpdateId]: extractSourcesWriteMutationFieldPaths,
    [sourcesUpdateByIdId]: extractSourcesWriteMutationFieldPaths,
    [sourcesDeleteId]: extractSourcesWriteMutationFieldPaths,
    [sourcesDeleteByIdId]: extractSourcesWriteMutationFieldPaths,
  });
export const sourceWriteMutationFieldExtractors = sourcesWriteMutationFieldExtractors;
export const sourcesMutationFieldExtractors = sourcesWriteMutationFieldExtractors;
export const sourceMutationFieldExtractors = sourcesWriteMutationFieldExtractors;
export const mutationFieldExtractors: MutationFieldExtractors = sourcesWriteMutationFieldExtractors;

export type SourcesWriteComposition = {
  readonly registry: Registry;
  readonly customWorkflowHandlers: SourcesWriteWorkflowHandlers;
  readonly mutationFieldExtractors: MutationFieldExtractors;
};
export type SourceWriteComposition = SourcesWriteComposition;
export type SourcesMutationComposition = SourcesWriteComposition;

export function composeSourcesWrite(
  registry: Registry,
  transport: ExecutorTransport,
  options?: SourcesWriteHandlerOptions,
  overlayInput: unknown = sourcesWriteOverlayProjection,
): SourcesWriteComposition {
  const composedRegistry = composeSourcesWriteRegistry(registry, overlayInput);
  return Object.freeze({
    registry: composedRegistry,
    customWorkflowHandlers: createSourcesWriteWorkflowHandlers(
      transport,
      options,
      composedRegistry,
    ),
    mutationFieldExtractors: sourcesWriteMutationFieldExtractors,
  });
}

export const composeSourceWrite = composeSourcesWrite;
export const composeSourcesMutation = composeSourcesWrite;
export const composeSourceMutation = composeSourcesWrite;
export const composeSourcesWriteOperations = composeSourcesWrite;
export const composeSourcesMutationOperations = composeSourcesWrite;
export const sourcesWriteOverlay = sourcesWriteOverlayProjection;
export const sourcesMutationOverlay = sourcesWriteOverlayProjection;
export const sourceWriteOverlay = sourcesWriteOverlayProjection;
