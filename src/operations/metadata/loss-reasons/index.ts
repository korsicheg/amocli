import {
  OperationIdSchema,
  RetryPolicySchema,
  operationIdentityFromId,
  type OperationId,
  type RetryPolicy,
} from '../../../contracts/index.js';
import type { AccountId } from '../../../contracts/account.js';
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
  transportResultError,
} from '../../../executor/errors.js';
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
  LOSS_REASONS_BATCH_MAX,
  LOSS_REASONS_COLLECTION_MAX,
  LOSS_REASONS_MAX_REQUEST_ID_LENGTH,
  lossReasonAddBodySchema,
  lossReasonIdSchema,
  lossReasonNameSchema,
  lossReasonSortSchema,
  lossReasonUpdateBodySchema,
  lossReasonUpdateOneBodySchema,
  lossReasonsAddId,
  lossReasonsDeleteOneId,
  lossReasonsGetId,
  lossReasonsGetOneId,
  lossReasonsOverlayProjection,
  lossReasonsUpdateId,
  lossReasonsUpdateOneId,
} from './overlay.js';

export {
  LOSS_REASONS_BATCH_MAX,
  LOSS_REASONS_COLLECTION_MAX,
  LOSS_REASONS_MAX_REQUEST_ID_LENGTH,
  LOSS_REASONS_MAX_STRING_LENGTH,
  LOSS_REASONS_PATH,
  LossReasons_add,
  LossReasons_deleteOne,
  LossReasons_get,
  LossReasons_getOne,
  LossReasons_update,
  LossReasons_updateOne,
  lossReasonAddBodySchema,
  lossReasonAddItemSchema,
  lossReasonAddId,
  lossReasonCreateBodySchema,
  lossReasonCreateItemSchema,
  lossReasonDeleteOneId,
  lossReasonGetId,
  lossReasonGetOneId,
  lossReasonIdSchema,
  lossReasonNameSchema,
  lossReasonRequestIdSchema,
  lossReasonSortSchema,
  lossReasonUpdateBodySchema,
  lossReasonUpdateItemSchema,
  lossReasonUpdateOneBodySchema,
  lossReasonUpdateId,
  lossReasonUpdateOneId,
  lossReasonsAddId,
  lossReasonsCreateId,
  lossReasonsDeleteOneId,
  lossReasonsGetId,
  lossReasonsGetOneId,
  lossReasonsOperationIds,
  lossReasonsOverlayOperations,
  lossReasonsOverlayProjection,
  lossReasonsUpdateId,
  lossReasonsUpdateOneId,
} from './overlay.js';

const JSON_MEDIA_TYPE = 'application/json';
const HAL_JSON_MEDIA_TYPE = 'application/hal+json';
const GENERATED_REQUEST_ID_PREFIX = 'amocli-t14e-';
const MAX_SAFE_ID = Number.MAX_SAFE_INTEGER;

const responseRequestIdSchema: JsonSchema = {
  type: 'string',
  minLength: 1,
  maxLength: LOSS_REASONS_MAX_REQUEST_ID_LENGTH,
};
const responseLinksSchema: JsonSchema = {
  type: 'object',
  maxProperties: 64,
  additionalProperties: true,
};
const responseTimestampSchema: JsonSchema = {
  type: 'integer',
  format: 'int64',
  minimum: 0,
  maximum: MAX_SAFE_ID,
};

function objectSchema(
  properties: Readonly<Record<string, JsonSchema>>,
  required: readonly string[] = [],
  additionalProperties = false,
): JsonSchema {
  return { type: 'object', properties, required, additionalProperties };
}

function arraySchema(
  item: JsonSchema,
  minItems = 0,
  maxItems = LOSS_REASONS_COLLECTION_MAX,
): JsonSchema {
  return { type: 'array', items: item, minItems, maxItems };
}

function nullable(schema: JsonSchema): JsonSchema {
  return { anyOf: [schema, { type: 'null' }] };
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
  return objectSchema(properties, required);
}

function response(schema: JsonSchema, mediaType = JSON_MEDIA_TYPE): RegistryResponseProjection {
  return { mediaType, schema };
}

