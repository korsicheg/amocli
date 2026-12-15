import { canonicalOperationId, type OperationId } from '../../../contracts/operation.js';
import type { JsonSchema } from '../../../registry/types.js';

export const CUSTOMER_TRANSACTIONS_LIST_PATH = '/api/v4/customers/transactions' as const;
export const CUSTOMER_TRANSACTIONS_BY_CUSTOMER_PATH =
  '/api/v4/customers/{customer_id}/transactions' as const;

export const customerTransactionsReadOperationIds = Object.freeze({
  CustomerTransactions_list: canonicalOperationId({
    product: 'amocrm',
    service: 'crm',
    method: 'GET',
    path: CUSTOMER_TRANSACTIONS_LIST_PATH,
  }),
  CustomerTransactions_listByCustomer: canonicalOperationId({
    product: 'amocrm',
    service: 'crm',
    method: 'GET',
    path: CUSTOMER_TRANSACTIONS_BY_CUSTOMER_PATH,
  }),
});

export const customerTransactionsOperationIds = customerTransactionsReadOperationIds;
export const transactionsReadOperationIds = customerTransactionsReadOperationIds;
export const transactionReadOperationIds = customerTransactionsReadOperationIds;
export const transactionOperationIds = customerTransactionsReadOperationIds;
export const transactionsOperationIds = customerTransactionsReadOperationIds;

export const customerTransactionsListId =
  customerTransactionsReadOperationIds.CustomerTransactions_list;

export const customerTransactionsListByCustomerId =
  customerTransactionsReadOperationIds.CustomerTransactions_listByCustomer;
export const customerTransactionListId = customerTransactionsListId;
export const customerTransactionsList = customerTransactionsListId;
export const customerTransactionListByCustomerId = customerTransactionsListByCustomerId;
export const customerTransactionsListByCustomer = customerTransactionsListByCustomerId;
export const customerTransactionList = customerTransactionsListId;
export const customerTransactionListByCustomer = customerTransactionsListByCustomerId;
export const transactionListId = customerTransactionsListId;
export const transactionListByCustomerId = customerTransactionsListByCustomerId;
export const transactionList = customerTransactionsListId;
export const transactionListByCustomer = customerTransactionsListByCustomerId;
export const CustomerTransactions_list = customerTransactionsListId;
export const CustomerTransactions_listByCustomer = customerTransactionsListByCustomerId;

export type CustomerTransactionsReadOverlayOperation = {
  readonly id: OperationId;
  readonly rawBody: false;
  readonly requestBodySchema?: JsonSchema;
};

export const customerTransactionsReadOverlayOperations: Readonly<
  Record<string, CustomerTransactionsReadOverlayOperation>
> = Object.freeze({
  [customerTransactionsListId]: { id: customerTransactionsListId, rawBody: false },
  [customerTransactionsListByCustomerId]: {
    id: customerTransactionsListByCustomerId,
    rawBody: false,
  },
});

export const customerTransactionsOverlayOperations = customerTransactionsReadOverlayOperations;
export const transactionsReadOverlayOperations = customerTransactionsReadOverlayOperations;
export const transactionReadOverlayOperations = customerTransactionsReadOverlayOperations;
export const transactionOverlayOperations = customerTransactionsReadOverlayOperations;

export const customerTransactionsReadOverlayProjection = {
  schema_version: 1,
  source_metadata: {
    route_schema: {
      path: 'https://github.com/Hexlet/amocrm-api/blob/5a24b11242c66c5b64e4a0d1c107a45ee9dfbab3/tsp-output/schema/openapi.yaml',
      revision: '5a24b11242c66c5b64e4a0d1c107a45ee9dfbab3',
      role: 'exact transaction discovery routes, methods, operation IDs and response extract',
    },
    sdk_behavior: {
      path: 'https://github.com/amocrm/amocrm-api-php/blob/a0072fec651b84500c6767f98bbab6d1c8df9ce4/src/AmoCRM/EntitiesServices/Customers/Transactions.php',
      revision: 'a0072fec651b84500c6767f98bbab6d1c8df9ce4',
      role: 'official SDK transaction targeting and collection behavior',
      filter_behavior: 'opaque-bounded',
      array_query_encoding: 'bracket-suffix',
    },
    response_behavior: {
      documented_media_type: 'application/json',
      hal_compatible: true,
      additive_fields: true,
    },
    feature_gate: {
      availability: 'feature-gated',
      unavailable_statuses: [402, 403],
      mapping: 'FEATURE_UNAVAILABLE',
    },
    sensitivity: {
      level: 'high',
      blast_radius: 'customer',
      external_effect: 'financial-record-change',
      confirmation: 'always',
    },
    composition: {
      consumer: 'operation registry',
      registry: 'composeCustomerTransactionsReadRegistry',
      handlers: 'createCustomerTransactionsReadWorkflowHandlers',
    },
  },
  operations: {
    [customerTransactionsListId]: { rawBody: false },
    [customerTransactionsListByCustomerId]: { rawBody: false },
  },
} as const;

export const customerTransactionsOverlayProjection = customerTransactionsReadOverlayProjection;
export const transactionsReadOverlayProjection = customerTransactionsReadOverlayProjection;
export const transactionReadOverlayProjection = customerTransactionsReadOverlayProjection;
export const transactionOverlayProjection = customerTransactionsReadOverlayProjection;
export const transactionsOverlayProjection = customerTransactionsReadOverlayProjection;

export const customerTransactionsReadOverlay = Object.freeze({
  schemaVersion: 1 as const,
  source: 'specs/overlays/customers/transactions-read/operations.json',
  operations: customerTransactionsReadOverlayOperations,
});
export const customerTransactionsOverlay = customerTransactionsReadOverlay;
export const transactionOverlay = customerTransactionsReadOverlay;
