import { canonicalOperationId, type OperationId } from '../../../contracts/operation.js';
import type { JsonSchema } from '../../../registry/types.js';

export const CALLS_PATH = '/api/v4/calls';
export const CALLS_MAX_BATCH_SIZE = 50;
export const CALLS_BATCH_MAX = CALLS_MAX_BATCH_SIZE;
export const DEFAULT_CALLS_BATCH_MAX = CALLS_MAX_BATCH_SIZE;
export const PROJECT_CALLS_BATCH_MAX = CALLS_MAX_BATCH_SIZE;
export const CALLS_MAX_RESPONSE_ITEMS = CALLS_MAX_BATCH_SIZE;
export const CALLS_MAX_REQUEST_ID_LENGTH = 128;
export const CALLS_MAX_TEXT_LENGTH = 4096;
export const CALLS_MAX_OBJECT_PROPERTIES = 64;
export const CALLS_MAX_LINK_PROPERTIES = 64;
export const CALLS_MAX_RESPONSE_DEPTH = 6;
export const CALLS_MIN_INT32 = -2_147_483_648;
export const CALLS_MAX_INT32 = 2_147_483_647;

export const CALLS_DIRECTION_VALUES = Object.freeze(['inbound', 'outbound'] as const);
export const CALL_DIRECTION_VALUES = CALLS_DIRECTION_VALUES;

const maxSafeId = Number.MAX_SAFE_INTEGER;

export const callsPositiveIdSchema: JsonSchema = {
  type: 'integer',
  format: 'int64',
  minimum: 1,
  maximum: maxSafeId,
};

export const callsTimestampSchema: JsonSchema = {
  type: 'integer',
  format: 'int64',
  minimum: 0,
  maximum: maxSafeId,
};

export const callsInt32Schema: JsonSchema = {
  type: 'integer',
  format: 'int32',
  minimum: CALLS_MIN_INT32,
  maximum: CALLS_MAX_INT32,
};

export const callsTextSchema: JsonSchema = {
  type: 'string',
  minLength: 1,
  maxLength: CALLS_MAX_TEXT_LENGTH,
};

export const callsRequestIdSchema: JsonSchema = {
  type: 'string',
  minLength: 1,
  maxLength: CALLS_MAX_REQUEST_ID_LENGTH,
};

export const callsDirectionSchema: JsonSchema = {
  anyOf: [{ enum: [...CALLS_DIRECTION_VALUES], type: 'string' }, callsTextSchema],
};

export const callsCallResponsibleSchema: JsonSchema = {
  anyOf: [callsTextSchema, callsPositiveIdSchema, { type: 'null' }],
};

function objectSchema(
  properties: Readonly<Record<string, JsonSchema>>,
  required: readonly string[] = [],
  additionalProperties: JsonSchema = false,
  maxProperties = CALLS_MAX_OBJECT_PROPERTIES,
): JsonSchema {
  return { type: 'object', properties, required, additionalProperties, maxProperties };
}

function arraySchema(
  item: JsonSchema,
  minItems = 0,
  maxItems = CALLS_MAX_RESPONSE_ITEMS,
): JsonSchema {
  return { type: 'array', minItems, maxItems, items: item };
}

const callsResponseTextSchema: JsonSchema = {
  type: 'string',
  maxLength: CALLS_MAX_TEXT_LENGTH,
};

function boundedJsonValueSchema(depth: number): JsonSchema {
  const scalar: JsonSchema = {
    anyOf: [callsResponseTextSchema, { type: 'number' }, { type: 'boolean' }, { type: 'null' }],
  };
  if (depth === 0) return scalar;
  const nested = boundedJsonValueSchema(depth - 1);
  return {
    anyOf: [
      scalar,
      { type: 'array', maxItems: CALLS_MAX_RESPONSE_ITEMS, items: nested },
      {
        type: 'object',
        maxProperties: CALLS_MAX_OBJECT_PROPERTIES,
        propertyNames: callsResponseTextSchema,
        additionalProperties: nested,
      },
    ],
  };
}

