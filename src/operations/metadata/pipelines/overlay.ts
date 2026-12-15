import { canonicalOperationId, type OperationId } from '../../../contracts/operation.js';
import type { JsonSchema } from '../../../registry/types.js';

const MAX_SAFE_ID = Number.MAX_SAFE_INTEGER;
const MAX_BATCH_SIZE = 50;

const positiveIdSchema: JsonSchema = {
  type: 'integer',
  format: 'int64',
  minimum: 1,
  maximum: MAX_SAFE_ID,
};
const sortSchema: JsonSchema = {
  type: 'integer',
  format: 'int32',
  minimum: -2_147_483_648,
  maximum: 2_147_483_647,
};
const textSchema: JsonSchema = { type: 'string', minLength: 1 };
const requestIdSchema: JsonSchema = { type: 'string', minLength: 1, maxLength: 128 };
const booleanSchema: JsonSchema = { type: 'boolean' };

function objectSchema(
  properties: Readonly<Record<string, JsonSchema>>,
  required: readonly string[] = [],
  additionalProperties = false,
): JsonSchema {
  return {
    type: 'object',
    properties,
    required,
    additionalProperties,
  };
}

function arraySchema(item: JsonSchema, minItems = 0, maxItems = MAX_BATCH_SIZE): JsonSchema {
  return { type: 'array', items: item, minItems, maxItems };
}

const descriptionSchema = objectSchema({
  description: textSchema,
  id: positiveIdSchema,
  level: textSchema,
});

const pipelineStatusCreateSchema = objectSchema(
  {
    color: textSchema,
    descriptions: arraySchema(descriptionSchema),
    name: textSchema,
    request_id: requestIdSchema,
    sort: sortSchema,
  },
  ['name'],
);

const pipelineCreateEmbeddedSchema = objectSchema({
  statuses: arraySchema(pipelineStatusCreateSchema),
});

const supportedMutableFieldConstraint = {
  anyOf: [
    { required: ['name'] },
    { required: ['sort'] },
    { required: ['is_main'] },
    { required: ['is_unsorted_on'] },
    { required: ['is_archive'] },
  ],
};

const pipelineCreateItemSchema = objectSchema(
  {
    _embedded: pipelineCreateEmbeddedSchema,
    is_main: booleanSchema,
    is_unsorted_on: booleanSchema,
    name: textSchema,
    request_id: requestIdSchema,
    sort: sortSchema,
  },
  ['name', 'sort', 'is_main', 'is_unsorted_on'],
);

const pipelineUpdateItemSchema: JsonSchema = {
  type: 'object',
  properties: {
    id: positiveIdSchema,
    is_archive: booleanSchema,
    is_main: booleanSchema,
    is_unsorted_on: booleanSchema,
    name: textSchema,
    request_id: requestIdSchema,
    sort: sortSchema,
  },
  required: ['id'],
  additionalProperties: false,
  anyOf: supportedMutableFieldConstraint.anyOf,
};

const updateByIdBodySchema: JsonSchema = {
  type: 'object',
  properties: {
    is_archive: booleanSchema,
    is_main: booleanSchema,
    is_unsorted_on: booleanSchema,
    name: textSchema,
    request_id: requestIdSchema,
    sort: sortSchema,
  },
  required: [],
  additionalProperties: false,
  anyOf: supportedMutableFieldConstraint.anyOf,
};

export const pipelinesCreateBodySchema = arraySchema(pipelineCreateItemSchema, 1);
export const pipelinesUpdateBodySchema = arraySchema(pipelineUpdateItemSchema, 1);
export const pipelinesUpdateByIdBodySchema = updateByIdBodySchema;

export const pipelinesUpdateId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'PATCH',
  path: '/api/v4/leads/pipelines',
});
export const pipelinesUpdateByIdId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'PATCH',
  path: '/api/v4/leads/pipelines/{id}',
});
export const pipelinesCreateId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'POST',
  path: '/api/v4/leads/pipelines',
});
export const pipelinesDeleteByIdId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'DELETE',
  path: '/api/v4/leads/pipelines/{id}',
});

export const Pipelines_update = pipelinesUpdateId;
export const Pipelines_updateById = pipelinesUpdateByIdId;
export const Pipelines_create = pipelinesCreateId;
export const Pipelines_deleteById = pipelinesDeleteByIdId;

export const pipelinesOperationIds = Object.freeze({
  Pipelines_update: pipelinesUpdateId,
  Pipelines_updateById: pipelinesUpdateByIdId,
  Pipelines_create: pipelinesCreateId,
  Pipelines_deleteById: pipelinesDeleteByIdId,
});
export const pipelineOperationIds = pipelinesOperationIds;
export const pipelineMutationOperationIds = pipelinesOperationIds;

export type PipelineOverlayOperation = {
  readonly id: OperationId;
  readonly rawBody: false;
};

export const pipelineOverlayOperations: Readonly<Record<string, PipelineOverlayOperation>> =
  Object.freeze({
    [pipelinesUpdateId]: { id: pipelinesUpdateId, rawBody: false },
    [pipelinesUpdateByIdId]: { id: pipelinesUpdateByIdId, rawBody: false },
    [pipelinesCreateId]: { id: pipelinesCreateId, rawBody: false },
    [pipelinesDeleteByIdId]: { id: pipelinesDeleteByIdId, rawBody: false },
  });

export const pipelinesOverlayProjection = Object.freeze({
  schema_version: 1 as const,
  source_metadata: {
    local_schema: {
      path: 'specs/inventory/operations.json',
      operation_ids: Object.values(pipelinesOperationIds),
      routes: ['/api/v4/leads/pipelines', '/api/v4/leads/pipelines/{id}'],
    },
    composition: {
      registry: 'composePipelinesRegistry',
      handlers: 'createPipelineWorkflowHandlers',
    },
  },
  operations: {
    [pipelinesUpdateId]: {
      rawBody: false,
      requestBodySchema: pipelinesUpdateBodySchema,
    },
    [pipelinesUpdateByIdId]: {
      rawBody: false,
      requestBodySchema: pipelinesUpdateByIdBodySchema,
    },
    [pipelinesCreateId]: {
      rawBody: false,
      requestBodySchema: pipelinesCreateBodySchema,
    },
    [pipelinesDeleteByIdId]: {
      rawBody: false,
    },
  },
});

export const pipelineOverlayProjection = pipelinesOverlayProjection;
export const pipelineOverlay = pipelinesOverlayProjection;
export const pipelinesOverlay = pipelinesOverlayProjection;
export const pipelinesMutationOverlayProjection = pipelinesOverlayProjection;
export const pipelinesOverlayOperations = pipelineOverlayOperations;

export {
  descriptionSchema,
  pipelineCreateEmbeddedSchema,
  pipelineCreateItemSchema,
  pipelineStatusCreateSchema,
  updateByIdBodySchema,
  pipelineUpdateItemSchema,
  positiveIdSchema,
  sortSchema,
};
