import {
  OperationIdSchema,
  operationIdentityFromId,
  type OperationId,
} from '../../../contracts/operation.js';
import { JsonValueSchema } from '../../../contracts/request.js';
import type { RiskClassification } from '../../../contracts/risk.js';
import {
  ERROR_CODES,
  errorResult,
  successResult,
  type NormalizedError,
  type ResultEnvelope,
} from '../../../contracts/result.js';
import type { AccountId } from '../../../contracts/account.js';
import {
  collectBodyMutatedFieldPaths,
  normalizeMutatedFieldPaths,
} from '../../../executor/mutated-fields.js';
import {
  errorCodeFromUnknown,
  executorError,
  ExecutorValidationError,
  transportResultError,
} from '../../../executor/errors.js';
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
  CUSTOMER_STATUSES_MAX_PROPERTIES,
  CUSTOMER_STATUSES_MAX_REQUEST_ID_LENGTH,
  CUSTOMER_STATUSES_WRITE_BATCH_MAX,
  customerStatusesCreateId,
  customerStatusesDeleteByIdId,
  customerStatusesUpdateByIdId,
  customerStatusesWriteOverlayProjection,
} from './overlay.js';

export {
  CUSTOMER_STATUS_BY_ID_PATH,
  CUSTOMER_STATUS_CREATE_PATH,
  CUSTOMER_STATUS_DELETE_BY_ID_PATH,
  CUSTOMER_STATUS_UPDATE_BY_ID_PATH,
  CUSTOMER_STATUSES_BATCH_MAX,
  CUSTOMER_STATUSES_CREATE_PATH,
  CUSTOMER_STATUSES_DELETE_BY_ID_PATH,
  CUSTOMER_STATUSES_MAX_PROPERTIES,
  CUSTOMER_STATUSES_MAX_REQUEST_ID_LENGTH,
  CUSTOMER_STATUSES_MAX_TEXT_LENGTH,
  CUSTOMER_STATUSES_PATH,
  CUSTOMER_STATUSES_UPDATE_BY_ID_PATH,
  CUSTOMER_STATUSES_WRITE_BATCH_MAX,
  DEFAULT_CUSTOMER_STATUSES_BATCH_MAX,
  PROJECT_CUSTOMER_STATUSES_BATCH_MAX,
  CustomerStatuses_create,
  CustomerStatuses_deleteById,
  CustomerStatuses_updateById,
  customerConfigOperationIds,
  customerConfigStatusesOperationIds,
  customerConfigStatusesOverlayOperations,
  customerConfigStatusesOverlayProjection,
  customerConfigStatusesWriteOperationIds,
  customerStatusCreate,
  customerStatusCreateBodySchema,
  customerStatusCreateId,
  customerStatusCreateOperationId,
  customerStatusCreateItemSchema,
  customerStatusDeleteById,
  customerStatusDeleteByIdId,
  customerStatusDeleteByIdOperationId,
  customerStatusMutationOperationIds,
  customerStatusOperationIds,
  customerStatusUpdateById,
  customerStatusUpdateByIdBodySchema,
  customerStatusUpdateByIdId,
  customerStatusUpdateByIdOperationId,
  customerStatusWriteOverlayOperations,
  customerStatusWriteOverlayProjection,
  customerStatusesCreate,
  customerStatusesCreateBodySchema,
  customerStatusesCreateId,
  customerStatusesCreateOperationId,
  customerStatusesCreateRequestBodySchema,
  customerStatusesDeleteById,
  customerStatusesDeleteByIdId,
  customerStatusesDeleteByIdOperationId,
  customerStatusesMutationOperationIds,
  customerStatusesMutationOverlayOperations,
  customerStatusesOperationIds,
  customerStatusesOverlayOperations,
  customerStatusesOverlayProjection,
  customerStatusesUpdateById,
  customerStatusesUpdateByIdBodySchema,
  customerStatusesUpdateByIdId,
  customerStatusesUpdateByIdOperationId,
  customerStatusesUpdateByIdRequestBodySchema,
  customerStatusesWriteOperationIds,
  customerStatusesWriteOverlayOperations,
  customerStatusesWriteOverlayProjection,
  customerStatusesWriteOverlay,
} from './overlay.js';

const MAX_SAFE_ID = Number.MAX_SAFE_INTEGER;
const JSON_MEDIA_TYPE = 'application/json';
const HAL_JSON_MEDIA_TYPE = 'application/hal+json';
const GENERATED_REQUEST_ID_PREFIX = 'amocli-t17d-';
const MAX_RESPONSE_ITEMS = CUSTOMER_STATUSES_WRITE_BATCH_MAX;
const MAX_TEXT_LENGTH = 4096;
const MAX_PROPERTIES = CUSTOMER_STATUSES_MAX_PROPERTIES;
const MAX_OPAQUE_DEPTH = 8;
const statusTextSchema: JsonSchema = {
  type: 'string',
  minLength: 1,
  maxLength: MAX_TEXT_LENGTH,
};