const boundedAdditionalValueSchema = boundedJsonValueSchema(CALLS_MAX_RESPONSE_DEPTH);

const callsLinksSchema: JsonSchema = {
  type: 'object',
  maxProperties: CALLS_MAX_LINK_PROPERTIES,
  propertyNames: callsResponseTextSchema,
  additionalProperties: boundedAdditionalValueSchema,
};

const callsCreateItemProperties: Readonly<Record<string, JsonSchema>> = {
  call_responsible: callsCallResponsibleSchema,
  call_result: callsTextSchema,
  call_status: callsInt32Schema,
  created_at: callsTimestampSchema,
  created_by: callsPositiveIdSchema,
  direction: callsDirectionSchema,
  duration: callsInt32Schema,
  link: callsTextSchema,
  phone: callsTextSchema,
  request_id: callsRequestIdSchema,
  responsible_user_id: callsPositiveIdSchema,
  source: callsTextSchema,
  uniq: callsRequestIdSchema,
  updated_at: callsTimestampSchema,
  updated_by: callsPositiveIdSchema,
};

export const callsCreateItemSchema: JsonSchema = objectSchema(
  callsCreateItemProperties,
  ['direction', 'duration', 'source', 'phone'],
  false,
  15,
);

export const callsCreateBodySchema: JsonSchema = arraySchema(
  callsCreateItemSchema,
  1,
  CALLS_MAX_BATCH_SIZE,
);
export const callsRequestBodySchema = callsCreateBodySchema;
export const callsCreateRequestBodySchema = callsCreateBodySchema;

const callsEmbeddedEntitySchema: JsonSchema = objectSchema(
  { id: callsPositiveIdSchema, _links: callsLinksSchema },
  [],
  boundedAdditionalValueSchema,
  16,
);

const callsEmbeddedSchema: JsonSchema = objectSchema(
  { entity: callsEmbeddedEntitySchema },
  [],
  boundedAdditionalValueSchema,
  16,
);

export const callCreateResultSchema: JsonSchema = objectSchema(
  {
    _embedded: callsEmbeddedSchema,
    account_id: callsPositiveIdSchema,
    entity_id: callsPositiveIdSchema,
    entity_type: { anyOf: [callsTextSchema, callsInt32Schema] },
    id: callsPositiveIdSchema,
    request_id: callsRequestIdSchema,
  },
  [],
  boundedAdditionalValueSchema,
  16,
);

const callsErrorSchema: JsonSchema = {
  type: 'object',
  maxProperties: CALLS_MAX_OBJECT_PROPERTIES,
  propertyNames: callsResponseTextSchema,
  additionalProperties: boundedAdditionalValueSchema,
};

export const callsResponseSchema: JsonSchema = objectSchema(
  {
    _embedded: objectSchema(
      { calls: arraySchema(callCreateResultSchema) },
      [],
      boundedAdditionalValueSchema,
      16,
    ),
    _total_items: {
      type: 'integer',
      format: 'int32',
      minimum: 0,
      maximum: CALLS_MAX_INT32,
    },
    errors: arraySchema(callsErrorSchema),
  },
  [],
  boundedAdditionalValueSchema,
  16,
);
export const callResponseSchema = callsResponseSchema;
export const callsCreateResponseSchema = callsResponseSchema;
export const callCreateResponseSchema = callsResponseSchema;
export const callsCreateResultSchema = callCreateResultSchema;

export const callsCreateId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'POST',
  path: CALLS_PATH,
});
export const callCreateId = callsCreateId;
export const callsCreateOperationId = callsCreateId;
export const callCreateOperationId = callsCreateId;
export const Calls_create = callsCreateId;

export const callsOperationIds = Object.freeze({ Calls_create: callsCreateId });
export const callOperationIds = callsOperationIds;
export const callsCreateOperationIds = callsOperationIds;
export const callsWriteOperationIds = callsOperationIds;