const pageSchema: JsonSchema = {
  type: 'integer',
  format: 'int32',
  minimum: 1,
  maximum: 2_147_483_647,
};

const lossReasonResponseProperties: Readonly<Record<string, JsonSchema>> = {
  created_at: responseTimestampSchema,
  id: lossReasonIdSchema,
  is_editable: { type: 'boolean' },
  name: lossReasonNameSchema,
  sort: lossReasonSortSchema,
  updated_at: responseTimestampSchema,
};
const lossReasonResponseItemSchema = objectSchema(lossReasonResponseProperties, ['id', 'name']);
const lossReasonMutationItemSchema = objectSchema(
  { ...lossReasonResponseProperties, request_id: responseRequestIdSchema },
  ['id'],
);
const lossReasonEntityResponseSchema = objectSchema(
  { ...lossReasonResponseProperties, _links: responseLinksSchema },
  ['id', 'name'],
);
const lossReasonMutationEntityResponseSchema = objectSchema(
  {
    ...lossReasonResponseProperties,
    _links: responseLinksSchema,
    request_id: responseRequestIdSchema,
  },
  ['id'],
);
const lossReasonCollectionResponseSchema = objectSchema(
  {
    _embedded: objectSchema(
      { loss_reasons: arraySchema(lossReasonResponseItemSchema) },
      ['loss_reasons'],
      true,
    ),
    _links: responseLinksSchema,
    _page: nullable(pageSchema),
  },
  ['_embedded'],
  true,
);
const lossReasonMutationResponseSchema = objectSchema(
  {
    _embedded: objectSchema(
      { loss_reasons: arraySchema(lossReasonMutationItemSchema, 1, LOSS_REASONS_BATCH_MAX) },
      ['loss_reasons'],
      true,
    ),
    _links: responseLinksSchema,
  },
  ['_embedded'],
  true,
);
const emptyResponseSchema = objectSchema({}, [], true);

export const lossReasonResponseSchema = lossReasonResponseItemSchema;
export const lossReasonsResponseSchema = lossReasonCollectionResponseSchema;
export const lossReasonListResponseSchema = lossReasonCollectionResponseSchema;
export const lossReasonMutationResponseSchemaProjection = lossReasonMutationResponseSchema;
export const lossReasonEntityResponseProjection = lossReasonEntityResponseSchema;
export const lossReasonMutationEntityResponseProjection = lossReasonMutationEntityResponseSchema;
export const lossReasonsGetResponseSchema = lossReasonListResponseSchema;
export const lossReasonsGetOneResponseSchema = lossReasonEntityResponseSchema;
export const lossReasonsUpdateResponseSchema = lossReasonMutationResponseSchema;
export const lossReasonsUpdateOneResponseSchema = lossReasonMutationEntityResponseSchema;
export const lossReasonsAddResponseSchema = lossReasonMutationResponseSchema;
export const lossReasonsDeleteOneResponseSchema = emptyResponseSchema;

export type LossReasonOperationDefinition = {
  readonly id: OperationId;
  readonly request: {
    readonly parameters: readonly RegistryParameter[];
    readonly body: RegistryRequestBody | null;
    readonly inputSchema: JsonSchema;
  };
  readonly response: RegistryResponseProjection;
};
export type LossReasonsOperationDefinition = LossReasonOperationDefinition;
export type LossReasonResponseValidator = (value: unknown) => ValidationResult;
export type LossReasonWorkflowHandlers = Readonly<Record<string, CustomWorkflowHandler>>;
export type LossReasonsWorkflowHandlers = LossReasonWorkflowHandlers;
export type LossReasonHandlerOptions = Record<never, never>;
export type LossReasonsHandlerOptions = LossReasonHandlerOptions;

