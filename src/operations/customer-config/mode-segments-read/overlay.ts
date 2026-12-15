import { canonicalOperationId, type OperationId } from '../../../contracts/operation.js';
import type { JsonSchema } from '../../../registry/types.js';

export const CUSTOMER_MODE_PATH = '/api/v4/customers/mode' as const;
export const CUSTOMER_SEGMENTS_LIST_PATH = '/api/v4/customers/segments' as const;
export const CUSTOMER_SEGMENT_BY_ID_PATH = '/api/v4/customers/segments/{id}' as const;

export const CUSTOMER_MODE_VALUES = Object.freeze(['segments', 'periodicity'] as const);
export type CustomerMode = (typeof CUSTOMER_MODE_VALUES)[number];
export const customerModeValues = CUSTOMER_MODE_VALUES;
export const customerModes = CUSTOMER_MODE_VALUES;

const modeBodySchema: JsonSchema = {
  type: 'object',
  properties: {
    is_enabled: { type: 'boolean' },
    mode: { type: 'string', enum: [...CUSTOMER_MODE_VALUES] },
  },
  required: ['is_enabled', 'mode'],
  additionalProperties: false,
  maxProperties: 2,
};

export const customersModeSetModeBodySchema = modeBodySchema;
export const customerModeBodySchema = customersModeSetModeBodySchema;
export const customerConfigModeBodySchema = customerModeBodySchema;

export const customerConfigModeSegmentsOperationIds = Object.freeze({
  CustomersMode_setMode: canonicalOperationId({
    product: 'amocrm',
    service: 'crm',
    method: 'PATCH',
    path: CUSTOMER_MODE_PATH,
  }),
  CustomerSegments_list: canonicalOperationId({
    product: 'amocrm',
    service: 'crm',
    method: 'GET',
    path: CUSTOMER_SEGMENTS_LIST_PATH,
  }),
  CustomerSegments_getById: canonicalOperationId({
    product: 'amocrm',
    service: 'crm',
    method: 'GET',
    path: CUSTOMER_SEGMENT_BY_ID_PATH,
  }),
});

export const customerModeSegmentsOperationIds = customerConfigModeSegmentsOperationIds;
export const customerConfigOperationIds = customerConfigModeSegmentsOperationIds;
export const customerModeOperationIds = customerConfigModeSegmentsOperationIds;
export const customerSegmentsOperationIds = customerConfigModeSegmentsOperationIds;

export const customersModeSetModeId = customerConfigModeSegmentsOperationIds.CustomersMode_setMode;
export const customerSegmentsListId = customerConfigModeSegmentsOperationIds.CustomerSegments_list;
export const customerSegmentsGetByIdId =
  customerConfigModeSegmentsOperationIds.CustomerSegments_getById;
export const customerModeSetModeId = customersModeSetModeId;
export const customerModeId = customersModeSetModeId;
export const customerSegmentListId = customerSegmentsListId;
export const customerSegmentGetByIdId = customerSegmentsGetByIdId;
export const CustomersMode_setMode = customersModeSetModeId;
export const CustomerSegments_list = customerSegmentsListId;
export const CustomerSegments_getById = customerSegmentsGetByIdId;

export type CustomerConfigModeSegmentsOverlayOperation = {
  readonly id: OperationId;
  readonly rawBody: false;
  readonly requestBodySchema?: JsonSchema;
};

export const customerConfigModeSegmentsOverlayOperations: Readonly<
  Record<string, CustomerConfigModeSegmentsOverlayOperation>
> = Object.freeze({
  [customersModeSetModeId]: {
    id: customersModeSetModeId,
    rawBody: false,
    requestBodySchema: customersModeSetModeBodySchema,
  },
  [customerSegmentsListId]: { id: customerSegmentsListId, rawBody: false },
  [customerSegmentsGetByIdId]: { id: customerSegmentsGetByIdId, rawBody: false },
});

export const customerModeSegmentsOverlayOperations = customerConfigModeSegmentsOverlayOperations;
export const customerConfigOverlayOperations = customerConfigModeSegmentsOverlayOperations;
export const customerModeOverlayOperations = customerConfigModeSegmentsOverlayOperations;
export const customerSegmentsOverlayOperations = customerConfigModeSegmentsOverlayOperations;