export type CustomerStatusesWriteOperationDefinition = {
  readonly id: OperationId;
  readonly request: {
    readonly parameters: readonly RegistryParameter[];
    readonly body: RegistryRequestBody | null;
    readonly inputSchema: JsonSchema;
  };
  readonly response: RegistryResponseProjection;
};
export type CustomerStatusWriteOperationDefinition = CustomerStatusesWriteOperationDefinition;
export type CustomerStatusesMutationOperationDefinition = CustomerStatusesWriteOperationDefinition;
export type CustomerStatusesWriteResponseValidator = (value: unknown) => ValidationResult;
export type CustomerStatusWriteResponseValidator = CustomerStatusesWriteResponseValidator;
export type CustomerStatusesWriteWorkflowHandlers = Readonly<Record<string, CustomWorkflowHandler>>;
export type CustomerStatusWriteWorkflowHandlers = CustomerStatusesWriteWorkflowHandlers;
export type CustomerStatusesWriteHandlerOptions = { readonly maxBatchSize?: number };
export type CustomerStatusHandlerOptions = CustomerStatusesWriteHandlerOptions;

const positiveIdSchema: JsonSchema = {
  type: 'integer',
  format: 'int64',
  minimum: 1,
  maximum: MAX_SAFE_ID,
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

function arraySchema(item: JsonSchema, maxItems: number, minItems = 0): JsonSchema {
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
      { type: 'array', maxItems: MAX_PROPERTIES, items: nested },
      {
        type: 'object',
        maxProperties: MAX_PROPERTIES,
        propertyNames: { type: 'string', maxLength: MAX_TEXT_LENGTH },
        additionalProperties: nested,
      },
    ],
  };
}

const opaqueJsonValueSchema = boundedJsonValueSchema(MAX_OPAQUE_DEPTH);
const requestIdSchema: JsonSchema = {
  type: 'string',
  minLength: 1,
  maxLength: CUSTOMER_STATUSES_MAX_REQUEST_ID_LENGTH,
};
const linksSchema: JsonSchema = {
  type: 'object',
  maxProperties: MAX_PROPERTIES,
  propertyNames: { type: 'string', maxLength: MAX_TEXT_LENGTH },
  additionalProperties: opaqueJsonValueSchema,
};

