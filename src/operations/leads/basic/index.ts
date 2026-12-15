import {
  canonicalOperationId,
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
  RegistryResponseProjection,
  ValidationResult,
} from '../../../registry/types.js';
import { validateJsonValue } from '../../../registry/validator.js';
import { leadBasicOverlayProjection } from './overlay.js';
import type { BoundedHttpResponse, TransportRequest } from '../../../transport/client.js';

export const LEADS_BASIC_BATCH_MAX = 50;
export const DEFAULT_LEADS_BATCH_MAX = LEADS_BASIC_BATCH_MAX;
export const PROJECT_LEADS_BATCH_MAX = LEADS_BASIC_BATCH_MAX;

const MAX_SAFE_ID = Number.MAX_SAFE_INTEGER;

export const leadsCreateId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'POST',
  path: '/api/v4/leads',
});
export const leadsUpdateId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'PATCH',
  path: '/api/v4/leads',
});
export const leadsUpdateByIdId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'PATCH',
  path: '/api/v4/leads/{id}',
});

export const leadBasicMutationFieldExtractors: Readonly<Record<string, MutationFieldExtractor>> =
  Object.freeze({
    [leadsCreateId]: collectBodyMutatedFieldPaths,
    [leadsUpdateId]: collectBodyMutatedFieldPaths,
    [leadsUpdateByIdId]: collectBodyMutatedFieldPaths,
  });
export const leadsBasicMutationFieldExtractors = leadBasicMutationFieldExtractors;
export const mutationFieldExtractors: MutationFieldExtractors = leadBasicMutationFieldExtractors;

export type LeadBasicOperationDefinition = {
  readonly id: OperationId;
  readonly request: {
    readonly parameters: readonly RegistryParameter[];
    readonly body: {
      readonly required: true;
      readonly mediaType: 'application/json';
      readonly schema: JsonSchema;
      readonly rawBodyUnwrapped: false;
    };
    readonly inputSchema: JsonSchema;
  };
  readonly response: RegistryResponseProjection;
};

export type LeadBasicResponseValidator = (value: unknown) => ValidationResult;
export type LeadBasicWorkflowHandlers = Readonly<Record<string, CustomWorkflowHandler>>;
export type LeadBasicHandlerOptions = {
  readonly maxBatchSize?: number;
};

const safeIdSchema: JsonSchema = {
  type: 'integer',
  format: 'int64',
  minimum: 1,
  maximum: MAX_SAFE_ID,
};

const safeIntegerSchema: JsonSchema = {
  type: 'integer',
  minimum: -MAX_SAFE_ID,
  maximum: MAX_SAFE_ID,
};

const nonNegativeIntegerSchema: JsonSchema = {
  type: 'integer',
  minimum: 0,
  maximum: MAX_SAFE_ID,
};

const stringSchema: JsonSchema = { type: 'string', minLength: 1 };

const nullableStringSchema: JsonSchema = {
  anyOf: [{ type: 'string' }, { type: 'null' }],
};

const nullablePositiveIdSchema: JsonSchema = {
  anyOf: [safeIdSchema, { type: 'null' }],
};

const nullableActorIdSchema: JsonSchema = {
  anyOf: [nonNegativeIntegerSchema, { type: 'null' }],
};

function objectSchema(
  properties: Readonly<Record<string, JsonSchema>>,
  required: readonly string[] = [],
): JsonSchema {
  return {
    type: 'object',
    properties,
    required,
    additionalProperties: false,
  };
}

const leadBasicOperationIds = [leadsCreateId, leadsUpdateId, leadsUpdateByIdId] as const;

