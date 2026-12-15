import { canonicalOperationId, type OperationId } from '../../../contracts/operation.js';
import type { JsonSchema } from '../../../registry/types.js';

export const CUSTOMER_STATUSES_PATH = '/api/v4/customers/statuses' as const;
export const CUSTOMER_STATUS_BY_ID_PATH = '/api/v4/customers/statuses/{id}' as const;
export const CUSTOMER_STATUSES_CREATE_PATH = CUSTOMER_STATUSES_PATH;
export const CUSTOMER_STATUSES_UPDATE_BY_ID_PATH = CUSTOMER_STATUS_BY_ID_PATH;
export const CUSTOMER_STATUSES_DELETE_BY_ID_PATH = CUSTOMER_STATUS_BY_ID_PATH;
export const CUSTOMER_STATUS_CREATE_PATH = CUSTOMER_STATUSES_CREATE_PATH;
export const CUSTOMER_STATUS_UPDATE_BY_ID_PATH = CUSTOMER_STATUSES_UPDATE_BY_ID_PATH;
export const CUSTOMER_STATUS_DELETE_BY_ID_PATH = CUSTOMER_STATUSES_DELETE_BY_ID_PATH;

export const CUSTOMER_STATUSES_WRITE_BATCH_MAX = 50;
export const CUSTOMER_STATUSES_BATCH_MAX = CUSTOMER_STATUSES_WRITE_BATCH_MAX;
export const DEFAULT_CUSTOMER_STATUSES_BATCH_MAX = CUSTOMER_STATUSES_WRITE_BATCH_MAX;
export const PROJECT_CUSTOMER_STATUSES_BATCH_MAX = CUSTOMER_STATUSES_WRITE_BATCH_MAX;
export const CUSTOMER_STATUSES_MAX_TEXT_LENGTH = 4096;
export const CUSTOMER_STATUSES_MAX_REQUEST_ID_LENGTH = 128;
export const CUSTOMER_STATUSES_MAX_PROPERTIES = 64;

const MAX_SAFE_ID = Number.MAX_SAFE_INTEGER;

const positiveId: JsonSchema = {
  type: 'integer',
  format: 'int64',
  minimum: 1,
  maximum: MAX_SAFE_ID,
};

const text: JsonSchema = {
  type: 'string',
  minLength: 1,
  maxLength: CUSTOMER_STATUSES_MAX_TEXT_LENGTH,
};

const sort: JsonSchema = {
  type: 'integer',
  minimum: -MAX_SAFE_ID,
  maximum: MAX_SAFE_ID,
};

const requestId: JsonSchema = {
  type: 'string',
  minLength: 1,
  maxLength: CUSTOMER_STATUSES_MAX_REQUEST_ID_LENGTH,
};

function objectSchema(
  properties: Readonly<Record<string, JsonSchema>>,
  required: readonly string[] = [],
  maxProperties?: number,
): JsonSchema {
  return {
    type: 'object',
    properties,
    required,
    additionalProperties: false,
    ...(maxProperties === undefined ? {} : { maxProperties }),
  };
}

function arraySchema(item: JsonSchema, minItems: number, maxItems: number): JsonSchema {
  return { type: 'array', minItems, maxItems, items: item };
}

const customerStatusCreateItemSchemaInternal = objectSchema(
  {
    request_id: requestId,
    name: text,
    sort,
    color: text,
  },
  ['name', 'sort'],
  4,
);

export const customerStatusCreateItemSchema = customerStatusCreateItemSchemaInternal;
export const customerStatusesCreateBodySchema = arraySchema(
  customerStatusCreateItemSchemaInternal,
  1,
  CUSTOMER_STATUSES_WRITE_BATCH_MAX,
);
export const customerStatusCreateBodySchema = customerStatusesCreateBodySchema;
export const customerStatusesCreateRequestBodySchema = customerStatusesCreateBodySchema;

export const customerStatusesUpdateByIdBodySchema: JsonSchema = {
  allOf: [
    objectSchema(
      {
        name: text,
        sort,
        color: text,
        request_id: requestId,
      },
      [],
      4,
    ),
    {
      anyOf: [
        { required: ['name'] },
        { required: ['sort'] },
        { required: ['color'] },
        { required: ['request_id'] },
      ],
    },
  ],
};
export const customerStatusUpdateByIdBodySchema = customerStatusesUpdateByIdBodySchema;
export const customerStatusesUpdateByIdRequestBodySchema = customerStatusesUpdateByIdBodySchema;

export const customerStatusesWriteOperationIds = Object.freeze({
  CustomerStatuses_create: canonicalOperationId({
    product: 'amocrm',
    service: 'crm',
    method: 'POST',
    path: CUSTOMER_STATUSES_CREATE_PATH,
  }),
  CustomerStatuses_updateById: canonicalOperationId({
    product: 'amocrm',
    service: 'crm',
    method: 'PATCH',
    path: CUSTOMER_STATUSES_UPDATE_BY_ID_PATH,
  }),
  CustomerStatuses_deleteById: canonicalOperationId({
    product: 'amocrm',
    service: 'crm',
    method: 'DELETE',
    path: CUSTOMER_STATUSES_DELETE_BY_ID_PATH,
  }),
});

