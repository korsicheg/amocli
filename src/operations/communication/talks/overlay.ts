import { canonicalOperationId, type OperationId } from '../../../contracts/operation.js';
import type { JsonSchema } from '../../../registry/types.js';

export const TALKS_PATH = '/api/v4/talks';
export const TALKS_MAX_RESPONSE_ITEMS = 250;
export const TALKS_MAX_LINK_PROPERTIES = 64;
export const TALKS_MAX_OBJECT_PROPERTIES = 64;
export const TALKS_MAX_TEXT_LENGTH = 2048;
export const TALKS_MAX_RESPONSE_DEPTH = 5;
export const TALKS_MIN_INT32 = -2_147_483_648;
export const TALKS_MAX_INT32 = 2_147_483_647;

export const talksGetByIdId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'GET',
  path: '/api/v4/talks/{id}',
});
export const talksCloseId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'POST',
  path: '/api/v4/talks/{id}/close',
});

export const Talks_getById = talksGetByIdId;
export const Talks_close = talksCloseId;
export const talksGetId = talksGetByIdId;
export const talksCloseOperationId = talksCloseId;
export const talksGetByIdOperationId = talksGetByIdId;
export const talkGetByIdId = talksGetByIdId;
export const talkCloseId = talksCloseId;

export const talksOperationIds = Object.freeze({
  Talks_getById: talksGetByIdId,
  Talks_close: talksCloseId,
});
export const talkOperationIds = talksOperationIds;

const positiveIdSchema: JsonSchema = {
  type: 'integer',
  format: 'int64',
  minimum: 1,
  maximum: Number.MAX_SAFE_INTEGER,
};
const timestampSchema: JsonSchema = {
  type: 'integer',
  format: 'int64',
  minimum: 0,
  maximum: Number.MAX_SAFE_INTEGER,
};
const textSchema: JsonSchema = { type: 'string', maxLength: TALKS_MAX_TEXT_LENGTH };

function objectSchema(
  properties: Readonly<Record<string, JsonSchema>>,
  required: readonly string[] = [],
  additionalProperties: JsonSchema = false,
  maxProperties = TALKS_MAX_OBJECT_PROPERTIES,
): JsonSchema {
  return {
    type: 'object',
    properties,
    required,
    additionalProperties,
    maxProperties,
  };
}

function arraySchema(item: JsonSchema, maxItems = TALKS_MAX_RESPONSE_ITEMS): JsonSchema {
  return { type: 'array', minItems: 0, maxItems, items: item };
}

function boundedJsonValueSchema(depth: number): JsonSchema {
  const scalar: JsonSchema = {
    anyOf: [textSchema, { type: 'number' }, { type: 'boolean' }, { type: 'null' }],
  };
  if (depth === 0) return scalar;
  const nested = boundedJsonValueSchema(depth - 1);
  return {
    anyOf: [
      scalar,
      { type: 'array', maxItems: TALKS_MAX_RESPONSE_ITEMS, items: nested },
      {
        type: 'object',
        maxProperties: TALKS_MAX_OBJECT_PROPERTIES,
        propertyNames: textSchema,
        additionalProperties: nested,
      },
    ],
  };
}

const boundedAdditionalValueSchema = boundedJsonValueSchema(TALKS_MAX_RESPONSE_DEPTH);
const halLinksSchema: JsonSchema = {
  type: 'object',
  maxProperties: TALKS_MAX_LINK_PROPERTIES,
  propertyNames: textSchema,
  additionalProperties: boundedAdditionalValueSchema,
};
const referenceEntitySchema = objectSchema(
  { id: positiveIdSchema, _links: halLinksSchema },
  ['id'],
  boundedAdditionalValueSchema,
  16,
);
const embeddedSchema = objectSchema(
  {
    contacts: arraySchema(referenceEntitySchema),
    customers: arraySchema(referenceEntitySchema),
    leads: arraySchema(referenceEntitySchema),
  },
  [],
  boundedAdditionalValueSchema,
  16,
);