export function normalizeLeadBasicOverlay(
  input: unknown = leadBasicOverlayProjection,
): NormalizedOverlay {
  const normalized = normalizeOverlay(input, 't11a-leads-basic');
  const actual = Object.keys(normalized.operations).sort();
  const expected = [...leadBasicOperationIds].sort();
  if (actual.length !== expected.length || actual.some((id, index) => id !== expected[index])) {
    throw new Error('lead-basic overlay must contain exactly the operations');
  }
  for (const operationId of leadBasicOperationIds) {
    if (normalized.operations[operationId]?.requestBodySchema === undefined) {
      throw new Error(`lead-basic overlay request body is missing: ${operationId}`);
    }
  }
  return normalized;
}

const defaultLeadBasicOverlay = normalizeLeadBasicOverlay();

function overlayBodySchema(overlay: NormalizedOverlay, operationId: OperationId): JsonSchema {
  const schema = overlay.operations[operationId]?.requestBodySchema;
  if (schema === undefined)
    throw new Error(`lead-basic overlay request body is missing: ${operationId}`);
  return schema;
}

const leadCreateBodySchema = overlayBodySchema(defaultLeadBasicOverlay, leadsCreateId);
const leadUpdateBodySchema = overlayBodySchema(defaultLeadBasicOverlay, leadsUpdateId);
const leadUpdateByIdBodySchema = overlayBodySchema(defaultLeadBasicOverlay, leadsUpdateByIdId);

const customScalarSchema: JsonSchema = {
  anyOf: [{ type: 'string' }, safeIntegerSchema, { type: 'boolean' }, { type: 'null' }],
};

const nullableStructuredStringSchema: JsonSchema = {
  anyOf: [{ type: 'string' }, { type: 'null' }],
};

const nullableStructuredNumberSchema: JsonSchema = {
  anyOf: [{ type: 'number', minimum: -MAX_SAFE_ID, maximum: MAX_SAFE_ID }, { type: 'null' }],
};

const nullableStructuredIdSchema: JsonSchema = {
  anyOf: [safeIdSchema, { type: 'null' }],
};

const nullableStructuredBooleanSchema: JsonSchema = {
  anyOf: [{ type: 'boolean' }, { type: 'null' }],
};

const discountObjectSchema: JsonSchema = objectSchema({
  type: { anyOf: [{ enum: ['amount', 'percentage'], type: 'string' }, { type: 'null' }] },
  value: nullableStructuredNumberSchema,
});

const metadataObjectSchema: JsonSchema = {
  type: 'object',
  maxProperties: 64,
  propertyNames: {
    type: 'string',
    minLength: 1,
    maxLength: 64,
    pattern: '^(?!__proto__$|prototype$|constructor$)[A-Za-z0-9_.-]+$',
  },
  additionalProperties: customScalarSchema,
};

const itemMetadataSchema: JsonSchema = {
  anyOf: [
    metadataObjectSchema,
    {
      type: 'array',
      maxItems: LEADS_BASIC_BATCH_MAX,
      items: metadataObjectSchema,
    },
    { type: 'null' },
  ],
};