export const customerConfigModeSegmentsOverlayProjection = {
  schema_version: 1,
  source_metadata: {
    route_schema: {
      path: 'https://github.com/Hexlet/amocrm-api/blob/5a24b11242c66c5b64e4a0d1c107a45ee9dfbab3/tsp-output/schema/openapi.yaml',
      revision: '5a24b11242c66c5b64e4a0d1c107a45ee9dfbab3',
      role: 'exact customer mode and segment routes, methods, operation IDs and response extracts',
    },
    official_models: {
      path: 'https://www.amocrm.ru/developers/content/crm_platform/customers-statuses-api',
      role: 'official customer mode and segment request and response model shapes',
    },
    official_account_info: {
      path: 'https://www.amocrm.ru/developers/content/crm_platform/account-info',
      role: 'official customers_mode values and unavailable/disabled feature semantics',
    },
    official_documentation: {
      path: 'https://www.amocrm.ru/developers/content/crm_platform/customers-statuses-api',
      role: 'official customer segment methods, limits, fields, media types and HTTP codes',
    },
    behavior: {
      mode: 'account-and-customer configuration write',
      modes: [...CUSTOMER_MODE_VALUES],
      mode_fields: ['is_enabled', 'mode'],
      segments: 'identifier-preserving discovery reads',
      mode_documented_media_type: 'application/hal+json',
      segments_documented_media_type: 'application/hal+json',
      hal_compatible: true,
      limits: {
        segment_custom_fields_max: 30,
        source: 'official documentation',
      },
      security_bounds: {
        custom_field_values_max: 100,
        available_products_price_types_max: 100,
        custom_field_scalar_int_min: -2147483648,
        custom_field_scalar_int_max: 2147483647,
        response_items_max: 250,
        response_properties_max: 64,
        text_max_length: 4096,
        authority: 'local safety bounds; not official API limits',
      },
    },
    feature_gate: {
      availability: 'feature-gated',
      unavailable_statuses: [402],
      segment_read_feature_disabled_statuses: [422],
      permission_statuses: [403],
      mapping:
        '402=FEATURE_UNAVAILABLE; segment-read 422=FEATURE_UNAVAILABLE; mode 422=UPSTREAM_FAILURE;403=AUTHENTICATION_ERROR',
    },
    risk: {
      mode_effect: 'update',
      mode_level: 'medium',
      mode_blast_radius: 'batch-or-account',
      mode_external_effect: 'internal-crm-change',
      mode_confirmation: 'conditional',
      mode_retry: 'none',
      mode_unknown_outcome: 'after-dispatch-reconciliation-required',
    },
    composition: {
      consumer: 'operation registry',
      registry: 'composeCustomerConfigModeSegmentsRegistry',
      handlers: 'createCustomerConfigModeSegmentsWorkflowHandlers',
      extractor: 'customerConfigModeSegmentsMutationFieldExtractors',
    },
  },
  operations: {
    [customersModeSetModeId]: {
      rawBody: false,
      requestBodySchema: customersModeSetModeBodySchema,
    },
    [customerSegmentsListId]: { rawBody: false },
    [customerSegmentsGetByIdId]: { rawBody: false },
  },
} as const;

export const customerModeSegmentsOverlayProjection = customerConfigModeSegmentsOverlayProjection;
export const customerConfigOverlayProjection = customerConfigModeSegmentsOverlayProjection;
export const customerModeOverlayProjection = customerConfigModeSegmentsOverlayProjection;
export const customerSegmentsOverlayProjection = customerConfigModeSegmentsOverlayProjection;

export const customerConfigModeSegmentsOverlay = Object.freeze({
  schemaVersion: 1 as const,
  source: 'specs/overlays/customer-config/mode-segments-read/operations.json',
  operations: customerConfigModeSegmentsOverlayOperations,
});
export const customerModeSegmentsOverlay = customerConfigModeSegmentsOverlay;
export const customerConfigOverlay = customerConfigModeSegmentsOverlay;
export const customerModeOverlay = customerConfigModeSegmentsOverlay;
export const customerSegmentsOverlay = customerConfigModeSegmentsOverlay;
