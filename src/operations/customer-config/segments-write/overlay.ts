import { canonicalOperationId, type OperationId } from '../../../contracts/operation.js';
import type { JsonSchema } from '../../../registry/types.js';

export const CUSTOMER_SEGMENTS_PATH = '/api/v4/customers/segments' as const;
export const CUSTOMER_SEGMENT_BY_ID_PATH = '/api/v4/customers/segments/{id}' as const;
export const CUSTOMER_SEGMENTS_CREATE_PATH = CUSTOMER_SEGMENTS_PATH;
export const CUSTOMER_SEGMENTS_UPDATE_BY_ID_PATH = CUSTOMER_SEGMENT_BY_ID_PATH;
export const CUSTOMER_SEGMENTS_DELETE_BY_ID_PATH = CUSTOMER_SEGMENT_BY_ID_PATH;
export const CUSTOMER_SEGMENT_CREATE_PATH = CUSTOMER_SEGMENTS_CREATE_PATH;
export const CUSTOMER_SEGMENT_UPDATE_BY_ID_PATH = CUSTOMER_SEGMENTS_UPDATE_BY_ID_PATH;
export const CUSTOMER_SEGMENT_DELETE_BY_ID_PATH = CUSTOMER_SEGMENTS_DELETE_BY_ID_PATH;

export const CUSTOMER_SEGMENTS_MAX_TEXT_LENGTH = 4096;
export const CUSTOMER_SEGMENTS_MAX_REQUEST_ID_LENGTH = 128;
export const CUSTOMER_SEGMENTS_MAX_CUSTOM_FIELDS = 30;
export const CUSTOMER_SEGMENTS_MAX_CUSTOM_FIELD_VALUES = 100;
export const CUSTOMER_SEGMENTS_MAX_AVAILABLE_PRODUCTS_PRICE_TYPES = 100;
export const CUSTOMER_SEGMENTS_MAX_PROPERTIES = 64;

const MAX_SAFE_ID = Number.MAX_SAFE_INTEGER;
const MAX_INT32 = 2_147_483_647;
const MIN_INT32 = -2_147_483_648;

const positiveId: JsonSchema = {
  type: 'integer',
  format: 'int64',
  minimum: 1,
  maximum: MAX_SAFE_ID,
};

const text: JsonSchema = {
  type: 'string',
  minLength: 1,
  maxLength: CUSTOMER_SEGMENTS_MAX_TEXT_LENGTH,
};

const requestId: JsonSchema = {
  type: 'string',
  minLength: 1,
  maxLength: CUSTOMER_SEGMENTS_MAX_REQUEST_ID_LENGTH,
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

function arraySchema(item: JsonSchema, maxItems: number): JsonSchema {
  return { type: 'array', minItems: 0, maxItems, items: item };
}

const customFieldValueItemSchema: JsonSchema = {
  allOf: [
    objectSchema(
      {
        enum_code: text,
        enum_id: positiveId,
        value: {
          anyOf: [
            text,
            {
              type: 'integer',
              format: 'int32',
              minimum: MIN_INT32,
              maximum: MAX_INT32,
            },
            { type: 'boolean' },
          ],
        },
      },
      [],
      3,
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
        field_code: { anyOf: [text, { type: 'null' }] },
        field_id: positiveId,
        field_name: text,
        field_type: text,
        values: arraySchema(customFieldValueItemSchema, CUSTOMER_SEGMENTS_MAX_CUSTOM_FIELD_VALUES),
      },
      ['values'],
      5,
    ),
    {
      anyOf: [
        { required: ['field_id'] },
        { required: ['field_code'], properties: { field_code: text } },
      ],
    },
  ],
};

const customFieldsValuesSchema = arraySchema(
  customFieldSchema,
  CUSTOMER_SEGMENTS_MAX_CUSTOM_FIELDS,
);

const availableProductsPriceTypesSchema = arraySchema(
  positiveId,
  CUSTOMER_SEGMENTS_MAX_AVAILABLE_PRODUCTS_PRICE_TYPES,
);