const customStructuredObjectSchema: JsonSchema = objectSchema({
  address: nullableStructuredStringSchema,
  address_line_1: nullableStructuredStringSchema,
  address_line_2: nullableStructuredStringSchema,
  bank_account_number: nullableStructuredStringSchema,
  bank_code: nullableStructuredStringSchema,
  bin: nullableStructuredStringSchema,
  bonus_points_per_purchase: nullableStructuredNumberSchema,
  catalog_element_id: nullableStructuredIdSchema,
  catalog_id: nullableStructuredIdSchema,
  city: nullableStructuredStringSchema,
  country: nullableStructuredStringSchema,
  description: nullableStructuredStringSchema,
  director: nullableStructuredStringSchema,
  discount: discountObjectSchema,
  entity_id: nullableStructuredIdSchema,
  entity_type: nullableStructuredStringSchema,
  egrpou: nullableStructuredStringSchema,
  enum_code: nullableStructuredStringSchema,
  enum_id: nullableStructuredIdSchema,
  external_uid: customScalarSchema,
  file_name: nullableStructuredStringSchema,
  file_size: nullableStructuredNumberSchema,
  file_uuid: nullableStructuredStringSchema,
  from: customScalarSchema,
  is_discount_recalculated: nullableStructuredBooleanSchema,
  is_total_sum_recalculated: nullableStructuredBooleanSchema,
  kpp: nullableStructuredStringSchema,
  mfo: nullableStructuredStringSchema,
  metadata: itemMetadataSchema,
  name: nullableStructuredStringSchema,
  oked: nullableStructuredStringSchema,
  phone: nullableStructuredStringSchema,
  product_id: nullableStructuredIdSchema,
  quantity: nullableStructuredNumberSchema,
  real_address: nullableStructuredStringSchema,
  sku: customScalarSchema,
  state: nullableStructuredStringSchema,
  tax_registration_reason_code: nullableStructuredStringSchema,
  to: customScalarSchema,
  total_sum: nullableStructuredNumberSchema,
  type: nullableStructuredStringSchema,
  unit_price: nullableStructuredNumberSchema,
  unit_type: nullableStructuredStringSchema,
  unp: nullableStructuredStringSchema,
  value: customScalarSchema,
  vat_id: nullableStructuredStringSchema,
  vat_rate_id: customScalarSchema,
  vat_rate_value: nullableStructuredNumberSchema,
  version_uuid: nullableStructuredStringSchema,
  zip: nullableStructuredStringSchema,
});

const customValueContentSchema: JsonSchema = {
  anyOf: [
    customScalarSchema,
    customStructuredObjectSchema,
    {
      type: 'array',
      maxItems: LEADS_BASIC_BATCH_MAX,
      items: {
        anyOf: [customScalarSchema, customStructuredObjectSchema],
      },
    },
  ],
};

const responseCustomFieldValueSchema = objectSchema(
  {
    enum_code: stringSchema,
    enum_id: safeIdSchema,
    value: customValueContentSchema,
  },
  ['value'],
);

const responseCustomFieldSchema = objectSchema(
  {
    field_code: stringSchema,
    field_id: safeIdSchema,
    field_name: stringSchema,
    field_type: stringSchema,
    values: {
      type: 'array',
      maxItems: LEADS_BASIC_BATCH_MAX,
      items: responseCustomFieldValueSchema,
    },
  },
  ['values'],
);

const nullableResponseCustomFieldsSchema: JsonSchema = {
  anyOf: [
    {
      type: 'array',
      maxItems: LEADS_BASIC_BATCH_MAX,
      items: responseCustomFieldSchema,
    },
    { type: 'null' },
  ],
};

const responseLeadProperties: Readonly<Record<string, JsonSchema>> = {
  _embedded: { type: 'object', additionalProperties: true },
  _links: { type: 'object', additionalProperties: true },
  account_id: nullablePositiveIdSchema,
  closed_at: { anyOf: [nonNegativeIntegerSchema, { type: 'null' }] },
  created_at: { anyOf: [nonNegativeIntegerSchema, { type: 'null' }] },
  created_by: nullableActorIdSchema,
  custom_fields_values: nullableResponseCustomFieldsSchema,
  group_id: nullablePositiveIdSchema,
  id: safeIdSchema,
  is_archive: { anyOf: [{ type: 'boolean' }, { type: 'null' }] },
  is_deleted: { anyOf: [{ type: 'boolean' }, { type: 'null' }] },
  loss_reason_id: nullablePositiveIdSchema,
  name: nullableStringSchema,
  pipeline_id: nullablePositiveIdSchema,
  price: { anyOf: [nonNegativeIntegerSchema, { type: 'null' }] },
  request_id: stringSchema,
  responsible_user_id: nullableActorIdSchema,
  score: { anyOf: [safeIntegerSchema, { type: 'null' }] },
  source_id: nullablePositiveIdSchema,
  status_id: nullablePositiveIdSchema,
  tags: { anyOf: [{ type: 'array' }, { type: 'null' }] },
  updated_at: nonNegativeIntegerSchema,
  updated_by: nullableActorIdSchema,
  visitor_uid: nullableStringSchema,
};

