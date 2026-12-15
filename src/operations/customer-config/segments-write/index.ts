import {
  OperationIdSchema,
  operationIdentityFromId,
  type OperationId,
} from '../../../contracts/operation.js';
import type { RiskClassification } from '../../../contracts/risk.js';
import { JsonValueSchema } from '../../../contracts/request.js';
import {
  ERROR_CODES,
  errorResult,
  successResult,
  type NormalizedError,
  type ResultEnvelope,
} from '../../../contracts/result.js';
import type { AccountId } from '../../../contracts/account.js';
import {
  errorCodeFromUnknown,
  executorError,
  ExecutorValidationError,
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
  CUSTOMER_SEGMENTS_MAX_AVAILABLE_PRODUCTS_PRICE_TYPES,
  CUSTOMER_SEGMENTS_MAX_CUSTOM_FIELDS,
  CUSTOMER_SEGMENTS_MAX_CUSTOM_FIELD_VALUES,
  CUSTOMER_SEGMENTS_MAX_PROPERTIES,
  CUSTOMER_SEGMENTS_MAX_REQUEST_ID_LENGTH,
  CUSTOMER_SEGMENTS_MAX_TEXT_LENGTH,
  customerSegmentsCreateId,
  customerSegmentsDeleteByIdId,
  customerSegmentsUpdateByIdId,
  customerSegmentsWriteOverlayProjection,
} from './overlay.js';

export {
  CUSTOMER_SEGMENT_BY_ID_PATH,
  CUSTOMER_SEGMENT_CREATE_PATH,
  CUSTOMER_SEGMENT_DELETE_BY_ID_PATH,
  CUSTOMER_SEGMENT_UPDATE_BY_ID_PATH,
  CUSTOMER_SEGMENTS_CREATE_PATH,
  CUSTOMER_SEGMENTS_DELETE_BY_ID_PATH,
  CUSTOMER_SEGMENTS_MAX_AVAILABLE_PRODUCTS_PRICE_TYPES,
  CUSTOMER_SEGMENTS_MAX_CUSTOM_FIELDS,
  CUSTOMER_SEGMENTS_MAX_CUSTOM_FIELD_VALUES,
  CUSTOMER_SEGMENTS_MAX_PROPERTIES,
  CUSTOMER_SEGMENTS_MAX_REQUEST_ID_LENGTH,
  CUSTOMER_SEGMENTS_MAX_TEXT_LENGTH,
  CUSTOMER_SEGMENTS_PATH,
  CUSTOMER_SEGMENTS_UPDATE_BY_ID_PATH,
  CustomerSegments_create,
  CustomerSegments_deleteById,
  CustomerSegments_updateById,
  customerConfigSegmentsOperationIds,
  customerConfigSegmentsOverlayOperations,
  customerConfigSegmentsOverlayProjection,
  customerConfigSegmentsWriteOperationIds,
  customerSegmentCreate,
  customerSegmentCreateBodySchema,
  customerSegmentCreateId,
  customerSegmentCreateOperationId,
  customerSegmentCreateItemSchema,
  customerSegmentDeleteById,
  customerSegmentDeleteByIdId,
  customerSegmentDeleteByIdOperationId,
  customerSegmentMutationOperationIds,
  customerSegmentOperationIds,
  customerSegmentsOperationIds,
  customerConfigOperationIds,
  customerSegmentUpdateById,
  customerSegmentUpdateByIdBodySchema,
  customerSegmentUpdateByIdId,
  customerSegmentUpdateByIdOperationId,
  customerSegmentWriteOverlayOperations,
  customerSegmentWriteOverlayProjection,
  customerSegmentsCreate,
  customerSegmentsCreateBodySchema,
  customerSegmentsCreateId,
  customerSegmentsCreateOperationId,
  customerSegmentsCreateRequestBodySchema,
  customerSegmentsDeleteById,
  customerSegmentsDeleteByIdId,
  customerSegmentsDeleteByIdOperationId,
  customerSegmentsMutationOperationIds,
  customerSegmentsMutationOverlayOperations,
  customerSegmentsOverlayOperations,
  customerSegmentsOverlayProjection,
  customerSegmentsOverlay,
  customerSegmentsUpdateById,
  customerSegmentsUpdateByIdBodySchema,
  customerSegmentsUpdateByIdId,
  customerSegmentsUpdateByIdOperationId,
  customerSegmentsUpdateByIdRequestBodySchema,
  customerSegmentsWriteOperationIds,
  customerSegmentsWriteOverlayOperations,
  customerSegmentsWriteOverlayProjection,
  customerSegmentsWriteOverlay,
} from './overlay.js';

