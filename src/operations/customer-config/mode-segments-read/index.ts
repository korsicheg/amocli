import {
  OperationIdSchema,
  operationIdentityFromId,
  RetryPolicySchema,
  type OperationId,
  type RetryPolicy,
  type RiskClassification,
} from '../../../contracts/index.js';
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
  CUSTOMER_MODE_VALUES,
  customerConfigModeSegmentsOperationIds,
  customerConfigModeSegmentsOverlayProjection,
  customerSegmentsGetByIdId,
  customerSegmentsListId,
  customersModeSetModeId,
  type CustomerMode,
} from './overlay.js';

export {
  CUSTOMER_MODE_PATH,
  CUSTOMER_MODE_VALUES,
  CUSTOMER_SEGMENT_BY_ID_PATH,
  CUSTOMER_SEGMENTS_LIST_PATH,
  CustomerSegments_getById,
  CustomerSegments_list,
  CustomersMode_setMode,
  customerConfigModeSegmentsOperationIds,
  customerConfigModeSegmentsOverlayOperations,
  customerConfigModeSegmentsOverlayProjection,
  customerConfigOperationIds,
  customerConfigOverlayOperations,
  customerConfigOverlayProjection,
  customerModeBodySchema,
  customerModeId,
  customerModeOperationIds,
  customerModeOverlayOperations,
  customerModeOverlayProjection,
  customerModeSegmentsOperationIds,
  customerModeSegmentsOverlayOperations,
  customerModeSegmentsOverlayProjection,
  customerModeSetModeId,
  customerModes,
  customerSegmentsGetByIdId,
  customerSegmentsListId,
  customerSegmentsOperationIds,
  customerSegmentsOverlayOperations,
  customerSegmentsOverlayProjection,
  customersModeSetModeBodySchema,
  customersModeSetModeId,
  type CustomerMode,
} from './overlay.js';

const MAX_SAFE_ID = Number.MAX_SAFE_INTEGER;
const MAX_INT32 = 2_147_483_647;
const MIN_INT32 = -2_147_483_648;
const MAX_LIST_LIMIT = 250;
const MAX_RESPONSE_ITEMS = MAX_LIST_LIMIT;
const MAX_CUSTOM_FIELDS = 30;
const MAX_CUSTOM_FIELD_VALUES = 100;
const MAX_AVAILABLE_PRODUCTS_PRICE_TYPES = 100;
const MAX_LINK_PROPERTIES = 64;
const MAX_TEXT_LENGTH = 4096;
const JSON_MEDIA_TYPE = 'application/json';
const HAL_JSON_MEDIA_TYPE = 'application/hal+json';

export type CustomerConfigModeSegmentsQueryStyle = 'scalar';
export type CustomerConfigOperationDefinition = {
  readonly id: OperationId;
  readonly request: {
    readonly parameters: readonly RegistryParameter[];
    readonly body: RegistryRequestBody | null;
    readonly inputSchema: JsonSchema;
    readonly queryStyle: CustomerConfigModeSegmentsQueryStyle;
  };
  readonly response: RegistryResponseProjection;
  readonly risk: RiskClassification;
};
export type CustomerModeSegmentsOperationDefinition = CustomerConfigOperationDefinition;
export type CustomerConfigModeSegmentsOperationDefinition = CustomerConfigOperationDefinition;
export type CustomerResponseValidator = (value: unknown) => ValidationResult;
export type CustomerConfigResponseValidator = CustomerResponseValidator;
export type CustomerModeSegmentsResponseValidator = CustomerResponseValidator;
export type CustomerConfigModeSegmentsWorkflowHandlers = Readonly<
  Record<string, CustomWorkflowHandler>
>;
export type CustomerModeSegmentsWorkflowHandlers = CustomerConfigModeSegmentsWorkflowHandlers;
export type CustomerConfigWorkflowHandlers = CustomerConfigModeSegmentsWorkflowHandlers;
export type CustomerConfigHandlerOptions = Record<never, never>;
export type CustomerModeSegmentsHandlerOptions = CustomerConfigHandlerOptions;

const positiveIdSchema: JsonSchema = {
  type: 'integer',
  format: 'int64',
  minimum: 1,
  maximum: MAX_SAFE_ID,
};