const limitSchema: JsonSchema = {
  type: 'integer',
  format: 'int32',
  minimum: 1,
  maximum: LOSS_REASONS_COLLECTION_MAX,
};
export const lossReasonPageSchema = pageSchema;
export const lossReasonsPageSchema = pageSchema;
export const lossReasonLimitSchema = limitSchema;
export const lossReasonsLimitSchema = limitSchema;
const pathIdParameter: RegistryParameter = {
  name: 'id',
  location: 'path',
  required: true,
  repeated: false,
  nullable: false,
  schema: lossReasonIdSchema,
};
const collectionParameters: readonly RegistryParameter[] = [
  {
    name: 'page',
    location: 'query',
    required: false,
    repeated: false,
    nullable: false,
    schema: pageSchema,
  },
  {
    name: 'limit',
    location: 'query',
    required: false,
    repeated: false,
    nullable: false,
    schema: limitSchema,
  },
];

const definitions: readonly LossReasonOperationDefinition[] = [
  {
    id: lossReasonsGetId,
    request: {
      parameters: collectionParameters,
      body: null,
      inputSchema: inputSchema({ limit: limitSchema, page: pageSchema }),
    },
    response: response(lossReasonListResponseSchema, HAL_JSON_MEDIA_TYPE),
  },
  {
    id: lossReasonsGetOneId,
    request: {
      parameters: [pathIdParameter],
      body: null,
      inputSchema: inputSchema({ id: lossReasonIdSchema }, ['id']),
    },
    response: response(lossReasonEntityResponseSchema, HAL_JSON_MEDIA_TYPE),
  },
  {
    id: lossReasonsUpdateId,
    request: {
      parameters: [],
      body: jsonBody(lossReasonUpdateBodySchema),
      inputSchema: inputSchema({ body: lossReasonUpdateBodySchema }, ['body']),
    },
    response: response(lossReasonMutationResponseSchema),
  },
  {
    id: lossReasonsUpdateOneId,
    request: {
      parameters: [pathIdParameter],
      body: jsonBody(lossReasonUpdateOneBodySchema),
      inputSchema: inputSchema({ body: lossReasonUpdateOneBodySchema, id: lossReasonIdSchema }, [
        'body',
        'id',
      ]),
    },
    response: response(lossReasonMutationEntityResponseSchema),
  },
  {
    id: lossReasonsAddId,
    request: {
      parameters: [],
      body: jsonBody(lossReasonAddBodySchema),
      inputSchema: inputSchema({ body: lossReasonAddBodySchema }, ['body']),
    },
    response: response(lossReasonMutationResponseSchema),
  },
  {
    id: lossReasonsDeleteOneId,
    request: {
      parameters: [pathIdParameter],
      body: null,
      inputSchema: inputSchema({ id: lossReasonIdSchema }, ['id']),
    },
    response: response(emptyResponseSchema),
  },
];

function keyed<T extends { readonly id: string }>(
  items: readonly T[],
): Readonly<Record<string, T>> {
  const result: Record<string, T> = {};
  for (const item of items) result[item.id] = item;
  return Object.freeze(result);
}

function bodySchema(overlay: NormalizedOverlay, operationId: OperationId): JsonSchema {
  const schema = overlay.operations[operationId]?.requestBodySchema;
  if (schema === undefined)
    throw new Error(`loss-reasons overlay request body schema is missing: ${operationId}`);
  return schema;
}