export const customerStatusesMutationOperationIds = customerStatusesWriteOperationIds;
export const customerStatusesOperationIds = customerStatusesWriteOperationIds;
export const customerStatusOperationIds = customerStatusesWriteOperationIds;
export const customerStatusMutationOperationIds = customerStatusesWriteOperationIds;
export const customerConfigOperationIds = customerStatusesWriteOperationIds;
export const customerConfigStatusesWriteOperationIds = customerStatusesWriteOperationIds;
export const customerConfigStatusesOperationIds = customerStatusesWriteOperationIds;

export const customerStatusesCreateId = customerStatusesWriteOperationIds.CustomerStatuses_create;
export const customerStatusesUpdateByIdId =
  customerStatusesWriteOperationIds.CustomerStatuses_updateById;
export const customerStatusesDeleteByIdId =
  customerStatusesWriteOperationIds.CustomerStatuses_deleteById;
export const customerStatusCreateId = customerStatusesCreateId;
export const customerStatusUpdateByIdId = customerStatusesUpdateByIdId;
export const customerStatusDeleteByIdId = customerStatusesDeleteByIdId;
export const customerStatusesCreateOperationId = customerStatusesCreateId;
export const customerStatusesUpdateByIdOperationId = customerStatusesUpdateByIdId;
export const customerStatusesDeleteByIdOperationId = customerStatusesDeleteByIdId;
export const customerStatusCreateOperationId = customerStatusesCreateId;
export const customerStatusUpdateByIdOperationId = customerStatusesUpdateByIdId;
export const customerStatusDeleteByIdOperationId = customerStatusesDeleteByIdId;
export const customerStatusesCreate = customerStatusesCreateId;
export const customerStatusesUpdateById = customerStatusesUpdateByIdId;
export const customerStatusesDeleteById = customerStatusesDeleteByIdId;
export const customerStatusCreate = customerStatusesCreateId;
export const customerStatusUpdateById = customerStatusesUpdateByIdId;
export const customerStatusDeleteById = customerStatusesDeleteByIdId;
export const CustomerStatuses_create = customerStatusesCreateId;
export const CustomerStatuses_updateById = customerStatusesUpdateByIdId;
export const CustomerStatuses_deleteById = customerStatusesDeleteByIdId;

export type CustomerStatusesWriteOverlayOperation = {
  readonly id: OperationId;
  readonly rawBody: false;
  readonly requestBodySchema?: JsonSchema;
};
export type CustomerStatusWriteOverlayOperation = CustomerStatusesWriteOverlayOperation;

export const customerStatusesWriteOverlayOperations: Readonly<
  Record<string, CustomerStatusesWriteOverlayOperation>
> = Object.freeze({
  [customerStatusesCreateId]: {
    id: customerStatusesCreateId,
    rawBody: false,
    requestBodySchema: customerStatusesCreateBodySchema,
  },
  [customerStatusesUpdateByIdId]: {
    id: customerStatusesUpdateByIdId,
    rawBody: false,
    requestBodySchema: customerStatusesUpdateByIdBodySchema,
  },
  [customerStatusesDeleteByIdId]: {
    id: customerStatusesDeleteByIdId,
    rawBody: false,
  },
});

export const customerStatusWriteOverlayOperations = customerStatusesWriteOverlayOperations;
export const customerStatusesMutationOverlayOperations = customerStatusesWriteOverlayOperations;
export const customerStatusesOverlayOperations = customerStatusesWriteOverlayOperations;
export const customerConfigStatusesOverlayOperations = customerStatusesWriteOverlayOperations;