const MAX_SAFE_ID = Number.MAX_SAFE_INTEGER;
const JSON_MEDIA_TYPE = 'application/json';
const HAL_JSON_MEDIA_TYPE = 'application/hal+json';

export type CustomerSegmentsWriteOperationDefinition = {
  readonly id: OperationId;
  readonly request: {
    readonly parameters: readonly RegistryParameter[];
    readonly body: RegistryRequestBody | null;
    readonly inputSchema: JsonSchema;
  };
  readonly response: RegistryResponseProjection;
};
export type CustomerSegmentWriteOperationDefinition = CustomerSegmentsWriteOperationDefinition;
export type CustomerSegmentsMutationOperationDefinition = CustomerSegmentsWriteOperationDefinition;
export type CustomerSegmentsWriteResponseValidator = (value: unknown) => ValidationResult;
export type CustomerSegmentWriteResponseValidator = CustomerSegmentsWriteResponseValidator;
export type CustomerSegmentsWriteWorkflowHandlers = Readonly<Record<string, CustomWorkflowHandler>>;
export type CustomerSegmentWriteWorkflowHandlers = CustomerSegmentsWriteWorkflowHandlers;
export type CustomerSegmentsWriteHandlerOptions = Record<never, never>;
export type CustomerSegmentWriteHandlerOptions = CustomerSegmentsWriteHandlerOptions;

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

const linksSchema: JsonSchema = {
  type: 'object',
  maxProperties: CUSTOMER_SEGMENTS_MAX_PROPERTIES,
  additionalProperties: true,
};

const responseCustomFieldValueSchema: JsonSchema = {
  allOf: [
    {
      type: 'object',
      properties: {
        enum_code: { type: 'string', minLength: 1, maxLength: CUSTOMER_SEGMENTS_MAX_TEXT_LENGTH },
        enum_id: positiveIdSchema,
        value: {
          anyOf: [
            { type: 'string', minLength: 1, maxLength: CUSTOMER_SEGMENTS_MAX_TEXT_LENGTH },
            { type: 'integer', minimum: -2_147_483_648, maximum: 2_147_483_647 },
            { type: 'boolean' },
          ],
        },
      },
      additionalProperties: true,
      maxProperties: CUSTOMER_SEGMENTS_MAX_PROPERTIES,
    },
    {
      anyOf: [{ required: ['value'] }, { required: ['enum_id'] }, { required: ['enum_code'] }],
    },
  ],
};
const responseCustomFieldSchema: JsonSchema = {
  allOf: [
    {
      type: 'object',
      properties: {
        field_code: {
          anyOf: [
            { type: 'string', minLength: 1, maxLength: CUSTOMER_SEGMENTS_MAX_TEXT_LENGTH },
            { type: 'null' },
          ],
        },
        field_id: positiveIdSchema,
        field_name: {
          type: 'string',
          minLength: 1,
          maxLength: CUSTOMER_SEGMENTS_MAX_TEXT_LENGTH,
        },
        field_type: {
          type: 'string',
          minLength: 1,
          maxLength: CUSTOMER_SEGMENTS_MAX_TEXT_LENGTH,
        },
        values: {
          type: 'array',
          minItems: 0,
          maxItems: CUSTOMER_SEGMENTS_MAX_CUSTOM_FIELD_VALUES,
          items: responseCustomFieldValueSchema,
        },
      },
      required: ['values'],
      additionalProperties: true,
      maxProperties: CUSTOMER_SEGMENTS_MAX_PROPERTIES,
    },
    {
      anyOf: [
        { required: ['field_id'] },
        {
          required: ['field_code'],
          properties: {
            field_code: {
              type: 'string',
              minLength: 1,
              maxLength: CUSTOMER_SEGMENTS_MAX_TEXT_LENGTH,
            },
          },
        },
      ],
    },
  ],
};