export const customerSegmentCreateItemSchema: JsonSchema = objectSchema(
  {
    name: text,
    color: text,
    available_products_price_types: availableProductsPriceTypesSchema,
    custom_fields_values: {
      anyOf: [customFieldsValuesSchema, { type: 'null' }],
    },
  },
  ['name'],
  4,
);

export const customerSegmentsCreateBodySchema: JsonSchema = customerSegmentCreateItemSchema;

export const customerSegmentCreateBodySchema = customerSegmentsCreateBodySchema;
export const customerSegmentsCreateRequestBodySchema = customerSegmentsCreateBodySchema;

export const customerSegmentsUpdateByIdBodySchema: JsonSchema = {
  allOf: [
    objectSchema(
      {
        name: text,
        color: text,
        available_products_price_types: availableProductsPriceTypesSchema,
        custom_fields_values: {
          anyOf: [customFieldsValuesSchema, { type: 'null' }],
        },
        request_id: requestId,
      },
      [],
      5,
    ),
    {
      anyOf: [
        { required: ['name'] },
        { required: ['color'] },
        { required: ['available_products_price_types'] },
        { required: ['custom_fields_values'] },
        { required: ['request_id'] },
      ],
    },
  ],
};

export const customerSegmentUpdateByIdBodySchema = customerSegmentsUpdateByIdBodySchema;
export const customerSegmentsUpdateByIdRequestBodySchema = customerSegmentsUpdateByIdBodySchema;

export const customerSegmentsWriteOperationIds = Object.freeze({
  CustomerSegments_create: canonicalOperationId({
    product: 'amocrm',
    service: 'crm',
    method: 'POST',
    path: CUSTOMER_SEGMENTS_CREATE_PATH,
  }),
  CustomerSegments_updateById: canonicalOperationId({
    product: 'amocrm',
    service: 'crm',
    method: 'PATCH',
    path: CUSTOMER_SEGMENTS_UPDATE_BY_ID_PATH,
  }),
  CustomerSegments_deleteById: canonicalOperationId({
    product: 'amocrm',
    service: 'crm',
    method: 'DELETE',
    path: CUSTOMER_SEGMENTS_DELETE_BY_ID_PATH,
  }),
});

export const customerSegmentsMutationOperationIds = customerSegmentsWriteOperationIds;
export const customerSegmentsOperationIds = customerSegmentsWriteOperationIds;
export const customerSegmentOperationIds = customerSegmentsWriteOperationIds;
export const customerSegmentMutationOperationIds = customerSegmentsWriteOperationIds;
export const customerConfigOperationIds = customerSegmentsWriteOperationIds;
export const customerConfigSegmentsWriteOperationIds = customerSegmentsWriteOperationIds;
export const customerConfigSegmentsOperationIds = customerSegmentsWriteOperationIds;

export const customerSegmentsCreateId = customerSegmentsWriteOperationIds.CustomerSegments_create;
export const customerSegmentsUpdateByIdId =
  customerSegmentsWriteOperationIds.CustomerSegments_updateById;
export const customerSegmentsDeleteByIdId =
  customerSegmentsWriteOperationIds.CustomerSegments_deleteById;