export const customerStatusesWriteOverlayProjection = {
  schema_version: 1,
  source_metadata: {
    route_schema: {
      path: 'https://github.com/Hexlet/amocrm-api/blob/5a24b11242c66c5b64e4a0d1c107a45ee9dfbab3/tsp-output/schema/openapi.yaml',
      revision: '5a24b11242c66c5b64e4a0d1c107a45ee9dfbab3',
      role: 'exact customer status mutation routes, methods, operation IDs and response extracts',
    },
    official_documentation: {
      path: 'https://www.amocrm.ru/developers/content/crm_platform/customers-statuses-api',
      role: 'official customer status mutation fields, HAL media types and HTTP codes',
    },
    official_models: {
      path: 'https://www.amocrm.ru/developers/content/crm_platform/customers-statuses-api',
      role: 'official customer status create/update fields, root-array create and response models',
    },
    request_behavior: {
      create_route: CUSTOMER_STATUSES_CREATE_PATH,
      create_method: 'POST',
      create_root: 'array',
      create_required_item_fields: ['name', 'sort'],

      create_optional_item_fields: ['color', 'request_id'],

      update_by_id_route: CUSTOMER_STATUSES_UPDATE_BY_ID_PATH,
      update_by_id_method: 'PATCH',
      update_by_id_body: 'object',
      update_by_id_body_excludes_id: true,
      update_by_id_optional_fields: ['name', 'sort', 'color', 'request_id'],
      update_by_id_minimum_fields: 1,

      delete_by_id_route: CUSTOMER_STATUSES_DELETE_BY_ID_PATH,
      delete_by_id_method: 'DELETE',
      delete_by_id_body: 'none',
      security_bounds: {
        create_batch_items_max: CUSTOMER_STATUSES_WRITE_BATCH_MAX,
        text_max_length: CUSTOMER_STATUSES_MAX_TEXT_LENGTH,
        request_id_max_length: CUSTOMER_STATUSES_MAX_REQUEST_ID_LENGTH,
        sort_min: -Number.MAX_SAFE_INTEGER,
        sort_max: Number.MAX_SAFE_INTEGER,
        authority: 'local safety bounds; not official API limits',
      },
    },
    response_behavior: {
      documented_success_status: 200,
      documented_media_type: 'application/hal+json',
      error_media_type: 'application/problem+json',

      create_response_shape: 'collection',
      update_by_id_response_shape: 'bare-status-object',
      delete_by_id_response_shape: 'empty-204',
      create_readback_fields: ['id', 'request_id'],
      update_by_id_readback: 'bare-status-object; response identity is correlated',
      delete_by_id_readback: 'empty-204',
    },
    correlation: {
      create_request_id: 'optional-and-generated-when-absent',
      create_response: 'request-id-set; response order independent',
      update_by_id_target: 'path-id; response id and optional request_id are correlated',
      delete_by_id_target: 'path-id',
    },
    feature_gate: {
      availability: 'feature-gated',
      unavailable_statuses: [402],
      permission_statuses: [403],
      mapping: '402=FEATURE_UNAVAILABLE;403=AUTHENTICATION_ERROR;422=VALIDATION_ERROR',
    },
    risk: {
      create: {
        effect: 'create-or-action',
        level: 'medium',
        reversible: true,
        blast_radius: 'batch-or-account',
        external_effect: 'internal-crm-change',
        confirmation: 'conditional',
      },
      update_by_id: {
        effect: 'update',
        level: 'medium',
        reversible: true,
        blast_radius: 'single',
        external_effect: 'internal-crm-change',
        confirmation: 'conditional',
      },
      delete_by_id: {
        effect: 'delete-or-unlink',
        level: 'high',
        reversible: false,
        blast_radius: 'single',
        external_effect: 'internal-crm-change',
        confirmation: 'required',
      },
    },
    deletion_policy: {
      target: 'explicit-positive-status-id-only',
      confirmation: 'required',
      cleanup: 'no-implicit-cascade-or-transition-editing',
    },
    mutation_safety: {
      retry: 'never',
      dispatch_failure: 'unknown-outcome',
      ambiguous_statuses: [408, '5xx'],
      invalid_response: 'unknown-outcome',
      reconciliation: 'required-before-retry-or-cleanup',
    },
    composition: {
      consumer: 'operation registry',
      registry: 'composeCustomerStatusesWriteRegistry',
      handlers: 'createCustomerStatusesWriteWorkflowHandlers',
      extractor: 'customerStatusesWriteMutationFieldExtractors',
      runtime: 'runtime-composition',
    },
  },
  operations: {
    [customerStatusesCreateId]: {
      rawBody: false,
      requestBodySchema: customerStatusesCreateBodySchema,
    },
    [customerStatusesUpdateByIdId]: {
      rawBody: false,
      requestBodySchema: customerStatusesUpdateByIdBodySchema,
    },
    [customerStatusesDeleteByIdId]: {
      rawBody: false,
    },
  },
} as const;

export const customerStatusWriteOverlayProjection = customerStatusesWriteOverlayProjection;
export const customerStatusesMutationOverlayProjection = customerStatusesWriteOverlayProjection;
export const customerStatusesOverlayProjection = customerStatusesWriteOverlayProjection;
export const customerConfigStatusesOverlayProjection = customerStatusesWriteOverlayProjection;

export const customerStatusesWriteOverlay = Object.freeze({
  schemaVersion: 1 as const,
  source: 'specs/overlays/customer-config/statuses-write/operations.json',
  operations: customerStatusesWriteOverlayOperations,
});
export const customerStatusWriteOverlay = customerStatusesWriteOverlay;
export const customerStatusesMutationOverlay = customerStatusesWriteOverlay;
export const customerStatusesOverlay = customerStatusesWriteOverlay;
export const customerConfigStatusesOverlay = customerStatusesWriteOverlay;

export { positiveId, requestId, sort, text, customerStatusCreateItemSchemaInternal };