function jsonBody(schema: JsonSchema): RegistryRequestBody {
  return {
    required: true,
    mediaType: JSON_MEDIA_TYPE,
    schema,
    rawBodyUnwrapped: false,
  };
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

const createResponseItemSchema: JsonSchema = objectSchema(
  {
    _links: linksSchema,
    id: positiveIdSchema,
    request_id: requestIdSchema,
  },
  ['id', 'request_id'],
  opaqueJsonValueSchema,
  MAX_PROPERTIES,
);
const createResponseSchema: JsonSchema = objectSchema(
  {
    _embedded: objectSchema(
      {
        statuses: arraySchema(createResponseItemSchema, MAX_RESPONSE_ITEMS, 1),
      },
      ['statuses'],
      opaqueJsonValueSchema,
      MAX_PROPERTIES,
    ),
    _links: linksSchema,
  },
  ['_embedded'],
  opaqueJsonValueSchema,
  MAX_PROPERTIES,
);
const statusEntityResponseSchema: JsonSchema = objectSchema(
  {
    _links: linksSchema,
    account_id: positiveIdSchema,
    color: statusTextSchema,
    conditions: { type: 'array', maxItems: MAX_PROPERTIES, items: opaqueJsonValueSchema },
    id: positiveIdSchema,
    is_default: { type: 'boolean' },
    name: statusTextSchema,
    request_id: requestIdSchema,
    sort: { type: 'integer', minimum: -MAX_SAFE_ID, maximum: MAX_SAFE_ID },
    type: { type: 'integer', format: 'int32', enum: [0, 1, 2, 3, 4] },
  },
  ['id'],
  opaqueJsonValueSchema,
  MAX_PROPERTIES,
);
const objectResponseSchema: JsonSchema = objectSchema(
  {},
  [],
  opaqueJsonValueSchema,
  MAX_PROPERTIES,
);

export const customerStatusesCreateResponseSchema = createResponseSchema;
export const customerStatusCreateResponseSchema = createResponseSchema;
export const customerStatusesUpdateByIdResponseSchema = statusEntityResponseSchema;
export const customerStatusUpdateByIdResponseSchema = statusEntityResponseSchema;
export const customerStatusesDeleteByIdResponseSchema = objectResponseSchema;
export const customerStatusDeleteByIdResponseSchema = objectResponseSchema;
export const customerStatusesMutationResponseSchema = objectResponseSchema;

const createResponse: RegistryResponseProjection = {
  mediaType: HAL_JSON_MEDIA_TYPE,
  schema: createResponseSchema,
};
const updateResponse: RegistryResponseProjection = {
  mediaType: HAL_JSON_MEDIA_TYPE,
  schema: statusEntityResponseSchema,
};
const objectResponse: RegistryResponseProjection = {
  mediaType: HAL_JSON_MEDIA_TYPE,
  schema: objectResponseSchema,
};

const createRisk: RiskClassification = Object.freeze({
  effect: 'create-or-action',
  level: 'medium',
  reversible: true,
  blastRadius: 'batch-or-account',
  externalEffect: 'internal-crm-change',
  confirmation: 'conditional',
});
const updateRisk: RiskClassification = Object.freeze({
  effect: 'update',
  level: 'medium',
  reversible: true,
  blastRadius: 'single',
  externalEffect: 'internal-crm-change',
  confirmation: 'conditional',
});
const deleteRisk: RiskClassification = Object.freeze({
  effect: 'delete-or-unlink',
  level: 'high',
  reversible: false,
  blastRadius: 'single',
  externalEffect: 'internal-crm-change',
  confirmation: 'required',
});

export const customerStatusesCreateRisk = createRisk;
export const customerStatusesUpdateByIdRisk = updateRisk;
export const customerStatusesDeleteByIdRisk = deleteRisk;
export const customerStatusCreateRisk = createRisk;
export const customerStatusUpdateByIdRisk = updateRisk;
export const customerStatusDeleteByIdRisk = deleteRisk;

const idParameter = pathParameter('id');

function definitionsForOverlay(
  overlay: NormalizedOverlay,
): readonly CustomerStatusesWriteOperationDefinition[] {
  const expected = [
    customerStatusesCreateId,
    customerStatusesUpdateByIdId,
    customerStatusesDeleteByIdId,
  ].sort();
  const actual = Object.keys(overlay.operations).sort();
  if (expected.length !== actual.length || expected.some((id, index) => id !== actual[index])) {
    throw new Error('customer status write overlay must contain exactly the operations');
  }
  for (const operationId of expected) {
    if (overlay.operations[operationId]?.rawBody !== false) {
      throw new Error(
        `customer status write overlay RAW_BODY projection is invalid: ${operationId}`,
      );
    }
  }
  const createBody = overlay.operations[customerStatusesCreateId]?.requestBodySchema;
  const updateBody = overlay.operations[customerStatusesUpdateByIdId]?.requestBodySchema;
  if (createBody === undefined || typeof createBody === 'boolean') {
    throw new Error('customer status create overlay request body schema is missing');
  }
  if (updateBody === undefined || typeof updateBody === 'boolean') {
    throw new Error('customer status update overlay request body schema is missing');
  }
  if (overlay.operations[customerStatusesDeleteByIdId]?.requestBodySchema !== undefined) {
    throw new Error('customer status delete-by-id must remain bodyless');
  }
  return [
    {
      id: customerStatusesCreateId,
      request: {
        parameters: [],
        body: jsonBody(createBody),
        inputSchema: objectSchema({ body: createBody }, ['body'], false, 1),
      },
      response: createResponse,
    },
    {
      id: customerStatusesUpdateByIdId,
      request: {
        parameters: [idParameter],
        body: jsonBody(updateBody),
        inputSchema: objectSchema(
          { body: updateBody, id: positiveIdSchema },
          ['body', 'id'],
          false,
          2,
        ),
      },
      response: updateResponse,
    },
    {
      id: customerStatusesDeleteByIdId,
      request: {
        parameters: [idParameter],
        body: null,
        inputSchema: objectSchema({ id: positiveIdSchema }, ['id'], false, 1),
      },
      response: objectResponse,
    },
  ];
}

export function normalizeCustomerStatusesWriteOverlay(
  input: unknown = customerStatusesWriteOverlayProjection,
): NormalizedOverlay {
  const normalized = normalizeOverlay(input, 't17d-customer-config-statuses-write');
  definitionsForOverlay(normalized);
  return normalized;
}

export const normalizeCustomerStatusWriteOverlay = normalizeCustomerStatusesWriteOverlay;
export const normalizeCustomerStatusesMutationOverlay = normalizeCustomerStatusesWriteOverlay;
export const normalizeCustomerConfigStatusesWriteOverlay = normalizeCustomerStatusesWriteOverlay;

const defaultOverlay = normalizeCustomerStatusesWriteOverlay();
const definitions = definitionsForOverlay(defaultOverlay);

function keyed<T extends { readonly id: string }>(
  items: readonly T[],
): Readonly<Record<string, T>> {
  const result: Record<string, T> = {};
  for (const item of items) result[item.id] = item;
  return Object.freeze(result);
}

export const customerStatusesWriteOperationDefinitions = keyed(definitions);
export const customerStatusWriteOperationDefinitions = customerStatusesWriteOperationDefinitions;
export const customerStatusesMutationOperationDefinitions =
  customerStatusesWriteOperationDefinitions;
export const customerStatusesOperationDefinitions = customerStatusesWriteOperationDefinitions;
export const customerStatusOperationDefinitions = customerStatusesWriteOperationDefinitions;
export const customerConfigOperationDefinitions = customerStatusesWriteOperationDefinitions;
export const customerConfigStatusesWriteOperationDefinitions =
  customerStatusesWriteOperationDefinitions;

export const customerStatusesWriteArgumentSchemas = Object.freeze(
  Object.fromEntries(
    definitions.map((definition) => [definition.id, definition.request.inputSchema]),
  ),
) as Readonly<Record<string, JsonSchema>>;
export const customerStatusWriteArgumentSchemas = customerStatusesWriteArgumentSchemas;
export const customerStatusesMutationArgumentSchemas = customerStatusesWriteArgumentSchemas;
export const customerStatusesArgumentSchemas = customerStatusesWriteArgumentSchemas;
export const customerStatusArgumentSchemas = customerStatusesWriteArgumentSchemas;
export const customerConfigArgumentSchemas = customerStatusesWriteArgumentSchemas;
export const customerConfigStatusesWriteArgumentSchemas = customerStatusesWriteArgumentSchemas;

export const customerStatusesWriteResponseValidators = Object.freeze(
  Object.fromEntries(
    definitions.map((definition) => [
      definition.id,
      (value: unknown) => validateJsonValue(value, definition.response.schema),
    ]),
  ),
) as Readonly<Record<string, CustomerStatusesWriteResponseValidator>>;
export const customerStatusWriteResponseValidators = customerStatusesWriteResponseValidators;
export const customerStatusesMutationResponseValidators = customerStatusesWriteResponseValidators;
export const customerStatusesResponseValidators = customerStatusesWriteResponseValidators;
export const customerStatusResponseValidators = customerStatusesWriteResponseValidators;
export const customerConfigResponseValidators = customerStatusesWriteResponseValidators;
export const customerConfigStatusesWriteResponseValidators =
  customerStatusesWriteResponseValidators;

export function customerStatusesWriteOperationDefinition(
  operationId: unknown,
): CustomerStatusesWriteOperationDefinition {
  const parsed = OperationIdSchema.safeParse(operationId);
  if (!parsed.success) throw new TypeError('customer status write operation ID is invalid');
  const definition = customerStatusesWriteOperationDefinitions[parsed.data];
  if (definition === undefined) {
    throw new TypeError(`customer status write operation is not defined: ${parsed.data}`);
  }
  return definition;
}

export const customerStatusWriteOperationDefinition = customerStatusesWriteOperationDefinition;
export const customerStatusesMutationOperationDefinition = customerStatusesWriteOperationDefinition;
export const customerStatusOperationDefinition = customerStatusesWriteOperationDefinition;
export const customerConfigStatusesWriteOperationDefinition =
  customerStatusesWriteOperationDefinition;

function definitionPath(definition: CustomerStatusesWriteOperationDefinition): string {
  return operationIdentityFromId(definition.id).path;
}

function expectedRisk(operationId: OperationId): RiskClassification {
  if (operationId === customerStatusesCreateId) return createRisk;
  if (operationId === customerStatusesUpdateByIdId) return updateRisk;
  return deleteRisk;
}

export function composeCustomerStatusesWriteOperation(
  operation: RegistryOperation,
  definition: CustomerStatusesWriteOperationDefinition,
): RegistryOperation {
  if (operation.metadata.id !== definition.id) {
    throw new Error(`customer status write definition does not match ${operation.metadata.id}`);
  }
  const identity = operationIdentityFromId(definition.id);
  const risk = expectedRisk(definition.id);
  if (
    !operation.dispatchable ||
    identity.product !== 'amocrm' ||
    identity.service !== 'crm' ||
    identity.method !== operation.metadata.method ||
    (identity.method !== 'POST' && identity.method !== 'PATCH' && identity.method !== 'DELETE') ||
    operation.metadata.product !== 'amocrm' ||
    operation.metadata.service !== 'crm' ||
    operation.metadata.family !== 'customer-statuses-segments' ||
    operation.metadata.method !== identity.method ||
    operation.metadata.path !== definitionPath(definition) ||
    operation.metadata.scope !== 'included' ||
    operation.metadata.availability !== 'feature-gated' ||
    operation.metadata.risk.effect !== risk.effect ||
    operation.metadata.risk.level !== risk.level ||
    operation.metadata.risk.reversible !== risk.reversible ||
    operation.metadata.risk.blastRadius !== risk.blastRadius ||
    operation.metadata.risk.externalEffect !== risk.externalEffect ||
    operation.metadata.risk.confirmation !== risk.confirmation
  ) {
    throw new Error(`customer status write operation risk or path is not owned: ${definition.id}`);
  }
  return {
    ...operation,
    metadata: {
      ...operation.metadata,
      implementation: 'custom-workflow',
      verification: 'wire-tested',
      risk,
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

export const composeCustomerStatusWriteOperation = composeCustomerStatusesWriteOperation;
export const composeCustomerStatusesMutationOperation = composeCustomerStatusesWriteOperation;
export const composeCustomerConfigStatusesWriteOperation = composeCustomerStatusesWriteOperation;

export function composeCustomerStatusesWriteRegistry(
  registry: Registry,
  overlayInput: unknown = customerStatusesWriteOverlayProjection,
): Registry {
  const overlay = normalizeCustomerStatusesWriteOverlay(overlayInput);
  const operations: Record<string, RegistryOperation> = { ...registry.operations };
  for (const definition of definitionsForOverlay(overlay)) {
    const operation = operations[definition.id];
    if (operation === undefined) {
      throw new Error(`customer status write operation is missing: ${definition.id}`);
    }
    operations[definition.id] = composeCustomerStatusesWriteOperation(operation, definition);
  }
  return { ...registry, operations };
}

export const composeCustomerStatusWriteRegistry = composeCustomerStatusesWriteRegistry;
export const composeCustomerStatusesMutationRegistry = composeCustomerStatusesWriteRegistry;
export const composeCustomerConfigStatusesWriteRegistry = composeCustomerStatusesWriteRegistry;

export const CUSTOMER_STATUS_DELETE_ACTION_FIELD_PATH = '/action';
export const CUSTOMER_STATUSES_DELETE_ACTION_FIELD_PATH = CUSTOMER_STATUS_DELETE_ACTION_FIELD_PATH;

export function extractCustomerStatusesWriteMutationFieldPaths(
  argumentsValue: unknown,
  operation: RegistryOperation,
): readonly string[] {
  if (operation.metadata.id === customerStatusesDeleteByIdId) {
    return normalizeMutatedFieldPaths([CUSTOMER_STATUS_DELETE_ACTION_FIELD_PATH]);
  }
  return normalizeMutatedFieldPaths(collectBodyMutatedFieldPaths(argumentsValue));
}

export const extractCustomerStatusWriteMutationFieldPaths =
  extractCustomerStatusesWriteMutationFieldPaths;
export const customerStatusesMutationFieldPaths = extractCustomerStatusesWriteMutationFieldPaths;

export const customerStatusesWriteMutationFieldExtractors: Readonly<
  Record<string, MutationFieldExtractor>
> = Object.freeze({
  [customerStatusesCreateId]: extractCustomerStatusesWriteMutationFieldPaths,
  [customerStatusesUpdateByIdId]: extractCustomerStatusesWriteMutationFieldPaths,
  [customerStatusesDeleteByIdId]: extractCustomerStatusesWriteMutationFieldPaths,
});
export const customerStatusWriteMutationFieldExtractors =
  customerStatusesWriteMutationFieldExtractors;
export const customerStatusesMutationFieldExtractors = customerStatusesWriteMutationFieldExtractors;
export const customerConfigStatusesWriteMutationFieldExtractors =
  customerStatusesWriteMutationFieldExtractors;
export const mutationFieldExtractors: MutationFieldExtractors =
  customerStatusesWriteMutationFieldExtractors;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function assertArguments(value: unknown, schema: JsonSchema): Record<string, unknown> {
  if (!validateJsonValue(value, schema).success || !isRecord(value)) {
    throw new ExecutorValidationError('customer status write arguments are invalid');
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
    throw new ExecutorValidationError(`customer status ${name} must be a positive safe integer`);
  }
  return value;
}

function compilePath(
  definition: CustomerStatusesWriteOperationDefinition,
  args: Record<string, unknown>,
): string {
  let path = definitionPath(definition);
  for (const parameter of definition.request.parameters) {
    if (parameter.location !== 'path') continue;
    if (!Object.hasOwn(args, parameter.name) || args[parameter.name] === undefined) {
      throw new ExecutorValidationError(
        `customer status path parameter ${parameter.name} is missing`,
      );
    }
    path = path.replaceAll(
      `{${parameter.name}}`,
      encodeURIComponent(String(assertSafeId(args[parameter.name], parameter.name))),
    );
  }
  if (path.includes('{') || path.includes('}')) {
    throw new ExecutorValidationError('customer status write path is unresolved');
  }
  return path;
}

function serializeBody(value: unknown): string {
  try {
    const serialized = JSON.stringify(value);
    if (serialized === undefined) throw new Error('undefined');
    return serialized;
  } catch {
    throw new ExecutorValidationError('customer status request body cannot be serialized');
  }
}

export type CustomerStatusRequestIdCorrelation = {
  readonly requestId: string;
  readonly provided: boolean;
};
export type CustomerStatusesRequestIdCorrelation = CustomerStatusRequestIdCorrelation;
export type CustomerStatusesResponseCorrelation = {
  readonly responseShape: 'collection';
  readonly count: number;
  readonly requestIds: readonly (CustomerStatusRequestIdCorrelation | string | undefined)[];
};
export type CustomerStatusPatchResponseCorrelation = {
  readonly responseShape: 'entity';
  readonly targetId: number;
  readonly requestId?: string;
};
export type CustomerStatusResponseCorrelation =
  CustomerStatusesResponseCorrelation | CustomerStatusPatchResponseCorrelation;
export type CustomerStatusesWriteResponseCorrelation = CustomerStatusResponseCorrelation;

function nextGeneratedRequestId(index: number, reserved: ReadonlySet<string>): string {
  let candidateIndex = index;
  let candidate = `${GENERATED_REQUEST_ID_PREFIX}${candidateIndex + 1}`;
  while (reserved.has(candidate)) {
    candidateIndex += 1;
    candidate = `${GENERATED_REQUEST_ID_PREFIX}${candidateIndex + 1}`;
  }
  return candidate;
}

export function correlateCustomerStatusesCreateArguments(
  argumentsValue: unknown,
  inputSchema: JsonSchema = customerStatusesWriteOperationDefinitions[customerStatusesCreateId]!
    .request.inputSchema,
): {
  readonly arguments: Record<string, unknown>;
  readonly correlation: CustomerStatusesResponseCorrelation;
} {
  const args = assertArguments(argumentsValue, inputSchema);
  const body = args['body'];
  if (!Array.isArray(body)) {
    throw new ExecutorValidationError('customer status create body must be an array');
  }
  const reserved = new Set<string>();
  for (const item of body) {
    if (!isRecord(item))
      throw new ExecutorValidationError('customer status create item is invalid');
    if (!Object.hasOwn(item, 'request_id')) continue;
    const requestId = item['request_id'];
    if (
      typeof requestId !== 'string' ||
      requestId.length === 0 ||
      requestId.length > CUSTOMER_STATUSES_MAX_REQUEST_ID_LENGTH ||
      reserved.has(requestId)
    ) {
      throw new ExecutorValidationError(
        'customer status request_id values must be unique and valid',
      );
    }
    reserved.add(requestId);
  }
  const seen = new Set<string>();
  const requestIds: CustomerStatusRequestIdCorrelation[] = [];
  const correlatedBody = body.map((item, index) => {
    if (!isRecord(item))
      throw new ExecutorValidationError('customer status create item is invalid');
    const provided = Object.hasOwn(item, 'request_id');
    const requestId = provided
      ? item['request_id']
      : nextGeneratedRequestId(index, new Set([...seen, ...reserved]));
    if (
      typeof requestId !== 'string' ||
      requestId.length === 0 ||
      requestId.length > CUSTOMER_STATUSES_MAX_REQUEST_ID_LENGTH ||
      seen.has(requestId)
    ) {
      throw new ExecutorValidationError(
        'customer status request_id values must be unique and valid',
      );
    }
    seen.add(requestId);
    requestIds.push({ requestId, provided });
    return provided ? item : { ...item, request_id: requestId };
  });
  return {
    arguments: { ...args, body: correlatedBody },
    correlation: { responseShape: 'collection', count: body.length, requestIds },
  };
}

function effectiveDefinition(
  definition: CustomerStatusesWriteOperationDefinition,
  composedOperation: RegistryOperation | undefined,
): CustomerStatusesWriteOperationDefinition {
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
  definition: CustomerStatusesWriteOperationDefinition,
  value: unknown,
): {
  readonly arguments: Record<string, unknown>;
  readonly correlation?: CustomerStatusesResponseCorrelation;
} {
  if (definition.id === customerStatusesCreateId) {
    return correlateCustomerStatusesCreateArguments(value, definition.request.inputSchema);
  }
  return { arguments: assertArguments(value, definition.request.inputSchema) };
}

function patchResponseCorrelation(
  operationId: OperationId,
  argumentsValue: Record<string, unknown>,
): CustomerStatusPatchResponseCorrelation | undefined {
  if (operationId !== customerStatusesUpdateByIdId) return undefined;
  const targetId = assertSafeId(argumentsValue['id'], 'target id');
  const body = argumentsValue['body'];
  if (!isRecord(body)) throw new ExecutorValidationError('customer status patch body is invalid');
  const requestId = body['request_id'];
  return {
    responseShape: 'entity',
    targetId,
    ...(requestId === undefined ? {} : { requestId: assertRequestId(requestId) }),
  };
}

function assertRequestId(value: unknown): string {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.length > CUSTOMER_STATUSES_MAX_REQUEST_ID_LENGTH
  ) {
    throw new ExecutorValidationError('customer status request_id is invalid');
  }
  return value;
}

export function compileCustomerStatusesWriteRequest(
  operationId: unknown,
  argumentsValue: unknown,
  accountId: AccountId,
  signal: AbortSignal,
  composedOperation?: RegistryOperation,
): TransportRequest {
  const baseDefinition = customerStatusesWriteOperationDefinition(operationId);
  const definition = effectiveDefinition(baseDefinition, composedOperation);
  const normalized = normalizedMutationArguments(definition, argumentsValue);
  const identity = operationIdentityFromId(definition.id);
  if (identity.method !== 'POST' && identity.method !== 'PATCH' && identity.method !== 'DELETE') {
    throw new ExecutorValidationError('customer status write operation method is not callable');
  }
  const requestBody = definition.request.body;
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

export const compileCustomerStatusWriteRequest = compileCustomerStatusesWriteRequest;
export const compileCustomerStatusesMutationRequest = compileCustomerStatusesWriteRequest;
export const compileCustomerStatusesRequest = compileCustomerStatusesWriteRequest;
export const compileCustomerConfigStatusesWriteRequest = compileCustomerStatusesWriteRequest;
export const compileCustomerConfigStatusesRequest = compileCustomerStatusesWriteRequest;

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
      'upstream-tariff-unavailable',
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

function responseStatuses(value: unknown): readonly Record<string, unknown>[] {
  if (!isRecord(value)) return [];
  const embedded = value['_embedded'];
  if (!isRecord(embedded) || !Array.isArray(embedded['statuses'])) return [];
  return embedded['statuses'].filter(isRecord);
}

function assertUnique(values: readonly (string | number)[], label: string): void {
  if (new Set(values).size !== values.length) throw new TypeError(`${label} are not unique`);
}

function assertExactSet<T extends string | number>(
  actual: readonly T[],
  expected: readonly T[],
  label: string,
): void {
  assertUnique(expected, `${label} expected values`);
  assertUnique(actual, `${label} response values`);
  const expectedSet = new Set(expected);
  if (actual.length !== expected.length || actual.some((value) => !expectedSet.has(value))) {
    throw new TypeError(`${label} do not match the submitted batch`);
  }
}

function submittedRequestId(
  value: CustomerStatusRequestIdCorrelation | string | undefined,
  position: number,
): CustomerStatusRequestIdCorrelation {
  if (typeof value === 'string') {
    if (value.length === 0 || value.length > CUSTOMER_STATUSES_MAX_REQUEST_ID_LENGTH) {
      throw new TypeError('customer status request ID correlation is invalid');
    }
    return { requestId: value, provided: true };
  }
  if (value === undefined) {
    return {
      requestId: `${GENERATED_REQUEST_ID_PREFIX}${position + 1}`,
      provided: false,
    };
  }
  if (
    typeof value.requestId !== 'string' ||
    value.requestId.length === 0 ||
    value.requestId.length > CUSTOMER_STATUSES_MAX_REQUEST_ID_LENGTH ||
    typeof value.provided !== 'boolean'
  ) {
    throw new TypeError('customer status request ID correlation is invalid');
  }
  return value;
}

function assertCreateResponseCorrelation(
  value: unknown,
  correlation: CustomerStatusesResponseCorrelation,
): void {
  if (correlation.responseShape !== 'collection') {
    throw new TypeError('customer status response shape is invalid');
  }
  const items = responseStatuses(value);
  if (items.length !== correlation.count || correlation.requestIds.length !== correlation.count) {
    throw new TypeError('customer status response item count does not match submitted batch');
  }
  const responseIds = items.map((item) => assertSafeId(item['id'], 'response id'));
  assertUnique(responseIds, 'customer status response IDs');
  const actualRequestIds = items.map((item) => item['request_id']);
  if (
    actualRequestIds.some(
      (requestId) =>
        typeof requestId !== 'string' ||
        requestId.length === 0 ||
        requestId.length > CUSTOMER_STATUSES_MAX_REQUEST_ID_LENGTH,
    )
  ) {
    throw new TypeError('customer status response request ID is missing');
  }
  const actual = actualRequestIds as readonly string[];
  const expected = correlation.requestIds.map((requestId, index) =>
    submittedRequestId(requestId, index),
  );
  assertExactSet(
    actual,
    expected.map((requestId) => requestId.requestId),
    'customer status response request IDs',
  );
}

function assertPatchResponseCorrelation(
  value: unknown,
  correlation: CustomerStatusPatchResponseCorrelation,
): void {
  if (!isRecord(value) || value['id'] !== correlation.targetId) {
    throw new TypeError('customer status patch response target does not match the request');
  }
  if (correlation.requestId !== undefined && value['request_id'] !== correlation.requestId) {
    throw new TypeError('customer status patch response request_id does not match the request');
  }
}

export function parseCustomerStatusesWriteResponse(
  operationId: unknown,
  response: BoundedHttpResponse,
  correlation?: CustomerStatusesWriteResponseCorrelation,
): ResultEnvelope {
  const definition = customerStatusesWriteOperationDefinition(operationId);
  const identity = operationIdentityFromId(definition.id);
  const error = responseError(response);
  if (error !== undefined) return errorResult(definition.id, error);
  if (identity.method === 'DELETE') {
    if (response.status === 204 && response.body.byteLength === 0) {
      return successResult(definition.id);
    }
    return invalidMutationResponse(definition.id, response, 'delete-response-invalid');
  }
  if (response.status !== 200) {
    return invalidMutationResponse(definition.id, response, 'response-status-invalid');
  }
  if (response.body.byteLength === 0) {
    return invalidMutationResponse(definition.id, response, 'response-schema-invalid');
  }
  const contentType = response.headers.get('content-type');
  if (
    contentType === null ||
    contentType.split(';', 1)[0]?.trim().toLowerCase() !== HAL_JSON_MEDIA_TYPE
  ) {
    return invalidMutationResponse(definition.id, response, 'response-media-type-invalid');
  }
  let value: unknown;
  try {
    value = response.json();
  } catch {
    return invalidMutationResponse(definition.id, response, 'response-json-invalid');
  }
  const validator = customerStatusesWriteResponseValidators[definition.id];
  if (validator === undefined || !validator(value).success) {
    return invalidMutationResponse(definition.id, response, 'response-schema-invalid');
  }
  if (definition.id === customerStatusesCreateId && correlation?.responseShape === 'collection') {
    try {
      assertCreateResponseCorrelation(value, correlation);
    } catch {
      return invalidMutationResponse(definition.id, response, 'response-correlation-invalid');
    }
  }
  if (definition.id === customerStatusesUpdateByIdId) {
    if (correlation?.responseShape !== 'entity') {
      return invalidMutationResponse(definition.id, response, 'response-correlation-invalid');
    }
    try {
      assertPatchResponseCorrelation(value, correlation);
    } catch {
      return invalidMutationResponse(definition.id, response, 'response-correlation-invalid');
    }
  }
  const parsed = JsonValueSchema.safeParse(value);
  if (!parsed.success) {
    return invalidMutationResponse(definition.id, response, 'response-value-invalid');
  }
  return successResult(definition.id, parsed.data);
}

export const parseCustomerStatusWriteResponse = parseCustomerStatusesWriteResponse;
export const parseCustomerStatusesMutationResponse = parseCustomerStatusesWriteResponse;
export const parseCustomerStatusesResponse = parseCustomerStatusesWriteResponse;
export const parseCustomerConfigStatusesWriteResponse = parseCustomerStatusesWriteResponse;
export const parseCustomerConfigStatusesResponse = parseCustomerStatusesWriteResponse;

function transportMutationFailure(error: unknown): NormalizedError {
  const rawStatus =
    error instanceof Error ? (error as Error & { status?: unknown }).status : undefined;
  const status =
    typeof rawStatus === 'number' && rawStatus >= 0 && rawStatus <= 599 ? rawStatus : undefined;
  if (status === 401 || status === 403) {
    return transportResultError(
      ERROR_CODES.AUTHENTICATION_ERROR,
      false,
      status,
      status === 403 ? 'upstream-rights' : 'upstream-authentication',
    );
  }
  if (status === 402) {
    return transportResultError(
      ERROR_CODES.FEATURE_UNAVAILABLE,
      false,
      status,
      'upstream-tariff-unavailable',
    );
  }
  if (status === 400 || status === 422) {
    return transportResultError(ERROR_CODES.VALIDATION_ERROR, false, status, 'upstream-validation');
  }
  const code = errorCodeFromUnknown(error);
  if (code === ERROR_CODES.FEATURE_UNAVAILABLE) {
    return transportResultError(code, false, status, 'upstream-feature-unavailable');
  }
  return transportResultError(
    ERROR_CODES.UNKNOWN_OUTCOME,
    true,
    status,
    status === 408 || (status !== undefined && status >= 500)
      ? 'mutation-dispatch-ambiguous-failure'
      : 'mutation-dispatch-failure',
  );
}

function validatedMaxBatchSize(options: CustomerStatusesWriteHandlerOptions | undefined): number {
  const maximum = options?.maxBatchSize ?? CUSTOMER_STATUSES_WRITE_BATCH_MAX;
  if (
    !Number.isSafeInteger(maximum) ||
    maximum < 1 ||
    maximum > CUSTOMER_STATUSES_WRITE_BATCH_MAX
  ) {
    throw new TypeError(
      `customer status batch max must be between 1 and ${CUSTOMER_STATUSES_WRITE_BATCH_MAX}`,
    );
  }
  return maximum;
}

export function createCustomerStatusesWriteWorkflowHandlers(
  transport: ExecutorTransport,
  options?: CustomerStatusesWriteHandlerOptions,
  composedRegistry?: Registry,
): CustomerStatusesWriteWorkflowHandlers {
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
      const responseCorrelation =
        normalized.correlation ?? patchResponseCorrelation(baseDefinition.id, normalized.arguments);
      const body = normalized.arguments['body'];

      if (Array.isArray(body) && body.length > maximum) {
        throw new ExecutorValidationError(
          `customer status batch contains more than ${maximum} items`,
        );
      }
      const request = compileCustomerStatusesWriteRequest(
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
          result: parseCustomerStatusesWriteResponse(
            baseDefinition.id,
            response,
            responseCorrelation,
          ),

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

export const createCustomerStatusWriteWorkflowHandlers =
  createCustomerStatusesWriteWorkflowHandlers;
export const createCustomerStatusesMutationWorkflowHandlers =
  createCustomerStatusesWriteWorkflowHandlers;
export const createCustomerStatusesWorkflowHandlers = createCustomerStatusesWriteWorkflowHandlers;
export const createCustomerConfigStatusesWriteWorkflowHandlers =
  createCustomerStatusesWriteWorkflowHandlers;
export const createCustomerConfigStatusesWorkflowHandlers =
  createCustomerStatusesWriteWorkflowHandlers;

export type CustomerStatusesWriteComposition = {
  readonly registry: Registry;
  readonly customWorkflowHandlers: CustomerStatusesWriteWorkflowHandlers;
  readonly mutationFieldExtractors: MutationFieldExtractors;
};
export type CustomerStatusWriteComposition = CustomerStatusesWriteComposition;
export type CustomerStatusesMutationComposition = CustomerStatusesWriteComposition;

export function composeCustomerStatusesWrite(
  registry: Registry,
  transport: ExecutorTransport,
  options?: CustomerStatusesWriteHandlerOptions,
  overlayInput: unknown = customerStatusesWriteOverlayProjection,
): CustomerStatusesWriteComposition {
  const composedRegistry = composeCustomerStatusesWriteRegistry(registry, overlayInput);
  return Object.freeze({
    registry: composedRegistry,
    customWorkflowHandlers: createCustomerStatusesWriteWorkflowHandlers(
      transport,
      options,
      composedRegistry,
    ),
    mutationFieldExtractors: customerStatusesWriteMutationFieldExtractors,
  });
}

export const composeCustomerStatusWrite = composeCustomerStatusesWrite;
export const composeCustomerStatusesMutation = composeCustomerStatusesWrite;
export const composeCustomerStatuses = composeCustomerStatusesWrite;
export const composeCustomerConfigStatusesWrite = composeCustomerStatusesWrite;
export const composeCustomerConfigStatuses = composeCustomerStatusesWrite;
export const composeCustomerStatusesWriteOperations = composeCustomerStatusesWrite;