const segmentResponseSchema: JsonSchema = objectSchema(
  {
    _links: linksSchema,
    account_id: positiveIdSchema,
    available_products_price_types: {
      anyOf: [
        {
          type: 'array',
          minItems: 0,
          maxItems: CUSTOMER_SEGMENTS_MAX_AVAILABLE_PRODUCTS_PRICE_TYPES,
          items: positiveIdSchema,
        },
        { type: 'null' },
      ],
    },
    color: { type: 'string', minLength: 1, maxLength: CUSTOMER_SEGMENTS_MAX_TEXT_LENGTH },
    created_at: {
      type: 'integer',
      format: 'int64',
      minimum: 0,
      maximum: MAX_SAFE_ID,
    },
    customers_count: {
      type: 'integer',
      format: 'int64',
      minimum: 0,
      maximum: MAX_SAFE_ID,
    },
    custom_fields_values: {
      anyOf: [
        {
          type: 'array',
          maxItems: CUSTOMER_SEGMENTS_MAX_CUSTOM_FIELDS,
          items: responseCustomFieldSchema,
        },
        { type: 'null' },
      ],
    },
    id: positiveIdSchema,
    name: { type: 'string', minLength: 1, maxLength: CUSTOMER_SEGMENTS_MAX_TEXT_LENGTH },
    request_id: {
      type: 'string',
      minLength: 1,
      maxLength: CUSTOMER_SEGMENTS_MAX_REQUEST_ID_LENGTH,
    },
    updated_at: {
      type: 'integer',
      format: 'int64',
      minimum: 0,
      maximum: MAX_SAFE_ID,
    },
  },
  ['id'],
  true,
  CUSTOMER_SEGMENTS_MAX_PROPERTIES,
);

const createResponseSchema = segmentResponseSchema;
const objectResponseSchema: JsonSchema = objectSchema(
  {},
  [],
  true,
  CUSTOMER_SEGMENTS_MAX_PROPERTIES,
);

export const customerSegmentsCreateResponseSchema = createResponseSchema;
export const customerSegmentCreateResponseSchema = createResponseSchema;
export const customerSegmentsUpdateByIdResponseSchema = segmentResponseSchema;
export const customerSegmentUpdateByIdResponseSchema = segmentResponseSchema;
export const customerSegmentsDeleteByIdResponseSchema = objectResponseSchema;
export const customerSegmentDeleteByIdResponseSchema = objectResponseSchema;
export const customerSegmentsMutationResponseSchema = objectResponseSchema;