export const talksResponseSchema: JsonSchema = objectSchema(
  {
    _embedded: embeddedSchema,
    _links: halLinksSchema,
    account_id: positiveIdSchema,
    chat_id: textSchema,
    contact_id: positiveIdSchema,
    created_at: timestampSchema,
    entity_id: { anyOf: [positiveIdSchema, { type: 'null' }] },
    entity_type: { anyOf: [textSchema, { type: 'null' }] },
    is_in_work: { type: 'boolean' },
    is_read: { type: 'boolean' },
    missed_at: { anyOf: [timestampSchema, { type: 'null' }] },
    origin: textSchema,
    rate: {
      type: 'integer',
      format: 'int32',
      minimum: TALKS_MIN_INT32,
      maximum: TALKS_MAX_INT32,
    },
    talk_id: positiveIdSchema,
    updated_at: timestampSchema,
  },
  ['talk_id'],
  boundedAdditionalValueSchema,
);

export const talkResponseSchema = talksResponseSchema;

export const talkCloseBodySchema: JsonSchema = objectSchema(
  { force_close: { type: 'boolean' } },
  [],
  false,
  1,
);
export const talksCloseBodySchema = talkCloseBodySchema;

export const talksEmptyResponseSchema: JsonSchema = objectSchema(
  { _embedded: objectSchema({}, [], boundedAdditionalValueSchema, 16), _links: halLinksSchema },
  [],
  boundedAdditionalValueSchema,
  16,
);
export const talkEmptyResponseSchema = talksEmptyResponseSchema;

export type TalksOverlayOperation = {
  readonly id: OperationId;
  readonly rawBody: false;
  readonly requestBodySchema?: JsonSchema;
};

export const talksOverlayOperations: Readonly<Record<string, TalksOverlayOperation>> =
  Object.freeze({
    [talksGetByIdId]: { id: talksGetByIdId, rawBody: false },
    [talksCloseId]: { id: talksCloseId, rawBody: false, requestBodySchema: talkCloseBodySchema },
  });
export const talkOverlayOperations = talksOverlayOperations;

export const talksOverlayProjection = {
  schema_version: 1,
  source_metadata: {
    route_schema: {
      path: 'https://github.com/Hexlet/amocrm-api/blob/5a24b11242c66c5b64e4a0d1c107a45ee9dfbab3/tsp-output/schema/openapi.yaml',
      revision: '5a24b11242c66c5b64e4a0d1c107a45ee9dfbab3',
      role: 'exact talks routes, methods, operation IDs and response model extract',
    },
    official_behavior: {
      path: 'https://github.com/amocrm/amocrm-api-php/blob/a0072fec651b84500c6767f98bbab6d1c8df9ce4/examples/talks_actions.php',
      revision: 'a0072fec651b84500c6767f98bbab6d1c8df9ce4',
      role: 'official SDK corroboration for get-one and close-by-talk-id behavior',
    },
    response_behavior: {
      media_type: 'application/json',
      get: 'talk_id is required for correlation with the requested path id',
      close: 'bounded EmptyResponse; exact documented success status is 200',
      additive_fields: 'bounded JSON-safe values only',
    },
    risk: {
      close:
        'force_close defaults false and may start the NPS bot; classify as may-contact-recipient with always confirmation',
      retry: 'safe reads only; no mutation retries',
      unknown_outcome:
        'after-dispatch reconciliation required for 408, 5xx and invalid mutation responses',
    },
    composition: {
      consumer: 'operation registry',
      registry: 'composeTalksRegistry',
      handlers: 'createTalksWorkflowHandlers',
    },
  },
  operations: {
    [talksGetByIdId]: { rawBody: false },
    [talksCloseId]: { rawBody: false, requestBodySchema: talkCloseBodySchema },
  },
} as const;

export const talkOverlayProjection = talksOverlayProjection;
export const talksOverlay = Object.freeze({
  schemaVersion: 1 as const,
  source: 'specs/overlays/communication/talks/operations.json',
  operations: talksOverlayOperations,
});
export const talkOverlay = talksOverlay;