const createResponseItemSchema: JsonSchema = {
  type: 'object',
  properties: responseLeadProperties,
  required: ['id'],
  additionalProperties: true,
};

const updateResponseItemSchema: JsonSchema = {
  type: 'object',
  properties: responseLeadProperties,
  required: ['id', 'updated_at'],
  additionalProperties: true,
};

function halLeadResponse(itemSchema: JsonSchema): RegistryResponseProjection {
  return {
    mediaType: 'application/json',
    schema: {
      type: 'object',
      properties: {
        _embedded: {
          type: 'object',
          properties: {
            leads: {
              type: 'array',
              minItems: 1,
              items: itemSchema,
            },
          },
          required: ['leads'],
          additionalProperties: true,
        },
        _links: { type: 'object', additionalProperties: true },
      },
      required: ['_embedded'],
      additionalProperties: true,
    },
  };
}

function entityLeadResponse(itemSchema: JsonSchema): RegistryResponseProjection {
  return {
    mediaType: 'application/json',
    schema: itemSchema,
  };
}

function inputSchemaFor(
  definition: LeadBasicOperationDefinition,
  bodySchema: JsonSchema,
): JsonSchema {
  const properties: Record<string, JsonSchema> = { body: bodySchema };
  const required: string[] = ['body'];
  for (const parameter of definition.request.parameters) {
    if (parameter.location !== 'path') continue;
    properties[parameter.name] = parameter.schema;
    if (parameter.required) required.push(parameter.name);
  }
  return objectSchema(properties, required);
}

function definitionWithOverlay(
  definition: LeadBasicOperationDefinition,
  overlay: NormalizedOverlay,
): LeadBasicOperationDefinition {
  const schema = overlayBodySchema(overlay, definition.id);
  return {
    ...definition,
    request: {
      ...definition.request,
      body: { ...definition.request.body, schema },
      inputSchema: inputSchemaFor(definition, schema),
    },
  };
}

const leadDefinitions: readonly LeadBasicOperationDefinition[] = [
  {
    id: canonicalOperationId({
      product: 'amocrm',
      service: 'crm',
      method: 'POST',
      path: '/api/v4/leads',
    }),
    request: {
      parameters: [],
      body: {
        required: true,
        mediaType: 'application/json',
        schema: leadCreateBodySchema,
        rawBodyUnwrapped: false,
      },
      inputSchema: objectSchema({ body: leadCreateBodySchema }, ['body']),
    },
    response: halLeadResponse(createResponseItemSchema),
  },
  {
    id: canonicalOperationId({
      product: 'amocrm',
      service: 'crm',
      method: 'PATCH',
      path: '/api/v4/leads',
    }),
    request: {
      parameters: [],
      body: {
        required: true,
        mediaType: 'application/json',
        schema: leadUpdateBodySchema,
        rawBodyUnwrapped: false,
      },
      inputSchema: objectSchema({ body: leadUpdateBodySchema }, ['body']),
    },
    response: halLeadResponse(updateResponseItemSchema),
  },
  {
    id: canonicalOperationId({
      product: 'amocrm',
      service: 'crm',
      method: 'PATCH',
      path: '/api/v4/leads/{id}',
    }),
    request: {
      parameters: [
        {
          name: 'id',
          location: 'path',
          required: true,
          repeated: false,
          nullable: false,
          schema: safeIdSchema,
        },
      ],
      body: {
        required: true,
        mediaType: 'application/json',
        schema: leadUpdateByIdBodySchema,
        rawBodyUnwrapped: false,
      },
      inputSchema: objectSchema({ body: leadUpdateByIdBodySchema, id: safeIdSchema }, [
        'body',
        'id',
      ]),
    },
    response: entityLeadResponse(updateResponseItemSchema),
  },
];

function keyed<T extends { readonly id: string }>(
  items: readonly T[],
): Readonly<Record<string, T>> {
  const result: Record<string, T> = {};
  for (const item of items) result[item.id] = item;
  return Object.freeze(result);
}

