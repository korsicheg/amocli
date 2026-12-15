import { canonicalOperationId, type OperationId } from '../../../contracts/operation.js';
import type { JsonSchema } from '../../../registry/types.js';

export const LOSS_REASONS_PATH = '/api/v4/leads/loss_reasons';
export const LOSS_REASONS_BATCH_MAX = 50;
export const LOSS_REASONS_COLLECTION_MAX = 250;
export const LOSS_REASONS_MAX_STRING_LENGTH = 255;
export const LOSS_REASONS_MAX_REQUEST_ID_LENGTH = 128;

export const lossReasonIdSchema: JsonSchema = {
  type: 'integer',
  format: 'int64',
  minimum: 1,
  maximum: Number.MAX_SAFE_INTEGER,
};

export const lossReasonNameSchema: JsonSchema = {
  type: 'string',
  minLength: 1,
  maxLength: LOSS_REASONS_MAX_STRING_LENGTH,
};

export const lossReasonSortSchema: JsonSchema = {
  type: 'integer',
  format: 'int32',
  minimum: -2_147_483_648,
  maximum: 2_147_483_647,
};

export const lossReasonRequestIdSchema: JsonSchema = {
  type: 'string',
  minLength: 1,
  maxLength: LOSS_REASONS_MAX_REQUEST_ID_LENGTH,
};

function objectSchema(
  properties: Readonly<Record<string, JsonSchema>>,
  required: readonly string[] = [],
  additionalProperties = false,
  extra: Readonly<Record<string, unknown>> = {},
): JsonSchema {
  return {
    type: 'object',
    properties,
    required,
    additionalProperties,
    ...extra,
  };
}

function batchSchema(item: JsonSchema): JsonSchema {
  return {
    type: 'array',
    minItems: 1,
    maxItems: LOSS_REASONS_BATCH_MAX,
    items: item,
  };
}

const hasNameOrSort: JsonSchema = {
  anyOf: [{ required: ['name'] }, { required: ['sort'] }],
};

export const lossReasonAddItemSchema = objectSchema(
  {
    name: lossReasonNameSchema,
    request_id: lossReasonRequestIdSchema,
    sort: lossReasonSortSchema,
  },
  ['name'],
);

export const lossReasonAddBodySchema = batchSchema(lossReasonAddItemSchema);

export const lossReasonUpdateItemSchema = objectSchema(
  {
    id: lossReasonIdSchema,
    name: lossReasonNameSchema,
    request_id: lossReasonRequestIdSchema,
    sort: lossReasonSortSchema,
  },
  ['id'],
  false,
  { allOf: [hasNameOrSort] },
);

export const lossReasonUpdateBodySchema = batchSchema(lossReasonUpdateItemSchema);

export const lossReasonUpdateOneBodySchema = objectSchema(
  {
    name: lossReasonNameSchema,
    request_id: lossReasonRequestIdSchema,
    sort: lossReasonSortSchema,
  },
  [],
  false,
  { allOf: [hasNameOrSort] },
);

export const lossReasonsGetId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'GET',
  path: LOSS_REASONS_PATH,
});

export const lossReasonsGetOneId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'GET',
  path: `${LOSS_REASONS_PATH}/{id}`,
});

export const lossReasonsUpdateId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'PATCH',
  path: LOSS_REASONS_PATH,
});

export const lossReasonsUpdateOneId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'PATCH',
  path: `${LOSS_REASONS_PATH}/{id}`,
});

export const lossReasonsAddId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'POST',
  path: LOSS_REASONS_PATH,
});

export const lossReasonsDeleteOneId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'DELETE',
  path: `${LOSS_REASONS_PATH}/{id}`,
});

export const lossReasonGetId = lossReasonsGetId;
export const lossReasonGetOneId = lossReasonsGetOneId;
export const lossReasonUpdateId = lossReasonsUpdateId;
export const lossReasonUpdateOneId = lossReasonsUpdateOneId;
export const lossReasonAddId = lossReasonsAddId;
export const lossReasonDeleteOneId = lossReasonsDeleteOneId;