function definitionsForOverlay(
  overlay: NormalizedOverlay,
): readonly LossReasonOperationDefinition[] {
  const expected = [
    lossReasonsGetId,
    lossReasonsGetOneId,
    lossReasonsUpdateId,
    lossReasonsUpdateOneId,
    lossReasonsAddId,
    lossReasonsDeleteOneId,
  ].sort();
  const actual = Object.keys(overlay.operations).sort();
  if (expected.length !== actual.length || expected.some((id, index) => id !== actual[index])) {
    throw new Error('loss-reasons overlay must contain exactly the six operations');
  }
  for (const operationId of expected) {
    if (overlay.operations[operationId]?.rawBody !== false) {
      throw new Error(`loss-reasons overlay RAW_BODY projection is invalid: ${operationId}`);
    }
  }
  if (overlay.operations[lossReasonsDeleteOneId]?.requestBodySchema !== undefined) {
    throw new Error('loss-reasons deletion must remain bodyless');
  }
  return [
    {
      ...definitions[0]!,
      request: { ...definitions[0]!.request, parameters: collectionParameters },
    },
    definitions[1]!,
    {
      ...definitions[2]!,
      request: {
        ...definitions[2]!.request,
        body: jsonBody(bodySchema(overlay, lossReasonsUpdateId)),
        inputSchema: inputSchema({ body: bodySchema(overlay, lossReasonsUpdateId) }, ['body']),
      },
    },
    {
      ...definitions[3]!,
      request: {
        ...definitions[3]!.request,
        body: jsonBody(bodySchema(overlay, lossReasonsUpdateOneId)),
        inputSchema: inputSchema(
          { body: bodySchema(overlay, lossReasonsUpdateOneId), id: lossReasonIdSchema },
          ['body', 'id'],
        ),
      },
    },
    {
      ...definitions[4]!,
      request: {
        ...definitions[4]!.request,
        body: jsonBody(bodySchema(overlay, lossReasonsAddId)),
        inputSchema: inputSchema({ body: bodySchema(overlay, lossReasonsAddId) }, ['body']),
      },
    },
    definitions[5]!,
  ];
}

export function normalizeLossReasonsOverlay(
  input: unknown = lossReasonsOverlayProjection,
): NormalizedOverlay {
  const normalized = normalizeOverlay(input, 't14e-loss-reasons');
  definitionsForOverlay(normalized);
  return normalized;
}

export const normalizeLossReasonOverlay = normalizeLossReasonsOverlay;

const defaultOverlay = normalizeLossReasonsOverlay();
const effectiveDefinitions = definitionsForOverlay(defaultOverlay);

export const lossReasonOperationDefinitions = keyed(effectiveDefinitions);
export const lossReasonsOperationDefinitions = lossReasonOperationDefinitions;
export const lossReasonGetOperationId = lossReasonsGetId;
export const lossReasonGetOneOperationId = lossReasonsGetOneId;
export const lossReasonUpdateOperationId = lossReasonsUpdateId;
export const lossReasonUpdateOneOperationId = lossReasonsUpdateOneId;
export const lossReasonAddOperationId = lossReasonsAddId;
export const lossReasonDeleteOneOperationId = lossReasonsDeleteOneId;
export const lossReasonsGetOperationId = lossReasonsGetId;
export const lossReasonsGetOneOperationId = lossReasonsGetOneId;
export const lossReasonsUpdateOperationId = lossReasonsUpdateId;
export const lossReasonsUpdateOneOperationId = lossReasonsUpdateOneId;
export const lossReasonsAddOperationId = lossReasonsAddId;
export const lossReasonsDeleteOneOperationId = lossReasonsDeleteOneId;
export const lossReasonMutationOperationDefinitions = lossReasonOperationDefinitions;
export const lossReasonsMutationOperationDefinitions = lossReasonsOperationDefinitions;

export const lossReasonArgumentSchemas = Object.freeze(
  Object.fromEntries(
    effectiveDefinitions.map((definition) => [definition.id, definition.request.inputSchema]),
  ),
) as Readonly<Record<string, JsonSchema>>;
export const lossReasonsArgumentSchemas = lossReasonArgumentSchemas;

export const lossReasonResponseValidators = Object.freeze(
  Object.fromEntries(
    effectiveDefinitions.map((definition) => [
      definition.id,
      (value: unknown) => validateJsonValue(value, definition.response.schema),
    ]),
  ),
) as Readonly<Record<string, LossReasonResponseValidator>>;
export const lossReasonsResponseValidators = lossReasonResponseValidators;

export function lossReasonOperationDefinition(operationId: unknown): LossReasonOperationDefinition {
  const parsed = OperationIdSchema.safeParse(operationId);
  if (!parsed.success) throw new TypeError('loss-reasons operation ID is invalid');
  const definition = lossReasonOperationDefinitions[parsed.data];
  if (definition === undefined) {
    throw new TypeError(`loss-reasons operation is not defined: ${parsed.data}`);
  }
  return definition;
}

export const lossReasonsOperationDefinition = lossReasonOperationDefinition;