export const leadBasicOperationDefinitions = keyed(leadDefinitions);
export const leadsBasicOperationDefinitions = leadBasicOperationDefinitions;
export const leadBasicArgumentSchemas = Object.freeze(
  Object.fromEntries(
    leadDefinitions.map((definition) => [definition.id, definition.request.inputSchema]),
  ),
) as Readonly<Record<string, JsonSchema>>;
export const leadsBasicArgumentSchemas = leadBasicArgumentSchemas;
export const leadBasicResponseValidators = Object.freeze(
  Object.fromEntries(
    leadDefinitions.map((definition) => [
      definition.id,
      (value: unknown) => validateJsonValue(value, definition.response.schema),
    ]),
  ),
) as Readonly<Record<string, LeadBasicResponseValidator>>;
export const leadsBasicResponseValidators = leadBasicResponseValidators;

export function leadBasicOperationDefinition(operationId: unknown): LeadBasicOperationDefinition {
  const parsed = OperationIdSchema.safeParse(operationId);
  if (!parsed.success) throw new TypeError('lead-basic operation ID is invalid');
  const definition = leadBasicOperationDefinitions[parsed.data];
  if (definition === undefined)
    throw new TypeError(`lead-basic operation is not defined: ${parsed.data}`);
  return definition;
}

