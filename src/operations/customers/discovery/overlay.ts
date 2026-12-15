import { canonicalOperationId, type OperationId } from '../../../contracts/operation.js';
import type { JsonSchema } from '../../../registry/types.js';

export const customerOverlayOperationIds = Object.freeze({
  Customers_list: canonicalOperationId({
    product: 'amocrm',
    service: 'crm',
    method: 'GET',
    path: '/api/v4/customers',
  }),
  Customers_getById: canonicalOperationId({
    product: 'amocrm',
    service: 'crm',
    method: 'GET',
    path: '/api/v4/customers/{id}',
  }),
});

export const customersListId = customerOverlayOperationIds.Customers_list;
export const customersGetByIdId = customerOverlayOperationIds.Customers_getById;
export const customerListId = customersListId;
export const customerGetByIdId = customersGetByIdId;
export const Customers_list = customersListId;
export const Customers_getById = customersGetByIdId;

export const customerOperationIds = customerOverlayOperationIds;
export const customersOperationIds = customerOperationIds;

export type CustomerOverlayOperation = {
  readonly id: OperationId;
  readonly rawBody: false;
  readonly requestBodySchema?: JsonSchema;
};

export const customerOverlayOperations: Readonly<Record<string, CustomerOverlayOperation>> =
  Object.freeze({
    [customersListId]: { id: customersListId, rawBody: false },
    [customersGetByIdId]: { id: customersGetByIdId, rawBody: false },
  });

export const customerOverlayProjection = {
  schema_version: 1,
  source_metadata: {
    route_schema: {
      path: 'https://github.com/Hexlet/amocrm-api/blob/5a24b11242c66c5b64e4a0d1c107a45ee9dfbab3/tsp-output/schema/openapi.yaml',
      revision: '5a24b11242c66c5b64e4a0d1c107a45ee9dfbab3',
      role: 'exact customer discovery route, method, operation-id, request and response extract',
    },
    sdk_behavior: {
      path: 'https://github.com/amocrm/amocrm-api-php/blob/a0072fec651b84500c6767f98bbab6d1c8df9ce4/src/AmoCRM/Filters/CustomersFilter.php',
      revision: 'a0072fec651b84500c6767f98bbab6d1c8df9ce4',
      role: 'official SDK customer filter, pagination and ordering behavior',
      array_query_encoding: 'bracket-suffix',
    },
    response_behavior: {
      integer_money_fields: ['next_price', 'ltv', 'average_check'],
      minor_unit_money_fields: [
        'next_price_with_minor_units',
        'ltv_with_minor_units',
        'average_check_with_minor_units',
      ],
      integer_money_minimum: 'not-constrained',
    },
    feature_gate: {
      availability: 'feature-gated',
      unavailable_statuses: [402, 403, 404],
      mapping: 'FEATURE_UNAVAILABLE',
    },
    composition: {
      consumer: 'operation registry',
      registry: 'composeCustomerRegistry',
      handlers: 'createCustomerWorkflowHandlers',
    },
  },
  operations: {
    [customersListId]: { rawBody: false },
    [customersGetByIdId]: { rawBody: false },
  },
} as const;

export const customersOverlayProjection = customerOverlayProjection;
export const customersOverlayOperationIds = customerOverlayOperationIds;
export const customersOverlayOperations = customerOverlayOperations;
export const customerOverlay = Object.freeze({
  schemaVersion: 1 as const,
  source: 'specs/overlays/customers/discovery/operations.json',
  operations: customerOverlayOperations,
});
export const customersOverlay = customerOverlay;