const nonNegativeIdSchema: JsonSchema = {
  type: 'integer',
  format: 'int64',
  minimum: 0,
  maximum: MAX_SAFE_ID,
};

const timestampSchema = nonNegativeIdSchema;
const textSchema: JsonSchema = { type: 'string', maxLength: MAX_TEXT_LENGTH };

function nullable(schema: JsonSchema): JsonSchema {
  return { anyOf: [schema, { type: 'null' }] };
}

function objectSchema(
  properties: Readonly<Record<string, JsonSchema>>,
  required: readonly string[] = [],
  additionalProperties = false,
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

function jsonBody(schema: JsonSchema): RegistryRequestBody {
  return {
    required: true,
    mediaType: JSON_MEDIA_TYPE,
    schema,
    rawBodyUnwrapped: false,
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

const customFieldScalarSchema: JsonSchema = {
  anyOf: [
    textSchema,
    { type: 'integer', format: 'int32', minimum: MIN_INT32, maximum: MAX_INT32 },
    { type: 'boolean' },
  ],
};
const customFieldValueSchema: JsonSchema = {
  allOf: [
    objectSchema(
      {
        enum_code: textSchema,
        enum_id: positiveIdSchema,
        value: customFieldScalarSchema,
      },
      [],
      true,
      MAX_LINK_PROPERTIES,
    ),
    {
      anyOf: [{ required: ['value'] }, { required: ['enum_id'] }, { required: ['enum_code'] }],
    },
  ],
};
const customFieldSchema: JsonSchema = {
  allOf: [
    objectSchema(
      {
        field_code: nullable(textSchema),
        field_id: positiveIdSchema,
        field_name: nullable(textSchema),
        field_type: nullable(textSchema),
        values: arraySchema(customFieldValueSchema, MAX_CUSTOM_FIELD_VALUES),
      },
      ['values'],
      true,
      MAX_LINK_PROPERTIES,
    ),
    {
      anyOf: [
        { required: ['field_id'] },
        { required: ['field_code'], properties: { field_code: textSchema } },
      ],
    },
  ],
};
const customFieldsValuesSchema = nullable(arraySchema(customFieldSchema, MAX_CUSTOM_FIELDS));

const linksSchema: JsonSchema = {
  type: 'object',
  maxProperties: MAX_LINK_PROPERTIES,
  additionalProperties: true,
};

const segmentResponseProperties: Readonly<Record<string, JsonSchema>> = {
  _links: linksSchema,
  account_id: positiveIdSchema,
  available_products_price_types: nullable(
    arraySchema(positiveIdSchema, MAX_AVAILABLE_PRODUCTS_PRICE_TYPES),
  ),
  color: textSchema,
  created_at: timestampSchema,
  custom_fields_values: customFieldsValuesSchema,
  customers_count: nonNegativeIdSchema,
  id: positiveIdSchema,
  name: textSchema,
  updated_at: timestampSchema,
};
const segmentResponseItemSchema = objectSchema(
  segmentResponseProperties,
  ['id'],
  true,
  MAX_LINK_PROPERTIES,
);
const segmentListResponseSchema = objectSchema(
  {
    _embedded: objectSchema(
      {
        segments: arraySchema(segmentResponseItemSchema, MAX_RESPONSE_ITEMS),
      },
      ['segments'],
      true,
      MAX_LINK_PROPERTIES,
    ),
    _links: linksSchema,
    _page: nonNegativeIdSchema,
    _page_count: nonNegativeIdSchema,
    _total_items: nonNegativeIdSchema,
  },
  ['_embedded'],
  true,
  MAX_LINK_PROPERTIES,
);
const modeResponseSchema = objectSchema(
  {
    is_enabled: { type: 'boolean' },
    mode: { type: 'string', enum: [...CUSTOMER_MODE_VALUES] },
  },
  ['is_enabled', 'mode'],
  true,
);

export const customerSegmentItemResponseSchema = segmentResponseItemSchema;
export const customerSegmentResponseSchema = segmentResponseItemSchema;
export const customerSegmentListResponseSchema = segmentListResponseSchema;
export const customerSegmentsResponseSchema = segmentListResponseSchema;
export const customerModeResponseSchema = modeResponseSchema;
export const customersModeResponseSchema = modeResponseSchema;

const modeRisk: RiskClassification = Object.freeze({
  effect: 'update',
  level: 'medium',
  reversible: true,
  blastRadius: 'batch-or-account',
  externalEffect: 'internal-crm-change',
  confirmation: 'conditional',
});
const readRisk: RiskClassification = Object.freeze({
  effect: 'read',
  level: 'low',
  reversible: true,
  blastRadius: 'single',
  externalEffect: 'none',
  confirmation: 'never',
});

export const customerModeRisk = modeRisk;
export const customersModeRisk = modeRisk;
export const customerSegmentsReadRisk = readRisk;

function inputSchema(
  properties: Readonly<Record<string, JsonSchema>>,
  required: readonly string[] = [],
): JsonSchema {
  return objectSchema(properties, required);
}

function bodySchemaFromOverlay(overlay: NormalizedOverlay): JsonSchema {
  const schema = overlay.operations[customersModeSetModeId]?.requestBodySchema;
  if (schema === undefined) throw new Error('customer mode overlay request body schema is missing');
  return schema;
}

function validateOverlay(overlay: NormalizedOverlay): void {
  const actual = Object.keys(overlay.operations).sort();
  const expected = Object.values(customerConfigModeSegmentsOperationIds).sort();
  if (actual.length !== expected.length || actual.some((id, index) => id !== expected[index])) {
    throw new Error('customer config overlay must contain exactly the operations');
  }
  for (const operationId of expected) {
    const operation = overlay.operations[operationId];
    if (operation?.rawBody !== false) {
      throw new Error(`customer config overlay is invalid: ${operationId}`);
    }
  }
  if (overlay.operations[customersModeSetModeId]?.requestBodySchema === undefined) {
    throw new Error('customer mode overlay request body schema is missing');
  }
  for (const operationId of [customerSegmentsListId, customerSegmentsGetByIdId]) {
    if (overlay.operations[operationId]?.requestBodySchema !== undefined) {
      throw new Error(`customer segment read overlay cannot contain a body: ${operationId}`);
    }
  }
}

function definitionsForOverlay(
  overlay: NormalizedOverlay,
): readonly CustomerConfigOperationDefinition[] {
  validateOverlay(overlay);
  const modeSchema = bodySchemaFromOverlay(overlay);
  return [
    {
      id: customersModeSetModeId,
      request: {
        parameters: [],
        body: jsonBody(modeSchema),
        inputSchema: inputSchema({ body: modeSchema }, ['body']),
        queryStyle: 'scalar',
      },
      response: { mediaType: HAL_JSON_MEDIA_TYPE, schema: modeResponseSchema },
      risk: modeRisk,
    },
    {
      id: customerSegmentsListId,
      request: {
        parameters: [],
        body: null,
        inputSchema: inputSchema({}),
        queryStyle: 'scalar',
      },
      response: { mediaType: HAL_JSON_MEDIA_TYPE, schema: segmentListResponseSchema },
      risk: readRisk,
    },
    {
      id: customerSegmentsGetByIdId,
      request: {
        parameters: [pathParameter('id', positiveIdSchema)],
        body: null,
        inputSchema: inputSchema({ id: positiveIdSchema }, ['id']),
        queryStyle: 'scalar',
      },
      response: { mediaType: HAL_JSON_MEDIA_TYPE, schema: segmentResponseItemSchema },
      risk: readRisk,
    },
  ];
}

const defaultOverlay = normalizeCustomerConfigModeSegmentsOverlay();
const definitions = definitionsForOverlay(defaultOverlay);

function keyed<T extends { readonly id: string }>(
  items: readonly T[],
): Readonly<Record<string, T>> {
  const result: Record<string, T> = {};
  for (const item of items) result[item.id] = item;
  return Object.freeze(result);
}

export const customerConfigModeSegmentsOperationDefinitions = keyed(definitions);
export const customerModeSegmentsOperationDefinitions =
  customerConfigModeSegmentsOperationDefinitions;
export const customerConfigOperationDefinitions = customerConfigModeSegmentsOperationDefinitions;
export const customerModeOperationDefinitions = customerConfigModeSegmentsOperationDefinitions;
export const customerSegmentsOperationDefinitions = customerConfigModeSegmentsOperationDefinitions;

export const customerConfigModeSegmentsArgumentSchemas = Object.freeze(
  Object.fromEntries(
    definitions.map((definition) => [definition.id, definition.request.inputSchema]),
  ),
) as Readonly<Record<string, JsonSchema>>;
export const customerModeSegmentsArgumentSchemas = customerConfigModeSegmentsArgumentSchemas;
export const customerConfigArgumentSchemas = customerConfigModeSegmentsArgumentSchemas;
export const customerModeArgumentSchemas = customerConfigModeSegmentsArgumentSchemas;
export const customerSegmentsArgumentSchemas = customerConfigModeSegmentsArgumentSchemas;

export const customerConfigModeSegmentsResponseValidators = Object.freeze(
  Object.fromEntries(
    definitions.map((definition) => [
      definition.id,
      (value: unknown) => validateJsonValue(value, definition.response.schema),
    ]),
  ),
) as Readonly<Record<string, CustomerResponseValidator>>;
export const customerModeSegmentsResponseValidators = customerConfigModeSegmentsResponseValidators;
export const customerConfigResponseValidators = customerConfigModeSegmentsResponseValidators;
export const customerModeResponseValidators = customerConfigModeSegmentsResponseValidators;
export const customerSegmentsResponseValidators = customerConfigModeSegmentsResponseValidators;

export const customerConfigModeSegmentsMutationFieldExtractors: Readonly<
  Record<string, MutationFieldExtractor>
> = Object.freeze({
  [customersModeSetModeId]: collectBodyMutatedFieldPaths,
});
export const customerModeSegmentsMutationFieldExtractors =
  customerConfigModeSegmentsMutationFieldExtractors;
export const customerConfigMutationFieldExtractors =
  customerConfigModeSegmentsMutationFieldExtractors;
export const customerModeMutationFieldExtractors =
  customerConfigModeSegmentsMutationFieldExtractors;
export const mutationFieldExtractors: MutationFieldExtractors =
  customerConfigModeSegmentsMutationFieldExtractors;

export function normalizeCustomerConfigModeSegmentsOverlay(
  input: unknown = customerConfigModeSegmentsOverlayProjection,
): NormalizedOverlay {
  const normalized = normalizeOverlay(input, 't17a-customer-config-mode-segments-read');
  validateOverlay(normalized);
  return normalized;
}

export const normalizeCustomerModeSegmentsOverlay = normalizeCustomerConfigModeSegmentsOverlay;
export const normalizeCustomerConfigOverlay = normalizeCustomerConfigModeSegmentsOverlay;
export const normalizeCustomerModeOverlay = normalizeCustomerConfigModeSegmentsOverlay;
export const normalizeCustomerSegmentsOverlay = normalizeCustomerConfigModeSegmentsOverlay;

export function customerConfigModeSegmentsOperationDefinition(
  operationId: unknown,
): CustomerConfigOperationDefinition {
  const parsed = OperationIdSchema.safeParse(operationId);
  if (!parsed.success) throw new TypeError('customer config operation ID is invalid');
  const definition = customerConfigModeSegmentsOperationDefinitions[parsed.data];
  if (definition === undefined) {
    throw new TypeError(`customer config operation is not defined: ${parsed.data}`);
  }
  return definition;
}

export const customerModeSegmentsOperationDefinition =
  customerConfigModeSegmentsOperationDefinition;
export const customerConfigOperationDefinition = customerConfigModeSegmentsOperationDefinition;
export const customerModeOperationDefinition = customerConfigModeSegmentsOperationDefinition;
export const customerSegmentsOperationDefinition = customerConfigModeSegmentsOperationDefinition;

function definitionPath(definition: CustomerConfigOperationDefinition): string {
  return operationIdentityFromId(definition.id).path;
}

function expectedRisk(definition: CustomerConfigOperationDefinition): RiskClassification {
  return definition.id === customersModeSetModeId ? modeRisk : readRisk;
}

export function composeCustomerConfigModeSegmentsOperation(
  operation: RegistryOperation,
  definition: CustomerConfigOperationDefinition,
): RegistryOperation {
  if (operation.metadata.id !== definition.id) {
    throw new Error(`customer config operation definition does not match ${operation.metadata.id}`);
  }
  const identity = operationIdentityFromId(definition.id);
  const risk = expectedRisk(definition);
  const family =
    definition.id === customersModeSetModeId ? 'customers' : 'customer-statuses-segments';
  if (
    !operation.dispatchable ||
    identity.product !== 'amocrm' ||
    identity.service !== 'crm' ||
    operation.metadata.family !== family ||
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
    throw new Error(`customer config operation risk or path is not owned: ${definition.id}`);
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

export const composeCustomerModeSegmentsOperation = composeCustomerConfigModeSegmentsOperation;
export const composeCustomerConfigOperation = composeCustomerConfigModeSegmentsOperation;
export const composeCustomerModeOperation = composeCustomerConfigModeSegmentsOperation;
export const composeCustomerSegmentsOperation = composeCustomerConfigModeSegmentsOperation;

export function composeCustomerConfigModeSegmentsRegistry(
  registry: Registry,
  overlayInput: unknown = customerConfigModeSegmentsOverlayProjection,
): Registry {
  const overlay = normalizeCustomerConfigModeSegmentsOverlay(overlayInput);
  const definitionsWithOverlay = definitionsForOverlay(overlay);
  const operations: Record<string, RegistryOperation> = { ...registry.operations };
  for (const definition of definitionsWithOverlay) {
    const operation = operations[definition.id];
    if (operation === undefined) {
      throw new Error(`customer config operation is missing: ${definition.id}`);
    }
    operations[definition.id] = composeCustomerConfigModeSegmentsOperation(operation, definition);
  }
  return { ...registry, operations };
}

export const composeCustomerModeSegmentsRegistry = composeCustomerConfigModeSegmentsRegistry;
export const composeCustomerConfigRegistry = composeCustomerConfigModeSegmentsRegistry;
export const composeCustomerModeRegistry = composeCustomerConfigModeSegmentsRegistry;
export const composeCustomerSegmentsRegistry = composeCustomerConfigModeSegmentsRegistry;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function assertArguments(value: unknown, schema: JsonSchema): Record<string, unknown> {
  if (!validateJsonValue(value, schema).success || !isRecord(value)) {
    throw new ExecutorValidationError('customer config arguments are invalid');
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
    throw new ExecutorValidationError(`customer config ${name} must be a positive safe integer`);
  }
  return value;
}

function compilePath(
  definition: CustomerConfigOperationDefinition,
  args: Record<string, unknown>,
): string {
  let path = definitionPath(definition);
  for (const parameter of definition.request.parameters) {
    if (parameter.location !== 'path') continue;
    if (!Object.hasOwn(args, parameter.name) || args[parameter.name] === undefined) {
      throw new ExecutorValidationError(
        `customer config path parameter ${parameter.name} is missing`,
      );
    }
    path = path.replaceAll(
      `{${parameter.name}}`,
      encodeURIComponent(String(assertSafeId(args[parameter.name], parameter.name))),
    );
  }
  if (path.includes('{') || path.includes('}')) {
    throw new ExecutorValidationError('customer config operation path is unresolved');
  }
  return path;
}

function serializeBody(value: unknown): string {
  try {
    const serialized = JSON.stringify(value);
    if (serialized === undefined) throw new Error('undefined');
    return serialized;
  } catch {
    throw new ExecutorValidationError('customer mode request body cannot be serialized');
  }
}

const readRetryPolicy: RetryPolicy = Object.freeze(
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
export const customerConfigReadRetryPolicy = readRetryPolicy;
export const customerModeSegmentsReadRetryPolicy = readRetryPolicy;
export const customerSegmentsReadRetryPolicy = readRetryPolicy;

export function compileCustomerConfigModeSegmentsRequest(
  operationId: unknown,
  argumentsValue: unknown,
  accountId: AccountId,
  signal: AbortSignal,
  composedOperation?: RegistryOperation,
): TransportRequest {
  const definition = customerConfigModeSegmentsOperationDefinition(operationId);
  const inputSchema = composedOperation?.request.inputSchema ?? definition.request.inputSchema;
  const args = assertArguments(argumentsValue, inputSchema);
  const identity = operationIdentityFromId(definition.id);
  if (identity.method === 'ANY') {
    throw new ExecutorValidationError('customer config operation method is not callable');
  }
  const method = identity.method;
  const body = definition.request.body === null ? undefined : serializeBody(args['body']);
  const request: TransportRequest = {
    accountId,
    method,
    path: compilePath(definition, args),
    effect: composedOperation?.metadata.risk.effect ?? definition.risk.effect,
    operationId: definition.id,
    headers: {
      accept: composedOperation?.response?.mediaType ?? definition.response.mediaType,
      ...(body === undefined
        ? {}
        : { 'content-type': composedOperation?.request.body?.mediaType ?? JSON_MEDIA_TYPE }),
    },
    ...(body === undefined ? {} : { body }),
    signal,
  };
  return identity.method === 'GET' ? { ...request, retryPolicy: readRetryPolicy } : request;
}

export const compileCustomerModeSegmentsRequest = compileCustomerConfigModeSegmentsRequest;
export const compileCustomerConfigRequest = compileCustomerConfigModeSegmentsRequest;
export const compileCustomerModeRequest = compileCustomerConfigModeSegmentsRequest;
export const compileCustomerSegmentsRequest = compileCustomerConfigModeSegmentsRequest;

function mediaTypeMatches(actual: string | null, expected: string): boolean {
  if (actual === null) return false;
  const normalized = actual.split(';', 1)[0]?.trim().toLowerCase();
  if (normalized === expected.toLowerCase()) return true;
  return expected === JSON_MEDIA_TYPE && normalized === HAL_JSON_MEDIA_TYPE;
}

function responseError(
  operationId: OperationId,
  response: BoundedHttpResponse,
  mutation: boolean,
): NormalizedError | undefined {
  if (response.status >= 200 && response.status < 300) return undefined;
  if (response.status === 400) {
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
  if (response.status === 422) {
    return executorError(
      operationId === customersModeSetModeId
        ? ERROR_CODES.UPSTREAM_FAILURE
        : ERROR_CODES.FEATURE_UNAVAILABLE,
      'never',
      response.status,
      operationId === customersModeSetModeId
        ? 'upstream-status-undocumented'
        : 'upstream-feature-unavailable',
    );
  }
  if (response.status === 408) {
    return executorError(
      mutation ? ERROR_CODES.UNKNOWN_OUTCOME : ERROR_CODES.TIMEOUT,
      mutation ? 'after-reconciliation' : 'safe',
      response.status,
      mutation ? 'upstream-ambiguous-status' : 'upstream-timeout',
    );
  }
  if (response.status === 429) {
    return executorError(
      ERROR_CODES.THROTTLED,
      mutation ? 'never' : 'safe',
      response.status,
      'upstream-throttled',
    );
  }
  if (response.status >= 500 && response.status <= 599) {
    return executorError(
      mutation ? ERROR_CODES.UNKNOWN_OUTCOME : ERROR_CODES.UPSTREAM_FAILURE,
      mutation ? 'after-reconciliation' : 'never',
      response.status,
      mutation ? 'upstream-ambiguous-status' : 'upstream-status',
    );
  }
  return executorError(ERROR_CODES.UPSTREAM_FAILURE, 'never', response.status, 'upstream-status');
}

function invalidResponse(
  operationId: OperationId,
  response: BoundedHttpResponse,
  mutation: boolean,
  reason: string,
): ResultEnvelope {
  return errorResult(
    operationId,
    executorError(
      mutation ? ERROR_CODES.UNKNOWN_OUTCOME : ERROR_CODES.UPSTREAM_FAILURE,
      mutation ? 'after-reconciliation' : 'never',
      response.status,
      reason,
    ),
  );
}

export type CustomerModeResponseExpectation = {
  readonly is_enabled: boolean;
  readonly mode: CustomerMode;
};

function modeExpectation(argumentsValue: unknown): CustomerModeResponseExpectation | undefined {
  if (!isRecord(argumentsValue) || !isRecord(argumentsValue['body'])) return undefined;
  const body = argumentsValue['body'];
  if (typeof body['is_enabled'] !== 'boolean' || typeof body['mode'] !== 'string') return undefined;
  if (!CUSTOMER_MODE_VALUES.includes(body['mode'] as CustomerMode)) return undefined;
  return { is_enabled: body['is_enabled'], mode: body['mode'] as CustomerMode };
}

function responseMatchesMode(
  value: unknown,
  expected: CustomerModeResponseExpectation | undefined,
): boolean {
  if (expected === undefined) return true;
  if (!isRecord(value)) return false;
  return value['is_enabled'] === expected.is_enabled && value['mode'] === expected.mode;
}

function responseMatchesSegmentId(value: unknown, expectedId: number | undefined): boolean {
  if (expectedId === undefined) return true;
  return isRecord(value) && value['id'] === expectedId;
}

export function parseCustomerConfigModeSegmentsResponse(
  operationId: unknown,
  response: BoundedHttpResponse,
  expectedMode?: CustomerModeResponseExpectation,
  expectedSegmentId?: number,
): ResultEnvelope {
  const definition = customerConfigModeSegmentsOperationDefinition(operationId);
  const mutation = definition.id === customersModeSetModeId;
  const error = responseError(definition.id, response, mutation);
  if (error !== undefined) return errorResult(definition.id, error);
  if (response.status !== 200) {
    return invalidResponse(definition.id, response, mutation, 'response-status-invalid');
  }
  if (response.body.byteLength === 0) {
    return invalidResponse(
      definition.id,
      response,
      mutation,
      mutation ? 'empty-mutation-response' : 'response-body-empty',
    );
  }
  if (!mediaTypeMatches(response.headers.get('content-type'), definition.response.mediaType)) {
    return invalidResponse(definition.id, response, mutation, 'response-media-type-invalid');
  }
  let value: unknown;
  try {
    value = response.json();
  } catch {
    return invalidResponse(definition.id, response, mutation, 'response-json-invalid');
  }
  const validator = customerConfigModeSegmentsResponseValidators[definition.id];
  if (validator === undefined || !validator(value).success) {
    return invalidResponse(definition.id, response, mutation, 'response-schema-invalid');
  }
  if (mutation && !responseMatchesMode(value, expectedMode)) {
    return invalidResponse(definition.id, response, true, 'response-correlation-invalid');
  }
  if (
    definition.id === customerSegmentsGetByIdId &&
    !responseMatchesSegmentId(value, expectedSegmentId)
  ) {
    return invalidResponse(definition.id, response, false, 'response-correlation-invalid');
  }
  const parsed = JsonValueSchema.safeParse(value);
  if (!parsed.success)
    return invalidResponse(definition.id, response, mutation, 'response-value-invalid');
  return successResult(definition.id, parsed.data);
}

export const parseCustomerModeSegmentsResponse = parseCustomerConfigModeSegmentsResponse;
export const parseCustomerConfigResponse = parseCustomerConfigModeSegmentsResponse;
export const parseCustomerModeResponse = parseCustomerConfigModeSegmentsResponse;
export const parseCustomerSegmentsResponse = parseCustomerConfigModeSegmentsResponse;

function mutationTransportFailure(operationId: OperationId, error: unknown): NormalizedError {
  const rawStatus =
    error instanceof Error ? (error as Error & { status?: unknown }).status : undefined;
  const status =
    typeof rawStatus === 'number' && rawStatus >= 0 && rawStatus <= 599 ? rawStatus : undefined;
  if (status === 401 || status === 403) {
    return transportResultError(
      ERROR_CODES.AUTHENTICATION_ERROR,
      true,
      status,
      status === 403 ? 'upstream-rights' : 'upstream-authentication',
    );
  }
  if (status === 402) {
    return transportResultError(
      ERROR_CODES.FEATURE_UNAVAILABLE,
      true,
      status,
      'upstream-tariff-unavailable',
    );
  }
  if (status === 422) {
    return transportResultError(
      operationId === customersModeSetModeId
        ? ERROR_CODES.UPSTREAM_FAILURE
        : ERROR_CODES.FEATURE_UNAVAILABLE,
      true,
      status,
      operationId === customersModeSetModeId
        ? 'upstream-status-undocumented'
        : 'upstream-feature-unavailable',
    );
  }
  if (status === 400) {
    return transportResultError(ERROR_CODES.VALIDATION_ERROR, true, status, 'upstream-validation');
  }
  const code = errorCodeFromUnknown(error);
  if (
    code === ERROR_CODES.AUTHENTICATION_ERROR ||
    code === ERROR_CODES.FEATURE_UNAVAILABLE ||
    code === ERROR_CODES.VALIDATION_ERROR
  ) {
    return transportResultError(code, true, status, 'mutation-dispatch-failure');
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

function readTransportFailure(error: unknown): NormalizedError {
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
  if (status === 402 || status === 422) {
    return transportResultError(
      ERROR_CODES.FEATURE_UNAVAILABLE,
      false,
      status,
      status === 402 ? 'upstream-tariff-unavailable' : 'upstream-feature-unavailable',
    );
  }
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

export function createCustomerConfigModeSegmentsWorkflowHandlers(
  transport: ExecutorTransport,
  _options?: CustomerConfigHandlerOptions,
  composedRegistry?: Registry,
): CustomerConfigModeSegmentsWorkflowHandlers {
  const handlers: Record<string, CustomWorkflowHandler> = {};
  for (const definition of definitions) {
    handlers[definition.id] = async ({
      arguments: argumentsValue,
      accountId,
      signal,
      observer,
    }) => {
      const composedOperation = composedRegistry?.operations[definition.id];
      const request = compileCustomerConfigModeSegmentsRequest(
        definition.id,
        argumentsValue,
        accountId,
        signal,
        composedOperation,
      );
      const mutation = definition.id === customersModeSetModeId;
      const expectedMode = mutation ? modeExpectation(argumentsValue) : undefined;
      const expectedSegmentId =
        definition.id === customerSegmentsGetByIdId && isRecord(argumentsValue)
          ? assertSafeId(argumentsValue['id'], 'requested segment id')
          : undefined;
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
          result: parseCustomerConfigModeSegmentsResponse(
            definition.id,
            response,
            expectedMode,
            expectedSegmentId,
          ),

          dispatched,
        };
      } catch (error) {
        if (mutation) {
          if (!dispatched) throw error;
          return {
            result: errorResult(definition.id, mutationTransportFailure(definition.id, error)),

            dispatched: true,
          };
        }
        return {
          result: errorResult(definition.id, readTransportFailure(error)),
          dispatched,
        };
      }
    };
  }
  return Object.freeze(handlers);
}

export const createCustomerModeSegmentsWorkflowHandlers =
  createCustomerConfigModeSegmentsWorkflowHandlers;
export const createCustomerConfigWorkflowHandlers =
  createCustomerConfigModeSegmentsWorkflowHandlers;
export const createCustomerModeWorkflowHandlers = createCustomerConfigModeSegmentsWorkflowHandlers;
export const createCustomerSegmentsWorkflowHandlers =
  createCustomerConfigModeSegmentsWorkflowHandlers;

export type CustomerConfigModeSegmentsComposition = {
  readonly registry: Registry;
  readonly customWorkflowHandlers: CustomerConfigModeSegmentsWorkflowHandlers;
  readonly mutationFieldExtractors: MutationFieldExtractors;
};
export type CustomerModeSegmentsComposition = CustomerConfigModeSegmentsComposition;
export type CustomerConfigComposition = CustomerConfigModeSegmentsComposition;

export function composeCustomerConfigModeSegments(
  registry: Registry,
  transport: ExecutorTransport,
  options?: CustomerConfigHandlerOptions,
  overlayInput: unknown = customerConfigModeSegmentsOverlayProjection,
): CustomerConfigModeSegmentsComposition {
  const composedRegistry = composeCustomerConfigModeSegmentsRegistry(registry, overlayInput);
  return Object.freeze({
    registry: composedRegistry,
    customWorkflowHandlers: createCustomerConfigModeSegmentsWorkflowHandlers(
      transport,
      options,
      composedRegistry,
    ),
    mutationFieldExtractors: customerConfigModeSegmentsMutationFieldExtractors,
  });
}

export const composeCustomerModeSegments = composeCustomerConfigModeSegments;
export const composeCustomerConfig = composeCustomerConfigModeSegments;
export const composeCustomerMode = composeCustomerConfigModeSegments;
export const composeCustomerSegments = composeCustomerConfigModeSegments;
export const composeCustomerConfigModeSegmentsOperations = composeCustomerConfigModeSegments;

export const customerConfigModeSegmentsOverlay = customerConfigModeSegmentsOverlayProjection;
export const customerModeSegmentsOverlay = customerConfigModeSegmentsOverlayProjection;
export const customerConfigOverlay = customerConfigModeSegmentsOverlayProjection;
export const customerModeOverlay = customerConfigModeSegmentsOverlayProjection;
export const customerSegmentsOverlay = customerConfigModeSegmentsOverlayProjection;
export const customerConfigModeSegmentsNormalizedOverlay = defaultOverlay;