export const customerSegmentCreateId = customerSegmentsCreateId;
export const customerSegmentUpdateByIdId = customerSegmentsUpdateByIdId;
export const customerSegmentDeleteByIdId = customerSegmentsDeleteByIdId;
export const customerSegmentsCreateOperationId = customerSegmentsCreateId;
export const customerSegmentsUpdateByIdOperationId = customerSegmentsUpdateByIdId;
export const customerSegmentsDeleteByIdOperationId = customerSegmentsDeleteByIdId;
export const customerSegmentCreateOperationId = customerSegmentsCreateId;
export const customerSegmentUpdateByIdOperationId = customerSegmentsUpdateByIdId;
export const customerSegmentDeleteByIdOperationId = customerSegmentsDeleteByIdId;
export const customerSegmentsCreate = customerSegmentsCreateId;
export const customerSegmentsUpdateById = customerSegmentsUpdateByIdId;
export const customerSegmentsDeleteById = customerSegmentsDeleteByIdId;
export const customerSegmentCreate = customerSegmentsCreateId;
export const customerSegmentUpdateById = customerSegmentsUpdateByIdId;
export const customerSegmentDeleteById = customerSegmentsDeleteByIdId;
export const CustomerSegments_create = customerSegmentsCreateId;
export const CustomerSegments_updateById = customerSegmentsUpdateByIdId;
export const CustomerSegments_deleteById = customerSegmentsDeleteByIdId;

export type CustomerSegmentsWriteOverlayOperation = {
  readonly id: OperationId;
  readonly rawBody: false;
  readonly requestBodySchema?: JsonSchema;
};
export type CustomerSegmentWriteOverlayOperation = CustomerSegmentsWriteOverlayOperation;

export const customerSegmentsWriteOverlayOperations: Readonly<
  Record<string, CustomerSegmentsWriteOverlayOperation>
> = Object.freeze({
  [customerSegmentsCreateId]: {
    id: customerSegmentsCreateId,
    rawBody: false,
    requestBodySchema: customerSegmentsCreateBodySchema,
  },
  [customerSegmentsUpdateByIdId]: {
    id: customerSegmentsUpdateByIdId,
    rawBody: false,
    requestBodySchema: customerSegmentsUpdateByIdBodySchema,
  },
  [customerSegmentsDeleteByIdId]: {
    id: customerSegmentsDeleteByIdId,
    rawBody: false,
  },
});

export const customerSegmentWriteOverlayOperations = customerSegmentsWriteOverlayOperations;
export const customerSegmentsMutationOverlayOperations = customerSegmentsWriteOverlayOperations;
export const customerSegmentsOverlayOperations = customerSegmentsWriteOverlayOperations;
export const customerConfigSegmentsOverlayOperations = customerSegmentsWriteOverlayOperations;