const createResponse: RegistryResponseProjection = {
  mediaType: HAL_JSON_MEDIA_TYPE,
  schema: createResponseSchema,
};
const updateResponse: RegistryResponseProjection = {
  mediaType: HAL_JSON_MEDIA_TYPE,
  schema: segmentResponseSchema,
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

export const customerSegmentsCreateRisk = createRisk;
export const customerSegmentsUpdateByIdRisk = updateRisk;
export const customerSegmentsDeleteByIdRisk = deleteRisk;
export const customerSegmentCreateRisk = createRisk;
export const customerSegmentUpdateByIdRisk = updateRisk;
export const customerSegmentDeleteByIdRisk = deleteRisk;

const idParameter = pathParameter('id');

function definitionsForOverlay(
  overlay: NormalizedOverlay,
): readonly CustomerSegmentsWriteOperationDefinition[] {
  const expected = [
    customerSegmentsCreateId,
    customerSegmentsUpdateByIdId,
    customerSegmentsDeleteByIdId,
  ].sort();
  const actual = Object.keys(overlay.operations).sort();
  if (expected.length !== actual.length || expected.some((id, index) => id !== actual[index])) {
    throw new Error('customer segment write overlay must contain exactly the operations');
  }
  for (const operationId of expected) {
    if (overlay.operations[operationId]?.rawBody !== false) {
      throw new Error(
        `customer segment write overlay RAW_BODY projection is invalid: ${operationId}`,
      );
    }
  }
  const createBody = overlay.operations[customerSegmentsCreateId]?.requestBodySchema;
  const updateBody = overlay.operations[customerSegmentsUpdateByIdId]?.requestBodySchema;
  if (createBody === undefined || typeof createBody === 'boolean') {
    throw new Error('customer segment create overlay request body schema is missing');
  }
  if (updateBody === undefined || typeof updateBody === 'boolean') {
    throw new Error('customer segment update overlay request body schema is missing');
  }
  if (overlay.operations[customerSegmentsDeleteByIdId]?.requestBodySchema !== undefined) {
    throw new Error('customer segment delete-by-id must remain bodyless');
  }
  return [
    {
      id: customerSegmentsCreateId,
      request: {
        parameters: [],
        body: jsonBody(createBody),
        inputSchema: objectSchema({ body: createBody }, ['body'], false, 1),
      },
      response: createResponse,
    },
    {
      id: customerSegmentsUpdateByIdId,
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
      id: customerSegmentsDeleteByIdId,
      request: {
        parameters: [idParameter],
        body: null,
        inputSchema: objectSchema({ id: positiveIdSchema }, ['id'], false, 1),
      },
      response: objectResponse,
    },
  ];
}

export function normalizeCustomerSegmentsWriteOverlay(
  input: unknown = customerSegmentsWriteOverlayProjection,
): NormalizedOverlay {
  const normalized = normalizeOverlay(input, 't17b-customer-config-segments-write');
  definitionsForOverlay(normalized);
  return normalized;
}

export const normalizeCustomerSegmentWriteOverlay = normalizeCustomerSegmentsWriteOverlay;
export const normalizeCustomerSegmentsMutationOverlay = normalizeCustomerSegmentsWriteOverlay;
export const normalizeCustomerConfigSegmentsWriteOverlay = normalizeCustomerSegmentsWriteOverlay;

const defaultOverlay = normalizeCustomerSegmentsWriteOverlay();
const definitions = definitionsForOverlay(defaultOverlay);

function keyed<T extends { readonly id: string }>(
  items: readonly T[],
): Readonly<Record<string, T>> {
  const result: Record<string, T> = {};
  for (const item of items) result[item.id] = item;
  return Object.freeze(result);
}

export const customerSegmentsWriteOperationDefinitions = keyed(definitions);
export const customerSegmentWriteOperationDefinitions = customerSegmentsWriteOperationDefinitions;
export const customerSegmentsMutationOperationDefinitions =
  customerSegmentsWriteOperationDefinitions;
export const customerSegmentsOperationDefinitions = customerSegmentsWriteOperationDefinitions;
export const customerSegmentOperationDefinitions = customerSegmentsWriteOperationDefinitions;
export const customerConfigOperationDefinitions = customerSegmentsWriteOperationDefinitions;
export const customerConfigSegmentsWriteOperationDefinitions =
  customerSegmentsWriteOperationDefinitions;

export const customerSegmentsWriteArgumentSchemas = Object.freeze(
  Object.fromEntries(
    definitions.map((definition) => [definition.id, definition.request.inputSchema]),
  ),
) as Readonly<Record<string, JsonSchema>>;
export const customerSegmentWriteArgumentSchemas = customerSegmentsWriteArgumentSchemas;
export const customerSegmentsMutationArgumentSchemas = customerSegmentsWriteArgumentSchemas;
export const customerSegmentsArgumentSchemas = customerSegmentsWriteArgumentSchemas;
export const customerSegmentArgumentSchemas = customerSegmentsWriteArgumentSchemas;
export const customerConfigArgumentSchemas = customerSegmentsWriteArgumentSchemas;
export const customerConfigSegmentsWriteArgumentSchemas = customerSegmentsWriteArgumentSchemas;

export const customerSegmentsWriteResponseValidators = Object.freeze(
  Object.fromEntries(
    definitions.map((definition) => [
      definition.id,
      (value: unknown) => validateJsonValue(value, definition.response.schema),
    ]),
  ),
) as Readonly<Record<string, CustomerSegmentsWriteResponseValidator>>;
export const customerSegmentWriteResponseValidators = customerSegmentsWriteResponseValidators;
export const customerSegmentsMutationResponseValidators = customerSegmentsWriteResponseValidators;
export const customerSegmentsResponseValidators = customerSegmentsWriteResponseValidators;
export const customerSegmentResponseValidators = customerSegmentsWriteResponseValidators;
export const customerConfigResponseValidators = customerSegmentsWriteResponseValidators;
export const customerConfigSegmentsWriteResponseValidators =
  customerSegmentsWriteResponseValidators;

export function customerSegmentsWriteOperationDefinition(
  operationId: unknown,
): CustomerSegmentsWriteOperationDefinition {
  const parsed = OperationIdSchema.safeParse(operationId);
  if (!parsed.success) throw new TypeError('customer segment write operation ID is invalid');
  const definition = customerSegmentsWriteOperationDefinitions[parsed.data];
  if (definition === undefined) {
    throw new TypeError(`customer segment write operation is not defined: ${parsed.data}`);
  }
  return definition;
}

export const customerSegmentWriteOperationDefinition = customerSegmentsWriteOperationDefinition;
export const customerSegmentsMutationOperationDefinition = customerSegmentsWriteOperationDefinition;
export const customerSegmentOperationDefinition = customerSegmentsWriteOperationDefinition;
export const customerConfigSegmentsWriteOperationDefinition =
  customerSegmentsWriteOperationDefinition;

function definitionPath(definition: CustomerSegmentsWriteOperationDefinition): string {
  return operationIdentityFromId(definition.id).path;
}

function expectedRisk(operationId: OperationId): RiskClassification {
  if (operationId === customerSegmentsCreateId) return createRisk;
  if (operationId === customerSegmentsUpdateByIdId) return updateRisk;
  return deleteRisk;
}

export function composeCustomerSegmentsWriteOperation(
  operation: RegistryOperation,
  definition: CustomerSegmentsWriteOperationDefinition,
): RegistryOperation {
  if (operation.metadata.id !== definition.id) {
    throw new Error(`customer segment write definition does not match ${operation.metadata.id}`);
  }
  const identity = operationIdentityFromId(definition.id);
  const risk = expectedRisk(definition.id);
  if (
    !operation.dispatchable ||
    identity.product !== 'amocrm' ||
    identity.service !== 'crm' ||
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
    throw new Error(`customer segment write operation risk or path is not owned: ${definition.id}`);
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

export const composeCustomerSegmentWriteOperation = composeCustomerSegmentsWriteOperation;
export const composeCustomerSegmentsMutationOperation = composeCustomerSegmentsWriteOperation;
export const composeCustomerConfigSegmentsWriteOperation = composeCustomerSegmentsWriteOperation;

export function composeCustomerSegmentsWriteRegistry(
  registry: Registry,
  overlayInput: unknown = customerSegmentsWriteOverlayProjection,
): Registry {
  const overlay = normalizeCustomerSegmentsWriteOverlay(overlayInput);
  const operations: Record<string, RegistryOperation> = { ...registry.operations };
  for (const definition of definitionsForOverlay(overlay)) {
    const operation = operations[definition.id];
    if (operation === undefined) {
      throw new Error(`customer segment write operation is missing: ${definition.id}`);
    }
    operations[definition.id] = composeCustomerSegmentsWriteOperation(operation, definition);
  }
  return { ...registry, operations };
}

export const composeCustomerSegmentWriteRegistry = composeCustomerSegmentsWriteRegistry;
export const composeCustomerSegmentsMutationRegistry = composeCustomerSegmentsWriteRegistry;
export const composeCustomerConfigSegmentsWriteRegistry = composeCustomerSegmentsWriteRegistry;

export const CUSTOMER_SEGMENT_DELETE_ACTION_FIELD_PATH = '/action';
export const CUSTOMER_SEGMENTS_DELETE_ACTION_FIELD_PATH = CUSTOMER_SEGMENT_DELETE_ACTION_FIELD_PATH;

export function extractCustomerSegmentsWriteMutationFieldPaths(
  argumentsValue: unknown,
  operation: RegistryOperation,
): readonly string[] {
  if (operation.metadata.id === customerSegmentsDeleteByIdId) {
    return normalizeMutatedFieldPaths([CUSTOMER_SEGMENT_DELETE_ACTION_FIELD_PATH]);
  }
  return normalizeMutatedFieldPaths(collectBodyMutatedFieldPaths(argumentsValue));
}

export const extractCustomerSegmentWriteMutationFieldPaths =
  extractCustomerSegmentsWriteMutationFieldPaths;
export const customerSegmentsMutationFieldPaths = extractCustomerSegmentsWriteMutationFieldPaths;

export const customerSegmentsWriteMutationFieldExtractors: Readonly<
  Record<string, MutationFieldExtractor>
> = Object.freeze({
  [customerSegmentsCreateId]: extractCustomerSegmentsWriteMutationFieldPaths,
  [customerSegmentsUpdateByIdId]: extractCustomerSegmentsWriteMutationFieldPaths,
  [customerSegmentsDeleteByIdId]: extractCustomerSegmentsWriteMutationFieldPaths,
});
export const customerSegmentWriteMutationFieldExtractors =
  customerSegmentsWriteMutationFieldExtractors;
export const customerSegmentsMutationFieldExtractors = customerSegmentsWriteMutationFieldExtractors;
export const customerConfigSegmentsWriteMutationFieldExtractors =
  customerSegmentsWriteMutationFieldExtractors;
export const mutationFieldExtractors: MutationFieldExtractors =
  customerSegmentsWriteMutationFieldExtractors;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function assertArguments(value: unknown, schema: JsonSchema): Record<string, unknown> {
  if (!validateJsonValue(value, schema).success || !isRecord(value)) {
    throw new ExecutorValidationError('customer segment write arguments are invalid');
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
    throw new ExecutorValidationError(`customer segment ${name} must be a positive safe integer`);
  }
  return value;
}

function compilePath(
  definition: CustomerSegmentsWriteOperationDefinition,
  args: Record<string, unknown>,
): string {
  let path = definitionPath(definition);
  for (const parameter of definition.request.parameters) {
    if (parameter.location !== 'path') continue;
    if (!Object.hasOwn(args, parameter.name) || args[parameter.name] === undefined) {
      throw new ExecutorValidationError(
        `customer segment path parameter ${parameter.name} is missing`,
      );
    }
    path = path.replaceAll(
      `{${parameter.name}}`,
      encodeURIComponent(String(assertSafeId(args[parameter.name], parameter.name))),
    );
  }
  if (path.includes('{') || path.includes('}')) {
    throw new ExecutorValidationError('customer segment write path is unresolved');
  }
  return path;
}

function serializeBody(value: unknown): string {
  try {
    const serialized = JSON.stringify(value);
    if (serialized === undefined) throw new Error('undefined');
    return serialized;
  } catch {
    throw new ExecutorValidationError('customer segment request body cannot be serialized');
  }
}

function effectiveDefinition(
  definition: CustomerSegmentsWriteOperationDefinition,
  composedOperation: RegistryOperation | undefined,
): CustomerSegmentsWriteOperationDefinition {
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

export type CustomerSegmentPatchResponseCorrelation = {
  readonly responseShape: 'entity';
  readonly targetId: number;
  readonly requestId?: string;
};
export type CustomerSegmentsWriteResponseCorrelation = CustomerSegmentPatchResponseCorrelation;

function assertRequestId(value: unknown): string {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.length > CUSTOMER_SEGMENTS_MAX_REQUEST_ID_LENGTH
  ) {
    throw new ExecutorValidationError('customer segment request_id is invalid');
  }
  return value;
}

function patchResponseCorrelation(
  operationId: OperationId,
  argumentsValue: Record<string, unknown>,
): CustomerSegmentPatchResponseCorrelation | undefined {
  if (operationId !== customerSegmentsUpdateByIdId) return undefined;
  const targetId = assertSafeId(argumentsValue['id'], 'target id');
  const body = argumentsValue['body'];
  if (!isRecord(body)) throw new ExecutorValidationError('customer segment patch body is invalid');
  const requestId = body['request_id'];
  return {
    responseShape: 'entity',
    targetId,
    ...(requestId === undefined ? {} : { requestId: assertRequestId(requestId) }),
  };
}

function normalizedMutationArguments(
  definition: CustomerSegmentsWriteOperationDefinition,
  value: unknown,
): Record<string, unknown> {
  return assertArguments(value, definition.request.inputSchema);
}

export function compileCustomerSegmentsWriteRequest(
  operationId: unknown,
  argumentsValue: unknown,
  accountId: AccountId,
  signal: AbortSignal,
  composedOperation?: RegistryOperation,
): TransportRequest {
  const baseDefinition = customerSegmentsWriteOperationDefinition(operationId);
  const definition = effectiveDefinition(baseDefinition, composedOperation);
  const normalized = normalizedMutationArguments(definition, argumentsValue);
  const identity = operationIdentityFromId(definition.id);
  if (identity.method !== 'POST' && identity.method !== 'PATCH' && identity.method !== 'DELETE') {
    throw new ExecutorValidationError('customer segment write operation method is not callable');
  }
  const requestBody = definition.request.body;
  const body = requestBody === null ? undefined : serializeBody(normalized['body']);
  return {
    accountId,
    method: identity.method,
    path: compilePath(definition, normalized),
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

export const compileCustomerSegmentWriteRequest = compileCustomerSegmentsWriteRequest;
export const compileCustomerSegmentsMutationRequest = compileCustomerSegmentsWriteRequest;
export const compileCustomerSegmentsRequest = compileCustomerSegmentsWriteRequest;
export const compileCustomerConfigSegmentsWriteRequest = compileCustomerSegmentsWriteRequest;
export const compileCustomerConfigSegmentsRequest = compileCustomerSegmentsWriteRequest;

function mediaTypeMatches(actual: string | null, expected: string): boolean {
  if (actual === null) return false;
  const normalized = actual.split(';', 1)[0]?.trim().toLowerCase();
  if (normalized === expected.toLowerCase()) return true;
  return expected === JSON_MEDIA_TYPE && normalized === HAL_JSON_MEDIA_TYPE;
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

function assertPatchResponseCorrelation(
  value: unknown,
  correlation: CustomerSegmentPatchResponseCorrelation,
): void {
  if (!isRecord(value) || value['id'] !== correlation.targetId) {
    throw new TypeError('customer segment patch response target does not match the request');
  }
  if (correlation.requestId !== undefined && value['request_id'] !== correlation.requestId) {
    throw new TypeError('customer segment patch response request_id does not match the request');
  }
}

export function parseCustomerSegmentsWriteResponse(
  operationId: unknown,
  response: BoundedHttpResponse,
  correlation?: CustomerSegmentPatchResponseCorrelation,
): ResultEnvelope {
  const definition = customerSegmentsWriteOperationDefinition(operationId);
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
  if (!mediaTypeMatches(response.headers.get('content-type'), definition.response.mediaType)) {
    return invalidMutationResponse(definition.id, response, 'response-media-type-invalid');
  }
  let value: unknown;
  try {
    value = response.json();
  } catch {
    return invalidMutationResponse(definition.id, response, 'response-json-invalid');
  }
  const validator = customerSegmentsWriteResponseValidators[definition.id];
  if (validator === undefined || !validator(value).success) {
    return invalidMutationResponse(definition.id, response, 'response-schema-invalid');
  }
  if (definition.id === customerSegmentsUpdateByIdId) {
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

export const parseCustomerSegmentWriteResponse = parseCustomerSegmentsWriteResponse;
export const parseCustomerSegmentsMutationResponse = parseCustomerSegmentsWriteResponse;
export const parseCustomerSegmentsResponse = parseCustomerSegmentsWriteResponse;
export const parseCustomerConfigSegmentsWriteResponse = parseCustomerSegmentsWriteResponse;
export const parseCustomerConfigSegmentsResponse = parseCustomerSegmentsWriteResponse;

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

export function createCustomerSegmentsWriteWorkflowHandlers(
  transport: ExecutorTransport,
  _options?: CustomerSegmentsWriteHandlerOptions,
  composedRegistry?: Registry,
): CustomerSegmentsWriteWorkflowHandlers {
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
      const responseCorrelation = patchResponseCorrelation(baseDefinition.id, normalized);
      const request = compileCustomerSegmentsWriteRequest(
        baseDefinition.id,
        normalized,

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
          result: parseCustomerSegmentsWriteResponse(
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

export const createCustomerSegmentWriteWorkflowHandlers =
  createCustomerSegmentsWriteWorkflowHandlers;
export const createCustomerSegmentsMutationWorkflowHandlers =
  createCustomerSegmentsWriteWorkflowHandlers;
export const createCustomerSegmentsWorkflowHandlers = createCustomerSegmentsWriteWorkflowHandlers;
export const createCustomerConfigSegmentsWriteWorkflowHandlers =
  createCustomerSegmentsWriteWorkflowHandlers;
export const createCustomerConfigSegmentsWorkflowHandlers =
  createCustomerSegmentsWriteWorkflowHandlers;

export type CustomerSegmentsWriteComposition = {
  readonly registry: Registry;
  readonly customWorkflowHandlers: CustomerSegmentsWriteWorkflowHandlers;
  readonly mutationFieldExtractors: MutationFieldExtractors;
};
export type CustomerSegmentWriteComposition = CustomerSegmentsWriteComposition;
export type CustomerSegmentsMutationComposition = CustomerSegmentsWriteComposition;

export function composeCustomerSegmentsWrite(
  registry: Registry,
  transport: ExecutorTransport,
  options?: CustomerSegmentsWriteHandlerOptions,
  overlayInput: unknown = customerSegmentsWriteOverlayProjection,
): CustomerSegmentsWriteComposition {
  const composedRegistry = composeCustomerSegmentsWriteRegistry(registry, overlayInput);
  return Object.freeze({
    registry: composedRegistry,
    customWorkflowHandlers: createCustomerSegmentsWriteWorkflowHandlers(
      transport,
      options,
      composedRegistry,
    ),
    mutationFieldExtractors: customerSegmentsWriteMutationFieldExtractors,
  });
}

export const composeCustomerSegmentWrite = composeCustomerSegmentsWrite;
export const composeCustomerSegmentsMutation = composeCustomerSegmentsWrite;
export const composeCustomerSegments = composeCustomerSegmentsWrite;
export const composeCustomerConfigSegmentsWrite = composeCustomerSegmentsWrite;
export const composeCustomerConfigSegments = composeCustomerSegmentsWrite;
export const composeCustomerSegmentsWriteOperations = composeCustomerSegmentsWrite;