export const LossReasons_get = lossReasonsGetId;
export const LossReasons_getOne = lossReasonsGetOneId;
export const LossReasons_update = lossReasonsUpdateId;
export const LossReasons_updateOne = lossReasonsUpdateOneId;
export const LossReasons_add = lossReasonsAddId;
export const LossReasons_deleteOne = lossReasonsDeleteOneId;

export const lossReasonsOperationIds = Object.freeze({
  LossReasons_get: lossReasonsGetId,
  LossReasons_getOne: lossReasonsGetOneId,
  LossReasons_update: lossReasonsUpdateId,
  LossReasons_updateOne: lossReasonsUpdateOneId,
  LossReasons_add: lossReasonsAddId,
  LossReasons_deleteOne: lossReasonsDeleteOneId,
});
export const lossReasonOperationIds = lossReasonsOperationIds;

export type LossReasonsOverlayOperation = {
  readonly id: OperationId;
  readonly rawBody: false;
  readonly requestBodySchema?: JsonSchema;
};

export const lossReasonsOverlayOperations: Readonly<Record<string, LossReasonsOverlayOperation>> =
  Object.freeze({
    [lossReasonsGetId]: { id: lossReasonsGetId, rawBody: false },
    [lossReasonsGetOneId]: { id: lossReasonsGetOneId, rawBody: false },
    [lossReasonsUpdateId]: {
      id: lossReasonsUpdateId,
      rawBody: false,
      requestBodySchema: lossReasonUpdateBodySchema,
    },
    [lossReasonsUpdateOneId]: {
      id: lossReasonsUpdateOneId,
      rawBody: false,
      requestBodySchema: lossReasonUpdateOneBodySchema,
    },
    [lossReasonsAddId]: {
      id: lossReasonsAddId,
      rawBody: false,
      requestBodySchema: lossReasonAddBodySchema,
    },
    [lossReasonsDeleteOneId]: { id: lossReasonsDeleteOneId, rawBody: false },
  });

export const lossReasonsOverlayProjection = Object.freeze({
  schema_version: 1 as const,
  source_metadata: {
    sdk_behavior: {
      path: 'https://github.com/amocrm/amocrm-api-php/blob/a0072fec651b84500c6767f98bbab6d1c8df9ce4/src/AmoCRM/EntitiesServices/Leads/LossReasons.php',
      revision: 'a0072fec651b84500c6767f98bbab6d1c8df9ce4',
      role: 'official loss-reason collection, single-entity and deletion behavior',
    },
    composition: {
      consumer: 'operation registry',
      registry: 'composeLossReasonsRegistry',
      handlers: 'createLossReasonsWorkflowHandlers',
    },
  },
  operations: {
    [lossReasonsGetId]: { rawBody: false },
    [lossReasonsGetOneId]: { rawBody: false },
    [lossReasonsUpdateId]: {
      rawBody: false,
      requestBodySchema: lossReasonUpdateBodySchema,
    },
    [lossReasonsUpdateOneId]: {
      rawBody: false,
      requestBodySchema: lossReasonUpdateOneBodySchema,
    },
    [lossReasonsAddId]: {
      rawBody: false,
      requestBodySchema: lossReasonAddBodySchema,
    },
    [lossReasonsDeleteOneId]: { rawBody: false },
  },
});

export const lossReasonOverlayProjection = lossReasonsOverlayProjection;
export const lossReasonsOverlay = lossReasonsOverlayProjection;
export const lossReasonOverlay = lossReasonsOverlayProjection;

export const lossReasonCreateItemSchema = lossReasonAddItemSchema;
export const lossReasonCreateBodySchema = lossReasonAddBodySchema;
export const lossReasonsCreateId = lossReasonsAddId;
export const LossReasons_create = LossReasons_add;