export type CallsOverlayOperation = {
  readonly id: OperationId;
  readonly rawBody: false;
  readonly requestBodySchema: JsonSchema;
};
export type CallOverlayOperation = CallsOverlayOperation;

export const callsOverlayOperations: Readonly<Record<string, CallsOverlayOperation>> =
  Object.freeze({
    [callsCreateId]: {
      id: callsCreateId,
      rawBody: false,
      requestBodySchema: callsCreateBodySchema,
    },
  });
export const callOverlayOperations = callsOverlayOperations;
export const callsCreateOverlayOperations = callsOverlayOperations;

export const callsOverlayProjection = {
  schema_version: 1,
  source_metadata: {
    route_schema: {
      path: 'https://github.com/Hexlet/amocrm-api/blob/5a24b11242c66c5b64e4a0d1c107a45ee9dfbab3/tsp-output/schema/openapi.yaml',
      revision: '5a24b11242c66c5b64e4a0d1c107a45ee9dfbab3',
      role: 'exact Calls_create route, method, operation ID and response model extract',
    },
    model_schema: {
      path: 'https://github.com/Hexlet/amocrm-api/blob/5a24b11242c66c5b64e4a0d1c107a45ee9dfbab3/sections/calls.tsp',
      revision: '5a24b11242c66c5b64e4a0d1c107a45ee9dfbab3',
      role: 'CallCreateItem and CallCreateResponse field evidence',
    },
    official_behavior: {
      path: 'https://github.com/amocrm/amocrm-api-php/blob/a0072fec651b84500c6767f98bbab6d1c8df9ce4/examples/calls.php',
      revision: 'a0072fec651b84500c6767f98bbab6d1c8df9ce4',
      role: 'official SDK example logs an incoming call; it does not dial an external recipient',
    },
    request_behavior: {
      route: CALLS_PATH,
      method: 'POST',
      root: 'array',
      max_batch_items: CALLS_MAX_BATCH_SIZE,
      required_item_fields: ['direction', 'duration', 'source', 'phone'],
      optional_item_fields: [
        'uniq',
        'link',
        'call_responsible',
        'call_result',
        'call_status',
        'responsible_user_id',
        'created_by',
        'updated_by',
        'created_at',
        'updated_at',
        'request_id',
      ],
      correlation_field: 'request_id',
      link_behavior: 'opaque audio or recording URL is logged as data and is never fetched locally',
    },
    response_behavior: {
      documented_success_status: 200,
      documented_media_type: 'application/json',
      response_items_max: CALLS_MAX_RESPONSE_ITEMS,
      correlation: 'response calls are matched by count and request_id when supplied',
      account_binding: 'response account_id must match the configured account when present',
    },
    risk: {
      effect: 'create-or-action',
      level: 'medium',
      blast_radius: 'batch-or-account',
      external_effect: 'internal-crm-change',
      confirmation: 'conditional',
      operation: 'call logging only; no external dialing is inferred or implemented',
      retry: 'none',
      unknown_outcome: 'after-dispatch reconciliation required for 408, 5xx and invalid responses',
    },
    privacy: {
      phone: 'personal data is forwarded only to the requested CRM endpoint',
      link: 'audio URL is treated as an opaque string and is not fetched by the local runtime',
      response: 'bounded JSON-safe projection; no audio bytes are downloaded',
    },
    composition: {
      consumer: 'operation registry',
      registry: 'composeCallsRegistry',
      handlers: 'createCallsWorkflowHandlers',
      extractor: 'callsMutationFieldExtractors',
      runtime: 'runtime-composition',
    },
  },
  operations: {
    [callsCreateId]: {
      rawBody: false,
      requestBodySchema: callsCreateBodySchema,
    },
  },
} as const;

export const callOverlayProjection = callsOverlayProjection;
export const callsCreateOverlayProjection = callsOverlayProjection;
export const callsOverlay = Object.freeze({
  schemaVersion: 1 as const,
  source: 'specs/overlays/communication/calls/operations.json',
  operations: callsOverlayOperations,
});
export const callOverlay = callsOverlay;
