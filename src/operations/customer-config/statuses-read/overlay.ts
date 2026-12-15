import { canonicalOperationId, type OperationId } from '../../../contracts/operation.js';
import type { JsonSchema } from '../../../registry/types.js';

export const CUSTOMER_STATUSES_PATH = '/api/v4/customers/statuses' as const;
export const CUSTOMER_STATUS_BY_ID_PATH = '/api/v4/customers/statuses/{id}' as const;
export const CUSTOMER_STATUS_PATH = CUSTOMER_STATUSES_PATH;
export const CUSTOMER_STATUSES_LIST_PATH = CUSTOMER_STATUSES_PATH;
export const CUSTOMER_STATUS_GET_BY_ID_PATH = CUSTOMER_STATUS_BY_ID_PATH;
export const CUSTOMER_STATUSES_GET_BY_ID_PATH = CUSTOMER_STATUS_BY_ID_PATH;

export const customerStatusesReadOperationIds = Object.freeze({
  CustomerStatuses_list: canonicalOperationId({
    product: 'amocrm',
    service: 'crm',
    method: 'GET',
    path: CUSTOMER_STATUSES_PATH,
  }),
  CustomerStatuses_getById: canonicalOperationId({
    product: 'amocrm',
    service: 'crm',
    method: 'GET',
    path: CUSTOMER_STATUS_BY_ID_PATH,
  }),
});

export const customerStatusesListId = customerStatusesReadOperationIds.CustomerStatuses_list;
export const customerStatusesGetByIdId = customerStatusesReadOperationIds.CustomerStatuses_getById;
export const customerStatusesListOperationId = customerStatusesListId;
export const customerStatusesGetByIdOperationId = customerStatusesGetByIdId;
export const customerStatusListId = customerStatusesListId;
export const customerStatusGetByIdId = customerStatusesGetByIdId;
export const customerStatusListOperationId = customerStatusesListId;
export const customerStatusGetByIdOperationId = customerStatusesGetByIdId;
export const CustomerStatuses_list = customerStatusesListId;
export const CustomerStatuses_getById = customerStatusesGetByIdId;

export const customerStatusReadOperationIds = customerStatusesReadOperationIds;
export const customerStatusesOperationIds = customerStatusesReadOperationIds;
export const customerStatusOperationIds = customerStatusesReadOperationIds;
export const customerStatusesReadOperationIdsMap = customerStatusesReadOperationIds;
export const customerStatusReadOperationIdsMap = customerStatusesReadOperationIds;
export const statusesReadOperationIds = customerStatusesReadOperationIds;

export type CustomerStatusesReadOverlayOperation = {
  readonly id: OperationId;
  readonly rawBody: false;
  readonly requestBodySchema?: JsonSchema;
};
export type CustomerStatusReadOverlayOperation = CustomerStatusesReadOverlayOperation;

export const customerStatusesReadOverlayOperations: Readonly<
  Record<string, CustomerStatusesReadOverlayOperation>
> = Object.freeze({
  [customerStatusesListId]: { id: customerStatusesListId, rawBody: false },
  [customerStatusesGetByIdId]: { id: customerStatusesGetByIdId, rawBody: false },
});

export const customerStatusReadOverlayOperations = customerStatusesReadOverlayOperations;
export const customerStatusesOverlayOperations = customerStatusesReadOverlayOperations;
export const customerStatusOverlayOperations = customerStatusesReadOverlayOperations;

export const customerStatusesReadOverlayProjection = {
  schema_version: 1,
  source_metadata: {
    route_schema: {
      path: 'https://github.com/Hexlet/amocrm-api/blob/5a24b11242c66c5b64e4a0d1c107a45ee9dfbab3/tsp-output/schema/openapi.yaml',
      revision: '5a24b11242c66c5b64e4a0d1c107a45ee9dfbab3',
      role: 'exact customer status read routes, methods, operation IDs and response extracts',
    },
    official_documentation: {
      path: 'https://www.amocrm.ru/developers/content/crm_platform/customers-statuses-api',
      role: 'official customer status fields, HAL media types and HTTP codes',
    },
    model_schema: {
      path: 'https://www.amocrm.ru/developers/content/crm_platform/customers-statuses-api',
      role: 'official customer status fields and list response model shapes',
    },
    query_behavior: {
      list_query_parameters: [],
      get_query_parameters: [],
      get_path_parameters: ['id'],
      filter: 'not-evidenced',
      pagination: 'not-evidenced',
    },
    request_behavior: {
      list_method: 'GET',
      list_path: CUSTOMER_STATUSES_PATH,
      get_method: 'GET',
      get_path: CUSTOMER_STATUS_BY_ID_PATH,
      body: 'none',
    },
    response_behavior: {
      documented_success_status: 200,
      documented_media_type: 'application/hal+json',
      error_media_type: 'application/problem+json',
      required_identity: 'id',
      status_fields: [
        'id',
        'name',
        'sort',
        'is_default',
        'color',
        'type',
        'conditions',
        'account_id',
      ],
      type_values: [0, 1, 2, 3, 4],
      sort_type: 'json-safe-integer',
      bounded_projection: true,
      additive_fields: 'bounded-json-safe',
      security_bounds: {
        response_items_max: 250,
        response_properties_max: 64,
        sort_min: -9007199254740991,
        sort_max: 9007199254740991,
        text_max_length: 4096,
        authority: 'local safety bounds; not official API limits',
      },
    },
    feature_gate: {
      availability: 'feature-gated',
      unavailable_statuses: [402, 422],
      permission_statuses: [403],
      mapping: '402=FEATURE_UNAVAILABLE;422=FEATURE_UNAVAILABLE;403=AUTHENTICATION_ERROR',
    },
    errors: {
      validation_statuses: [400],
      authentication_statuses: [401],
      permission_statuses: [403],
      feature_disabled_statuses: [422],
      safe_retry_statuses: [408, 429, 500, 502, 503, 504],
      retry: 'safe reads only',
    },
    composition: {
      consumer: 'operation registry',
      registry: 'composeCustomerStatusesReadRegistry',
      handlers: 'createCustomerStatusesReadWorkflowHandlers',
      runtime: 'runtime-composition',
    },
  },
  operations: {
    [customerStatusesListId]: { rawBody: false },
    [customerStatusesGetByIdId]: { rawBody: false },
  },
} as const;

export const customerStatusReadOverlayProjection = customerStatusesReadOverlayProjection;
export const customerStatusesOverlayProjection = customerStatusesReadOverlayProjection;
export const customerStatusOverlayProjection = customerStatusesReadOverlayProjection;
export const customerStatusesReadOverlayOperationIds = customerStatusesReadOperationIds;
export const customerStatusReadOverlayOperationIds = customerStatusesReadOperationIds;

export const customerStatusesReadOverlay = Object.freeze({
  schemaVersion: 1 as const,
  source: 'specs/overlays/customer-config/statuses-read/operations.json',
  operations: customerStatusesReadOverlayOperations,
});
export const customerStatusReadOverlay = customerStatusesReadOverlay;
export const customerStatusesOverlay = customerStatusesReadOverlay;
export const customerStatusOverlay = customerStatusesReadOverlay;
