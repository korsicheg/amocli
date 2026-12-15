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

const statusMutableFields = {
  color: textSchema,
  descriptions: arraySchema(descriptionSchema),
  name: textSchema,
  request_id: requestIdSchema,
  sort: sortSchema,
} satisfies Readonly<Record<string, JsonSchema>>;

const supportedMutableFieldConstraint = {
  anyOf: [
    { required: ['color'] },
    { required: ['descriptions'] },
    { required: ['name'] },
    { required: ['sort'] },
  ],
};

const statusCreateItemSchema = objectSchema(statusMutableFields, ['name']);

const statusUpdateItemSchema: JsonSchema = {
  type: 'object',
  properties: {
    id: positiveIdSchema,
    ...statusMutableFields,
  },
  required: ['id'],
  additionalProperties: false,
  anyOf: supportedMutableFieldConstraint.anyOf,
};

const statusUpdateByIdBodySchema: JsonSchema = {
  type: 'object',
  properties: statusMutableFields,
  required: [],
  additionalProperties: false,
  anyOf: supportedMutableFieldConstraint.anyOf,
};

export const pipelineStatusDescriptionSchema = descriptionSchema;
export const pipelineStatusCreateItemSchema = statusCreateItemSchema;
export const pipelineStatusUpdateItemSchema = statusUpdateItemSchema;
export const pipelineStatusesCreateBodySchema = arraySchema(statusCreateItemSchema, 1);
export const pipelineStatusesUpdateBodySchema = arraySchema(statusUpdateItemSchema, 1);
export const pipelineStatusesUpdateByIdBodySchema = statusUpdateByIdBodySchema;
export const pipelineStatusCreateBodySchema = pipelineStatusesCreateBodySchema;
export const pipelineStatusUpdateBodySchema = pipelineStatusesUpdateBodySchema;
export const pipelineStatusUpdateByIdBodySchema = pipelineStatusesUpdateByIdBodySchema;

const statusPath = '/api/v4/leads/pipelines/{pipeline_id}/statuses';

export const pipelineStatusesUpdateId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'PATCH',
  path: statusPath,
});
export const pipelineStatusesUpdateByIdId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'PATCH',
  path: `${statusPath}/{id}`,
});
export const pipelineStatusesCreateId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'POST',
  path: statusPath,
});
export const pipelineStatusesDeleteByIdId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'DELETE',
  path: `${statusPath}/{id}`,
});

export const PipelineStatuses_update = pipelineStatusesUpdateId;
export const PipelineStatuses_updateById = pipelineStatusesUpdateByIdId;
export const PipelineStatuses_create = pipelineStatusesCreateId;
export const PipelineStatuses_deleteById = pipelineStatusesDeleteByIdId;

export const pipelineStatusUpdateId = pipelineStatusesUpdateId;
export const pipelineStatusUpdateByIdId = pipelineStatusesUpdateByIdId;
export const pipelineStatusCreateId = pipelineStatusesCreateId;
export const pipelineStatusDeleteByIdId = pipelineStatusesDeleteByIdId;

export const pipelineStatusesOperationIds = Object.freeze({
  PipelineStatuses_update: pipelineStatusesUpdateId,
  PipelineStatuses_updateById: pipelineStatusesUpdateByIdId,
  PipelineStatuses_create: pipelineStatusesCreateId,
  PipelineStatuses_deleteById: pipelineStatusesDeleteByIdId,
});
export const pipelineStatusOperationIds = pipelineStatusesOperationIds;
export const pipelineStatusMutationOperationIds = pipelineStatusesOperationIds;

export type PipelineStatusOverlayOperation = {
  readonly id: OperationId;
  readonly rawBody: false;
  readonly requestBodySchema?: JsonSchema;
};

export const pipelineStatusOverlayOperations: Readonly<
  Record<string, PipelineStatusOverlayOperation>
> = Object.freeze({
  [pipelineStatusesUpdateId]: {
    id: pipelineStatusesUpdateId,
    rawBody: false,
    requestBodySchema: pipelineStatusesUpdateBodySchema,
  },
  [pipelineStatusesUpdateByIdId]: {
    id: pipelineStatusesUpdateByIdId,
    rawBody: false,
    requestBodySchema: pipelineStatusesUpdateByIdBodySchema,
  },
  [pipelineStatusesCreateId]: {
    id: pipelineStatusesCreateId,
    rawBody: false,
    requestBodySchema: pipelineStatusesCreateBodySchema,
  },
  [pipelineStatusesDeleteByIdId]: {
    id: pipelineStatusesDeleteByIdId,
    rawBody: false,
  },
});

export const pipelineStatusesOverlayProjection = Object.freeze({
  schema_version: 1 as const,
  source_metadata: {
    local_schema: {
      path: 'specs/inventory/operations.json',
      operation_ids: Object.values(pipelineStatusesOperationIds),
      routes: [statusPath, `${statusPath}/{id}`],
    },
    composition: {
      registry: 'composePipelineStatusesRegistry',
      handlers: 'createPipelineStatusesWorkflowHandlers',
    },
  },
  operations: {
    [pipelineStatusesUpdateId]: {
      rawBody: false,
      requestBodySchema: pipelineStatusesUpdateBodySchema,
    },
    [pipelineStatusesUpdateByIdId]: {
      rawBody: false,
      requestBodySchema: pipelineStatusesUpdateByIdBodySchema,
    },
    [pipelineStatusesCreateId]: {
      rawBody: false,
      requestBodySchema: pipelineStatusesCreateBodySchema,
    },
    [pipelineStatusesDeleteByIdId]: {
      rawBody: false,
    },
  },
});

export const pipelineStatusOverlayProjection = pipelineStatusesOverlayProjection;
export const pipelineStatusesOverlay = pipelineStatusesOverlayProjection;
export const pipelineStatusOverlay = pipelineStatusesOverlayProjection;
export const pipelineStatusesMutationOverlayProjection = pipelineStatusesOverlayProjection;
export const pipelineStatusesOverlayOperations = pipelineStatusOverlayOperations;
export const pipelineStatusMutationOverlayProjection = pipelineStatusesOverlayProjection;

export {
  descriptionSchema,
  positiveIdSchema,
  sortSchema,
  statusCreateItemSchema,
  statusUpdateByIdBodySchema,
  statusUpdateItemSchema,
};