function expectedRisk(operationId: OperationId): {
  readonly method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  readonly effect: 'read' | 'create-or-action' | 'update' | 'delete-or-unlink';
  readonly confirmation: 'never' | 'conditional' | 'required';
  readonly level: 'low' | 'medium' | 'high';
  readonly reversible: boolean;
  readonly blastRadius: 'single' | 'batch-or-account';
  readonly externalEffect: 'none' | 'internal-crm-change';
} {
  if (operationId === lossReasonsDeleteOneId) {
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
  if (operationId === lossReasonsGetId || operationId === lossReasonsGetOneId) {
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
  if (operationId === lossReasonsAddId) {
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
    blastRadius: operationId === lossReasonsUpdateId ? 'batch-or-account' : 'single',
    externalEffect: 'internal-crm-change',
  };
}

export function composeLossReasonOperation(
  operation: RegistryOperation,
  definition: LossReasonOperationDefinition,
): RegistryOperation {
  if (operation.metadata.id !== definition.id) {
    throw new Error(`loss-reasons operation definition does not match ${definition.id}`);
  }
  const identity = operationIdentityFromId(definition.id);
  const risk = expectedRisk(definition.id);
  if (
    identity.product !== 'amocrm' ||
    identity.service !== 'crm' ||
    identity.method !== risk.method ||
    operation.metadata.family !== 'loss-reasons' ||
    operation.metadata.path !== identity.path ||
    operation.metadata.method !== risk.method ||
    operation.metadata.risk.effect !== risk.effect ||
    operation.metadata.risk.confirmation !== risk.confirmation ||
    operation.metadata.risk.level !== risk.level ||
    operation.metadata.risk.reversible !== risk.reversible ||
    operation.metadata.risk.blastRadius !== risk.blastRadius ||
    operation.metadata.risk.externalEffect !== risk.externalEffect
  ) {
    throw new Error(`loss-reasons operation risk or path is not owned: ${definition.id}`);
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

export const composeLossReasonsOperation = composeLossReasonOperation;

export function composeLossReasonsRegistry(
  registry: Registry,
  overlayInput: unknown = lossReasonsOverlayProjection,
): Registry {
  const overlay = normalizeLossReasonsOverlay(overlayInput);
  const operations: Record<string, RegistryOperation> = { ...registry.operations };
  for (const definition of definitionsForOverlay(overlay)) {
    const operation = operations[definition.id];
    if (operation === undefined)
      throw new Error(`loss-reasons operation is missing: ${definition.id}`);
    operations[definition.id] = composeLossReasonOperation(operation, definition);
  }
  return { ...registry, operations };
}

export const composeLossReasonRegistry = composeLossReasonsRegistry;

export const LOSS_REASONS_DELETE_ACTION_FIELD_PATH = '/action';
export const LOSS_REASON_DELETE_ACTION_FIELD_PATH = LOSS_REASONS_DELETE_ACTION_FIELD_PATH;
export const lossReasonsMutationFieldExtractors: Readonly<Record<string, MutationFieldExtractor>> =
  Object.freeze({
    [lossReasonsUpdateId]: collectBodyMutatedFieldPaths,
    [lossReasonsUpdateOneId]: collectBodyMutatedFieldPaths,
    [lossReasonsAddId]: collectBodyMutatedFieldPaths,
    [lossReasonsDeleteOneId]: () =>
      normalizeMutatedFieldPaths([LOSS_REASONS_DELETE_ACTION_FIELD_PATH]),
  });
export const lossReasonMutationFieldExtractors = lossReasonsMutationFieldExtractors;
export const mutationFieldExtractors: MutationFieldExtractors = lossReasonsMutationFieldExtractors;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function assertArguments(value: unknown, schema: JsonSchema): Record<string, unknown> {
  if (!validateJsonValue(value, schema).success || !isRecord(value)) {
    throw new TypeError('loss-reasons arguments are invalid');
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
    throw new TypeError(`loss-reasons ${name} must be a positive safe integer`);
  }
  return value;
}

function compilePath(
  definition: LossReasonOperationDefinition,
  args: Record<string, unknown>,
): string {
  let path = operationIdentityFromId(definition.id).path;
  for (const parameter of definition.request.parameters) {
    if (parameter.location !== 'path') continue;
    if (!Object.hasOwn(args, parameter.name) || args[parameter.name] === undefined) {
      throw new TypeError(`loss-reasons path parameter ${parameter.name} is missing`);
    }
    path = path.replaceAll(
      `{${parameter.name}}`,
      encodeURIComponent(String(assertSafeId(args[parameter.name], parameter.name))),
    );
  }
  if (path.includes('{') || path.includes('}')) {
    throw new TypeError('loss-reasons operation path is unresolved');
  }
  return path;
}

function serializeBody(value: unknown): string {
  try {
    const serialized = JSON.stringify(value);
    if (serialized === undefined) throw new Error('undefined');
    return serialized;
  } catch {
    throw new TypeError('loss-reasons request body cannot be serialized');
  }
}

function scalarQueryValue(value: unknown, name: string): string {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value === 'string') return value;
  throw new TypeError(`loss-reasons query parameter ${name} must be scalar`);
}

export type LossReasonResponseCorrelation = {
  readonly responseKey: 'loss_reasons';
  readonly responseShape: 'collection' | 'entity';
  readonly count: number;
  readonly entityIds?: readonly number[];
  readonly requestIds?: readonly string[];
};

function generatedRequestId(position: number): string {
  return `${GENERATED_REQUEST_ID_PREFIX}${position + 1}`;
}

function normalizeBatchArguments(
  definition: LossReasonOperationDefinition,
  argumentsValue: unknown,
  schema: JsonSchema,
): {
  readonly arguments: Record<string, unknown>;
  readonly correlation: LossReasonResponseCorrelation;
} {
  const args = assertArguments(argumentsValue, schema);
  const body = args['body'];
  if (!Array.isArray(body)) throw new TypeError('loss-reasons request body must be a root array');
  const requireEntityIds = definition.id === lossReasonsUpdateId;
  const seen = new Set<string>();
  const requestIds: string[] = [];
  const entityIds: number[] = [];
  const normalizedBody = body.map((item, index) => {
    if (!isRecord(item)) throw new TypeError('loss-reasons request item is invalid');
    if (requireEntityIds) entityIds.push(assertSafeId(item['id'], 'id'));
    const requestId = item['request_id'] ?? generatedRequestId(index);
    if (
      typeof requestId !== 'string' ||
      requestId.length === 0 ||
      requestId.length > LOSS_REASONS_MAX_REQUEST_ID_LENGTH ||
      seen.has(requestId)
    ) {
      throw new TypeError('loss-reasons request_id values must be unique and valid');
    }
    seen.add(requestId);
    requestIds.push(requestId);
    return { ...item, request_id: requestId };
  });
  if (requireEntityIds && new Set(entityIds).size !== entityIds.length) {
    throw new TypeError('loss-reasons IDs must be unique');
  }
  return {
    arguments: { ...args, body: normalizedBody },
    correlation: {
      responseKey: 'loss_reasons',
      responseShape: 'collection',
      count: normalizedBody.length,
      requestIds,
      ...(requireEntityIds ? { entityIds } : {}),
    },
  };
}

function normalizedArguments(
  definition: LossReasonOperationDefinition,
  argumentsValue: unknown,
  schema: JsonSchema,
): {
  readonly arguments: Record<string, unknown>;
  readonly correlation?: LossReasonResponseCorrelation;
} {
  const identity = operationIdentityFromId(definition.id);
  if (definition.id === lossReasonsUpdateId || definition.id === lossReasonsAddId) {
    return normalizeBatchArguments(definition, argumentsValue, schema);
  }
  const args = assertArguments(argumentsValue, schema);
  if (definition.id === lossReasonsUpdateOneId) {
    const body = args['body'];
    return {
      arguments: args,
      correlation: {
        responseKey: 'loss_reasons',
        responseShape: 'entity',
        count: 1,
        entityIds: [assertSafeId(args['id'], 'id')],
        ...(isRecord(body) && typeof body['request_id'] === 'string'
          ? { requestIds: [body['request_id']] }
          : {}),
      },
    };
  }
  if (identity.method === 'DELETE' || identity.method === 'GET') return { arguments: args };
  return { arguments: args };
}

export const lossReasonsReadRetryPolicy: RetryPolicy = Object.freeze(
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
export const lossReasonReadRetryPolicy = lossReasonsReadRetryPolicy;

export function compileLossReasonsRequest(
  operationId: unknown,
  argumentsValue: unknown,
  accountId: AccountId,
  signal: AbortSignal,
  composedOperation?: RegistryOperation,
): TransportRequest {
  const definition = lossReasonOperationDefinition(operationId);
  const inputSchema = composedOperation?.request.inputSchema ?? definition.request.inputSchema;
  const normalized = normalizedArguments(definition, argumentsValue, inputSchema);
  const args = normalized.arguments;
  const requestBody = composedOperation?.request.body ?? definition.request.body;
  const body = requestBody === null ? undefined : serializeBody(args['body']);
  const identity = operationIdentityFromId(definition.id);
  const query = new URLSearchParams();
  for (const parameter of definition.request.parameters) {
    if (parameter.location !== 'query') continue;
    const value = args[parameter.name];
    if (value !== undefined) query.append(parameter.name, scalarQueryValue(value, parameter.name));
  }
  return {
    accountId,
    method: identity.method as 'GET' | 'POST' | 'PATCH' | 'DELETE',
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
    ...(identity.method === 'GET' ? { retryPolicy: lossReasonsReadRetryPolicy } : {}),
  };
}

export const compileLossReasonRequest = compileLossReasonsRequest;

function jsonMediaType(mediaType: string | null | undefined): boolean {
  if (mediaType === null || mediaType === undefined) return false;
  const value = mediaType.toLowerCase().split(';', 1)[0] ?? '';
  return value === JSON_MEDIA_TYPE || value.endsWith('+json');
}

function responseError(response: BoundedHttpResponse, read: boolean): NormalizedError | undefined {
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
      read ? 'safe' : 'after-reconciliation',
      response.status,
      'upstream-timeout',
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

function lossReasonResponseItems(
  value: unknown,
  responseShape: LossReasonResponseCorrelation['responseShape'],
): readonly Record<string, unknown>[] {
  if (responseShape === 'entity') return isRecord(value) ? [value] : [];
  if (!isRecord(value)) return [];
  const embedded = value['_embedded'];
  if (!isRecord(embedded) || !Array.isArray(embedded['loss_reasons'])) return [];
  return embedded['loss_reasons'].filter(isRecord);
}

function assertExactSet<T>(actual: readonly T[], expected: readonly T[], label: string): void {
  if (new Set(expected).size !== expected.length)
    throw new Error(`${label} expected values are not unique`);
  if (new Set(actual).size !== actual.length)
    throw new Error(`${label} response values are not unique`);
  const expectedSet = new Set(expected);
  if (actual.length !== expected.length || actual.some((value) => !expectedSet.has(value)))
    throw new Error(`${label} do not match the request`);
}

function assertResponseCorrelation(
  value: unknown,
  correlation: LossReasonResponseCorrelation | undefined,
): void {
  if (correlation === undefined) return;
  const items = lossReasonResponseItems(value, correlation.responseShape);
  if (items.length !== correlation.count) {
    throw new Error('loss-reasons response count does not match the request');
  }
  const responseIds = items.map((item) => assertSafeId(item['id'], 'response id'));
  if (correlation.entityIds !== undefined) {
    assertExactSet(responseIds, correlation.entityIds, 'loss-reasons response IDs');
  } else if (new Set(responseIds).size !== responseIds.length) {
    throw new Error('loss-reasons response IDs are not unique');
  }
  if (correlation.requestIds !== undefined) {
    const responseRequestIds = items.map((item) => item['request_id']);
    if (
      responseRequestIds.some(
        (requestId) =>
          typeof requestId !== 'string' ||
          requestId.length === 0 ||
          requestId.length > LOSS_REASONS_MAX_REQUEST_ID_LENGTH,
      )
    ) {
      throw new Error('loss-reasons response request ID is missing');
    }
    const requestIds = responseRequestIds as string[];
    assertExactSet(requestIds, correlation.requestIds, 'loss-reasons response request IDs');
    if (correlation.entityIds !== undefined) {
      const expectedPairs = correlation.entityIds.map(
        (id, index) => `${id}\u0000${correlation.requestIds?.[index] ?? ''}`,
      );
      const actualPairs = responseIds.map((id, index) => `${id}\u0000${requestIds[index]}`);
      assertExactSet(actualPairs, expectedPairs, 'loss-reasons response correlations');
    }
  }
}

export function parseLossReasonsResponse(
  operationId: unknown,
  response: BoundedHttpResponse,
  correlation?: LossReasonResponseCorrelation,
): ResultEnvelope {
  const definition = lossReasonOperationDefinition(operationId);
  const identity = operationIdentityFromId(definition.id);
  const read = identity.method === 'GET';
  const error = responseError(response, read);
  if (error !== undefined) return errorResult(definition.id, error);
  if (identity.method === 'DELETE') {
    if (response.status === 204 && response.body.byteLength === 0)
      return successResult(definition.id);
    return errorResult(
      definition.id,
      executorError(
        ERROR_CODES.UNKNOWN_OUTCOME,
        'after-reconciliation',
        response.status,
        'delete-response-invalid',
      ),
    );
  }
  if (response.body.byteLength === 0) {
    if (read) return successResult(definition.id);
    return errorResult(
      definition.id,
      executorError(
        ERROR_CODES.UNKNOWN_OUTCOME,
        'after-reconciliation',
        response.status,
        'empty-mutation-response',
      ),
    );
  }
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
  const validator = lossReasonResponseValidators[definition.id];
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

export const parseLossReasonResponse = parseLossReasonsResponse;

export function createLossReasonsWorkflowHandlers(
  transport: ExecutorTransport,
  _options?: LossReasonHandlerOptions,
  composedRegistry?: Registry,
): LossReasonsWorkflowHandlers {
  const handlers: Record<string, CustomWorkflowHandler> = {};
  for (const baseDefinition of effectiveDefinitions) {
    handlers[baseDefinition.id] = async ({
      arguments: argumentsValue,
      accountId,
      signal,
      observer,
    }) => {
      const composedOperation = composedRegistry?.operations[baseDefinition.id];
      const inputSchema =
        composedOperation?.request.inputSchema ?? baseDefinition.request.inputSchema;
      const normalized = normalizedArguments(baseDefinition, argumentsValue, inputSchema);
      const request = compileLossReasonsRequest(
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
          result: parseLossReasonsResponse(baseDefinition.id, upstream, normalized.correlation),
          dispatched,
        };
      } catch (error) {
        if (baseDefinition.id === lossReasonsGetId || baseDefinition.id === lossReasonsGetOneId) {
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

export const createLossReasonWorkflowHandlers = createLossReasonsWorkflowHandlers;

export type LossReasonsComposition = {
  readonly registry: Registry;
  readonly customWorkflowHandlers: LossReasonsWorkflowHandlers;
  readonly mutationFieldExtractors: MutationFieldExtractors;
};
export type LossReasonComposition = LossReasonsComposition;

export function composeLossReasons(
  registry: Registry,
  transport: ExecutorTransport,
  options?: LossReasonHandlerOptions,
  overlayInput: unknown = lossReasonsOverlayProjection,
): LossReasonsComposition {
  const composedRegistry = composeLossReasonsRegistry(registry, overlayInput);
  return Object.freeze({
    registry: composedRegistry,
    customWorkflowHandlers: createLossReasonsWorkflowHandlers(transport, options, composedRegistry),
    mutationFieldExtractors: lossReasonsMutationFieldExtractors,
  });
}

export const composeLossReason = composeLossReasons;
export const composeLossReasonsOperations = composeLossReasons;
export const lossReasonsNormalizedOverlay = defaultOverlay;