export function composeLeadBasicOperation(
  operation: RegistryOperation,
  definition: LeadBasicOperationDefinition,
): RegistryOperation {
  if (operation.metadata.id !== definition.id) {
    throw new Error(`lead-basic operation definition does not match ${operation.metadata.id}`);
  }
  if (
    (operation.metadata.method !== 'POST' && operation.metadata.method !== 'PATCH') ||
    operation.metadata.risk.effect === 'read' ||
    operation.metadata.risk.effect === 'delete-or-unlink'
  ) {
    throw new Error(`lead-basic operation is not a supported mutation: ${definition.id}`);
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

export function composeLeadBasicRegistry(
  registry: Registry,
  overlayInput: unknown = leadBasicOverlayProjection,
): Registry {
  const overlay = normalizeLeadBasicOverlay(overlayInput);
  const operations: Record<string, RegistryOperation> = { ...registry.operations };
  for (const definition of leadDefinitions.map((item) => definitionWithOverlay(item, overlay))) {
    const operation = operations[definition.id];
    if (operation === undefined)
      throw new Error(`lead-basic operation is missing: ${definition.id}`);
    operations[definition.id] = composeLeadBasicOperation(operation, definition);
  }
  return { ...registry, operations };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function assertArguments(value: unknown): Record<string, unknown> {
  if (!isRecord(value)) throw new TypeError('lead-basic arguments are invalid');
  return value;
}

function assertSafeId(value: unknown, name: string): number {
  if (
    typeof value !== 'number' ||
    !Number.isSafeInteger(value) ||
    value < 1 ||
    value > MAX_SAFE_ID
  ) {
    throw new TypeError(`lead-basic ${name} must be a positive safe integer`);
  }
  return value;
}

function compilePath(
  definition: LeadBasicOperationDefinition,
  args: Record<string, unknown>,
): string {
  let path = operationIdentityFromId(definition.id).path;
  for (const parameter of definition.request.parameters) {
    if (parameter.location !== 'path') continue;
    if (!Object.hasOwn(args, parameter.name) || args[parameter.name] === undefined) {
      throw new TypeError(`lead-basic path parameter ${parameter.name} is missing`);
    }
    path = path.replaceAll(
      `{${parameter.name}}`,
      encodeURIComponent(String(assertSafeId(args[parameter.name], parameter.name))),
    );
  }
  if (path.includes('{') || path.includes('}'))
    throw new TypeError('lead-basic path is unresolved');
  return path;
}

function serializeBody(value: unknown): string {
  let serialized: string | undefined;
  try {
    serialized = JSON.stringify(value);
  } catch {
    throw new TypeError('lead-basic request body cannot be serialized');
  }
  if (serialized === undefined) throw new TypeError('lead-basic request body cannot be serialized');
  return serialized;
}

export function compileLeadBasicRequest(
  operationId: unknown,
  argumentsValue: unknown,
  accountId: AccountId,
  signal: AbortSignal,
  composedOperation?: RegistryOperation,
): TransportRequest {
  const definition = leadBasicOperationDefinition(operationId);
  const inputSchema = composedOperation?.request.inputSchema ?? definition.request.inputSchema;
  const requestBody = composedOperation?.request.body ?? definition.request.body;
  const validation = validateJsonValue(argumentsValue, inputSchema);
  if (!validation.success) throw new TypeError('lead-basic arguments are invalid');
  if (requestBody === null) throw new TypeError('lead-basic request body is missing');
  const args = assertArguments(argumentsValue);
  if (!Object.hasOwn(args, 'body') || args['body'] === undefined) {
    throw new TypeError('lead-basic request body is missing');
  }
  const method =
    composedOperation?.metadata.method ?? operationIdentityFromId(definition.id).method;
  if (method !== 'POST' && method !== 'PATCH') {
    throw new TypeError('lead-basic operation method is not callable');
  }
  const effect =
    composedOperation?.metadata.risk.effect ??
    (definition.id === leadsCreateId ? 'create-or-action' : 'update');
  return {
    accountId,
    method,
    path: compilePath(definition, args),
    effect,
    operationId: definition.id,
    headers: {
      accept: composedOperation?.response?.mediaType ?? definition.response.mediaType,
      'content-type': requestBody.mediaType,
    },
    body: serializeBody(args['body']),
    signal,
  };
}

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

export type LeadBasicResponseCorrelation = {
  readonly count?: number;
  readonly requestIds?: readonly (string | undefined)[];
  readonly entityIds?: readonly number[];
};

function responseLeads(value: unknown): readonly Record<string, unknown>[] {
  if (!isRecord(value)) return [];
  const embedded = value['_embedded'];
  if (!isRecord(embedded) || !Array.isArray(embedded['leads'])) return [];
  return embedded['leads'].filter(isRecord);
}

function assertUnique(values: readonly (string | number)[], label: string): void {
  if (new Set(values).size !== values.length) throw new Error(`${label} are not unique`);
}

function requestIdOrdinal(value: string): number | undefined {
  if (!/^\d+$/u.test(value)) return undefined;
  const ordinal = Number(value);
  return Number.isSafeInteger(ordinal) ? ordinal : undefined;
}

function requestIdSlotKey(requestId: string | undefined, index: number): string {
  return requestId === undefined ? `missing:${index}` : `provided:${requestId}`;
}

function resolveRequestIdSlot(value: string, slots: readonly (string | undefined)[]): string {
  const exactIndex = slots.findIndex((requestId) => requestId === value);
  if (exactIndex >= 0) return requestIdSlotKey(slots[exactIndex], exactIndex);
  const ordinal = requestIdOrdinal(value);
  if (ordinal !== undefined && slots[ordinal] === undefined) {
    return requestIdSlotKey(undefined, ordinal);
  }
  throw new Error('lead response request IDs do not match the submitted batch');
}

function assertResponseCorrelation(
  value: unknown,
  correlation: LeadBasicResponseCorrelation | undefined,
  single: boolean,
): void {
  if (single) {
    if (!isRecord(value)) throw new Error('lead single-update response is not an entity');
    if (correlation?.count !== undefined && correlation.count !== 1) {
      throw new Error('lead single-update response count does not match the submitted target');
    }
    if (correlation?.requestIds !== undefined && correlation.requestIds.length !== 0) {
      throw new Error('lead single-update request ID correlation is not applicable');
    }
    if (correlation?.entityIds !== undefined) {
      if (correlation.entityIds.length !== 1 || value['id'] !== correlation.entityIds[0]) {
        throw new Error('lead single-update response ID does not match the submitted target');
      }
    }
    return;
  }

  const items = responseLeads(value);
  const responseIds = items
    .map((item) => item['id'])
    .filter((item): item is number => typeof item === 'number');
  assertUnique(responseIds, 'lead response IDs');
  const expectedCount =
    correlation?.count ?? correlation?.requestIds?.length ?? correlation?.entityIds?.length;
  if (expectedCount !== undefined && items.length !== expectedCount) {
    throw new Error('lead response item count does not match the submitted batch');
  }
  const requestIdSlots =
    correlation?.requestIds !== undefined ||
    (correlation?.entityIds === undefined && correlation?.count !== undefined)
      ? Array.from({ length: expectedCount ?? 0 }, (_, index) => correlation?.requestIds?.[index])
      : undefined;
  if (requestIdSlots !== undefined) {
    const expectedSlotKeys = requestIdSlots.map(requestIdSlotKey);
    assertUnique(expectedSlotKeys, 'lead request IDs');
    const actualSlotKeys: string[] = [];
    let missingResponseCount = 0;
    for (const item of items) {
      const requestId = item['request_id'];
      if (typeof requestId !== 'string') {
        missingResponseCount += 1;
        continue;
      }
      actualSlotKeys.push(resolveRequestIdSlot(requestId, requestIdSlots));
    }
    assertUnique(actualSlotKeys, 'lead response request IDs');
    const unmatchedMissingSlots = expectedSlotKeys.filter(
      (slot) => slot.startsWith('missing:') && !actualSlotKeys.includes(slot),
    );
    if (missingResponseCount !== unmatchedMissingSlots.length) {
      throw new Error('lead response request ID fallback is ambiguous');
    }
    if (missingResponseCount > 1) {
      throw new Error('lead response request ID fallback is ambiguous');
    }
    actualSlotKeys.push(...unmatchedMissingSlots);
    if (
      actualSlotKeys.length !== expectedSlotKeys.length ||
      expectedSlotKeys.some((slot) => !actualSlotKeys.includes(slot))
    ) {
      throw new Error('lead response request IDs do not match the submitted batch');
    }
  }
  if (correlation?.entityIds !== undefined) {
    if (
      responseIds.length !== items.length ||
      responseIds.length !== correlation.entityIds.length ||
      new Set(correlation.entityIds).size !== correlation.entityIds.length ||
      responseIds.some((id) => !correlation.entityIds?.includes(id))
    ) {
      throw new Error('lead response entity IDs do not match the submitted target');
    }
  }
}

function requestCorrelation(
  operationId: OperationId,
  argumentsValue: unknown,
): LeadBasicResponseCorrelation | undefined {
  if (!isRecord(argumentsValue)) return undefined;
  const identity = operationIdentityFromId(operationId);
  const body = argumentsValue['body'];
  if (identity.method === 'POST' && Array.isArray(body)) {
    const requestIds = body.filter(isRecord).map((item) => {
      const requestId = item['request_id'];
      return typeof requestId === 'string' ? requestId : undefined;
    });
    return { count: body.length, requestIds };
  }
  if (identity.method !== 'PATCH') return undefined;
  if (Array.isArray(body)) {
    const entityIds = body
      .filter(isRecord)
      .map((item) => item['id'])
      .filter((item): item is number => typeof item === 'number');
    return { count: body.length, entityIds };
  }
  if (identity.path.endsWith('/{id}') && typeof argumentsValue['id'] === 'number') {
    return { count: 1, entityIds: [argumentsValue['id']] };
  }
  return undefined;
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

export function parseLeadBasicResponse(
  operationId: unknown,
  response: BoundedHttpResponse,
  correlation?: LeadBasicResponseCorrelation,
): ResultEnvelope {
  const definition = leadBasicOperationDefinition(operationId);
  const identity = operationIdentityFromId(definition.id);
  const single = identity.path.endsWith('/{id}');
  const error = responseError(response);
  if (error !== undefined) return errorResult(definition.id, error);
  if (response.body.byteLength === 0) {
    return invalidMutationResponse(definition.id, response, 'empty-mutation-response');
  }
  if (
    !jsonMediaType(response.headers.get('content-type')) &&
    !jsonMediaType(definition.response.mediaType)
  ) {
    return invalidMutationResponse(definition.id, response, 'response-media-type-invalid');
  }
  let value: unknown;
  try {
    value = response.json();
  } catch {
    return invalidMutationResponse(definition.id, response, 'response-json-invalid');
  }
  const validation = leadBasicResponseValidators[definition.id]?.(value);
  if (validation === undefined || !validation.success) {
    return invalidMutationResponse(definition.id, response, 'response-schema-invalid');
  }
  try {
    assertResponseCorrelation(value, correlation, single);
  } catch {
    return invalidMutationResponse(definition.id, response, 'response-correlation-invalid');
  }
  const parsed = JsonValueSchema.safeParse(value);
  if (!parsed.success) {
    return invalidMutationResponse(definition.id, response, 'response-value-invalid');
  }
  return successResult(definition.id, parsed.data);
}

function validatedMaxBatchSize(options: LeadBasicHandlerOptions | undefined): number {
  const value = options?.maxBatchSize ?? DEFAULT_LEADS_BATCH_MAX;
  if (!Number.isSafeInteger(value) || value < 1 || value > PROJECT_LEADS_BATCH_MAX) {
    throw new TypeError(`lead-basic batch max must be between 1 and ${PROJECT_LEADS_BATCH_MAX}`);
  }
  return value;
}

export function createLeadBasicWorkflowHandlers(
  transport: ExecutorTransport,
  options?: LeadBasicHandlerOptions,
  composedRegistry?: Registry,
): LeadBasicWorkflowHandlers {
  const maximum = validatedMaxBatchSize(options);
  const handlers: Record<string, CustomWorkflowHandler> = {};
  for (const definition of leadDefinitions) {
    handlers[definition.id] = async ({
      arguments: argumentsValue,
      accountId,
      signal,
      observer,
    }) => {
      const args = assertArguments(argumentsValue);
      const body = args['body'];
      if (Array.isArray(body) && body.length > maximum) {
        throw new TypeError(`lead-basic batch contains more than ${maximum} items`);
      }
      const composedOperation = composedRegistry?.operations[definition.id];
      const request = compileLeadBasicRequest(
        definition.id,
        argumentsValue,
        accountId,
        signal,
        composedOperation,
      );
      const responseCorrelation = requestCorrelation(definition.id, argumentsValue);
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
        return {
          result: parseLeadBasicResponse(definition.id, response, responseCorrelation),
          dispatched,
        };
      } catch (error) {
        if (!dispatched) throw error;
        return {
          result: errorResult(
            definition.id,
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

export const createLeadsBasicWorkflowHandlers = createLeadBasicWorkflowHandlers;

export type LeadBasicComposition = {
  readonly registry: Registry;
  readonly customWorkflowHandlers: LeadBasicWorkflowHandlers;
  readonly mutationFieldExtractors: MutationFieldExtractors;
};

export function composeLeadBasic(
  registry: Registry,
  transport: ExecutorTransport,
  options?: LeadBasicHandlerOptions,
  overlayInput: unknown = leadBasicOverlayProjection,
): LeadBasicComposition {
  const composedRegistry = composeLeadBasicRegistry(registry, overlayInput);
  return Object.freeze({
    registry: composedRegistry,
    customWorkflowHandlers: createLeadBasicWorkflowHandlers(transport, options, composedRegistry),
    mutationFieldExtractors: leadBasicMutationFieldExtractors,
  });
}

export const composeLeadsBasic = composeLeadBasic;
export const composeLeadsBasicRegistry = composeLeadBasicRegistry;