export const customerSegmentsWriteOverlayProjection = {
  schema_version: 1,
  source_metadata: {
    route_schema: {
      path: 'https://github.com/Hexlet/amocrm-api/blob/5a24b11242c66c5b64e4a0d1c107a45ee9dfbab3/tsp-output/schema/openapi.yaml',
      revision: '5a24b11242c66c5b64e4a0d1c107a45ee9dfbab3',
      role: 'exact customer segment mutation routes, methods, operation IDs and response extracts',
    },
    official_documentation: {
      path: 'https://www.amocrm.ru/developers/content/crm_platform/customers-statuses-api',
      role: 'official customer segment mutation fields, HAL media types and HTTP codes',
    },
    official_models: {
      path: 'https://www.amocrm.ru/developers/content/crm_platform/customers-statuses-api',
      role: 'official customer segment create/update fields and bare response models',
    },
    shared_models: {
      path: 'https://www.amocrm.ru/developers/content/crm_platform/custom-fields',
      role: 'official custom field value semantics used by segment payloads',
    },
    request_behavior: {
      create_route: CUSTOMER_SEGMENTS_CREATE_PATH,
      create_method: 'POST',
      create_root: 'object',
      create_required_fields: ['name'],
      create_optional_fields: ['color', 'available_products_price_types', 'custom_fields_values'],
      create_request_id: 'not-supported',
      update_by_id_route: CUSTOMER_SEGMENTS_UPDATE_BY_ID_PATH,
      update_by_id_method: 'PATCH',
      update_by_id_body: 'object',
      update_by_id_body_excludes_id: true,
      update_by_id_optional_fields: [
        'name',
        'color',
        'available_products_price_types',
        'custom_fields_values',
        'request_id',
      ],
      update_by_id_minimum_fields: 1,
      custom_fields_values: 'forwarded-as-provided; no condition editing is exposed',
      delete_by_id_route: CUSTOMER_SEGMENTS_DELETE_BY_ID_PATH,
      delete_by_id_method: 'DELETE',
      delete_by_id_body: 'none',
      limits: {
        custom_fields_max: CUSTOMER_SEGMENTS_MAX_CUSTOM_FIELDS,
        source: 'official documentation',
      },
      security_bounds: {
        available_products_price_types_max: CUSTOMER_SEGMENTS_MAX_AVAILABLE_PRODUCTS_PRICE_TYPES,
        custom_field_values_max: CUSTOMER_SEGMENTS_MAX_CUSTOM_FIELD_VALUES,
        custom_field_scalar_int_min: -2147483648,
        custom_field_scalar_int_max: 2147483647,
        text_max_length: CUSTOMER_SEGMENTS_MAX_TEXT_LENGTH,
        request_id_max_length: CUSTOMER_SEGMENTS_MAX_REQUEST_ID_LENGTH,
        response_properties_max: CUSTOMER_SEGMENTS_MAX_PROPERTIES,
        authority: 'local safety bounds; not official API limits',
      },
    },
    response_behavior: {
      documented_success_status: 200,
      documented_media_type: 'application/hal+json',
      error_media_type: 'application/problem+json',
      hal_compatible: true,
      create_response_shape: 'bare-segment-object',
      update_by_id_response_shape: 'bare-segment-object',
      delete_by_id_response_shape: 'empty-204',
      create_readback_fields: [
        'id',
        'created_at',
        'updated_at',
        'account_id',
        'name',
        'color',
        'available_products_price_types',
        'customers_count',
        'custom_fields_values',
      ],
      update_by_id_readback: 'bare-segment-object; response identity is correlated',
      delete_by_id_readback: 'empty-204',
    },
    correlation: {
      create_request_id: 'not-supported',
      create_response: 'none; bare object',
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
      target: 'explicit-positive-segment-id-only',
      confirmation: 'required',
      cleanup: 'no-implicit-cascade-or-condition-editing',
    },
    mutation_safety: {
      retry: 'never',
      dispatch_failure: 'unknown-outcome',
      ambiguous_statuses: [408, '5xx'],
      reconciliation: 'required-before-retry-or-cleanup',
    },
    composition: {
      consumer: 'operation registry',
      registry: 'composeCustomerSegmentsWriteRegistry',
      handlers: 'createCustomerSegmentsWriteWorkflowHandlers',
      extractor: 'customerSegmentsWriteMutationFieldExtractors',
      runtime: 'runtime-composition',
    },
  },
  operations: {
    [customerSegmentsCreateId]: {
      rawBody: false,
      requestBodySchema: customerSegmentsCreateBodySchema,
    },
    [customerSegmentsUpdateByIdId]: {
      rawBody: false,
      requestBodySchema: customerSegmentsUpdateByIdBodySchema,
    },
    [customerSegmentsDeleteByIdId]: {
      rawBody: false,
    },
  },
} as const;

export const customerSegmentWriteOverlayProjection = customerSegmentsWriteOverlayProjection;
export const customerSegmentsMutationOverlayProjection = customerSegmentsWriteOverlayProjection;
export const customerSegmentsOverlayProjection = customerSegmentsWriteOverlayProjection;
export const customerConfigSegmentsOverlayProjection = customerSegmentsWriteOverlayProjection;

export const customerSegmentsWriteOverlay = Object.freeze({
  schemaVersion: 1 as const,
  source: 'specs/overlays/customer-config/segments-write/operations.json',
  operations: customerSegmentsWriteOverlayOperations,
});
export const customerSegmentWriteOverlay = customerSegmentsWriteOverlay;
export const customerSegmentsMutationOverlay = customerSegmentsWriteOverlay;
export const customerSegmentsOverlay = customerSegmentsWriteOverlay;
export const customerConfigSegmentsOverlay = customerSegmentsWriteOverlay;
