import { canonicalOperationId, type OperationId } from '../../../contracts/operation.js';
import type { JsonSchema } from '../../../registry/types.js';

export const CUSTOMER_TRANSACTIONS_BATCH_MAX = 50;
export const CUSTOMER_TRANSACTIONS_MAX_TEXT_LENGTH = 4096;
export const CUSTOMER_TRANSACTIONS_MAX_REQUEST_ID_LENGTH = 128;

const MAX_SAFE_ID = Number.MAX_SAFE_INTEGER;

const nonNegativeId: JsonSchema = {
  type: 'integer',
  format: 'int64',
  minimum: 0,
  maximum: MAX_SAFE_ID,
};

const money: JsonSchema = {
  type: 'integer',
  format: 'int64',
  minimum: -MAX_SAFE_ID,
  maximum: MAX_SAFE_ID,
};

const text: JsonSchema = {
  type: 'string',
  maxLength: CUSTOMER_TRANSACTIONS_MAX_TEXT_LENGTH,
};

const requestId: JsonSchema = {
  type: 'string',
  minLength: 1,
  maxLength: CUSTOMER_TRANSACTIONS_MAX_REQUEST_ID_LENGTH,
};

function objectSchema(
  properties: Readonly<Record<string, JsonSchema>>,
  required: readonly string[] = [],
  additionalProperties = false,
): JsonSchema {
  return { type: 'object', properties, required, additionalProperties };
}

const transactionCreateItemSchemaDefinition = objectSchema(
  {
    price: money,
    created_at: nonNegativeId,
    created_by: nonNegativeId,
    comment: text,
    request_id: requestId,
  },
  ['price'],
);

export const customerTransactionsCreateBodySchema: JsonSchema = {
  type: 'array',
  minItems: 1,
  maxItems: CUSTOMER_TRANSACTIONS_BATCH_MAX,
  items: transactionCreateItemSchemaDefinition,
};

export const CUSTOMER_TRANSACTIONS_CREATE_PATH =
  '/api/v4/customers/{customer_id}/transactions' as const;
export const CUSTOMER_TRANSACTIONS_DELETE_PATH =
  '/api/v4/customers/{customer_id}/transactions/{transaction_id}' as const;
export const CUSTOMER_TRANSACTION_CREATE_PATH = CUSTOMER_TRANSACTIONS_CREATE_PATH;
export const CUSTOMER_TRANSACTION_DELETE_PATH = CUSTOMER_TRANSACTIONS_DELETE_PATH;
export const CUSTOMER_TRANSACTIONS_DELETE_BY_ID_PATH = CUSTOMER_TRANSACTIONS_DELETE_PATH;

export const customerTransactionsCreateId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'POST',
  path: CUSTOMER_TRANSACTIONS_CREATE_PATH,
});

export const customerTransactionsDeleteByIdId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'DELETE',
  path: CUSTOMER_TRANSACTIONS_DELETE_PATH,
});

export const customerTransactionCreateId = customerTransactionsCreateId;
export const customerTransactionDeleteByIdId = customerTransactionsDeleteByIdId;
export const customerTransactionsCreateOperationId = customerTransactionsCreateId;
export const customerTransactionsDeleteByIdOperationId = customerTransactionsDeleteByIdId;
export const customerTransactionCreateOperationId = customerTransactionsCreateId;
export const customerTransactionDeleteByIdOperationId = customerTransactionsDeleteByIdId;
export const transactionCreateOperationId = customerTransactionsCreateId;
export const transactionDeleteByIdOperationId = customerTransactionsDeleteByIdId;
export const transactionsCreateOperationId = customerTransactionsCreateId;
export const transactionsDeleteByIdOperationId = customerTransactionsDeleteByIdId;
export const customerTransactionsCreate = customerTransactionsCreateId;
export const customerTransactionsDeleteById = customerTransactionsDeleteByIdId;
export const customerTransactionCreate = customerTransactionsCreateId;
export const customerTransactionDeleteById = customerTransactionsDeleteByIdId;
export const transactionCreate = customerTransactionsCreateId;
export const transactionDeleteById = customerTransactionsDeleteByIdId;
export const CustomerTransactions_create = customerTransactionsCreateId;
export const CustomerTransactions_deleteById = customerTransactionsDeleteByIdId;

export const customerTransactionsWriteOperationIds = Object.freeze({
  CustomerTransactions_create: customerTransactionsCreateId,
  CustomerTransactions_deleteById: customerTransactionsDeleteByIdId,
});
export const customerTransactionsOperationIds = customerTransactionsWriteOperationIds;
export const customerTransactionOperationIds = customerTransactionsWriteOperationIds;
export const customerTransactionsMutationOperationIds = customerTransactionsWriteOperationIds;
export const transactionWriteOperationIds = customerTransactionsWriteOperationIds;
export const transactionOperationIds = customerTransactionsWriteOperationIds;
export const transactionsWriteOperationIds = customerTransactionsWriteOperationIds;
export const transactionsOperationIds = customerTransactionsWriteOperationIds;

export type CustomerTransactionsWriteOverlayOperation = {
  readonly id: OperationId;
  readonly rawBody: false;
  readonly requestBodySchema?: JsonSchema;
};

export const customerTransactionsWriteOverlayOperations: Readonly<
  Record<string, CustomerTransactionsWriteOverlayOperation>
> = Object.freeze({
  [customerTransactionsCreateId]: {
    id: customerTransactionsCreateId,
    rawBody: false,
    requestBodySchema: customerTransactionsCreateBodySchema,
  },
  [customerTransactionsDeleteByIdId]: {
    id: customerTransactionsDeleteByIdId,
    rawBody: false,
  },
});

export const customerTransactionOverlayOperations = customerTransactionsWriteOverlayOperations;
export const transactionsWriteOverlayOperations = customerTransactionsWriteOverlayOperations;
export const transactionWriteOverlayOperations = customerTransactionsWriteOverlayOperations;

export const customerTransactionsWriteOverlayProjection = {
  schema_version: 1,
  source_metadata: {
    route_schema: {
      path: 'https://github.com/Hexlet/amocrm-api/blob/5a24b11242c66c5b64e4a0d1c107a45ee9dfbab3/tsp-output/schema/openapi.yaml',
      revision: '5a24b11242c66c5b64e4a0d1c107a45ee9dfbab3',
      role: 'exact customer transaction create and delete routes, methods, operation IDs and response extracts',
    },
    official_models: {
      path: 'https://github.com/Hexlet/amocrm-api/blob/5a24b11242c66c5b64e4a0d1c107a45ee9dfbab3/sections/customers.tsp',
      role: 'transaction money, date, comment, request correlation and root-array semantics',
    },
    request_behavior: {
      root_array_mutations: true,
      create_query_parameters: ['accrue_bonus'],
      delete_response_status: 204,
    },
    response_behavior: {
      create_response_shape: 'collection',
      delete_response_shape: 'empty',
      integer_money_fields: ['price'],
      integer_date_fields: ['created_at'],
      comment_field: 'comment',
    },
    correlation: {
      create_request_id: 'optional-and-generated-when-absent',
      create_response: 'request-id-order',
      delete_target: 'customer-id-and-transaction-id',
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
    mutation_safety: {
      retry: 'never',
      dispatch_failure: 'unknown-outcome',
      reconciliation: 'required-before-retry-or-cleanup',
    },
    composition: {
      consumer: 'operation registry',
      registry: 'composeCustomerTransactionsWriteRegistry',
      handlers: 'createCustomerTransactionsWriteWorkflowHandlers',
    },
  },
  operations: {
    [customerTransactionsCreateId]: {
      rawBody: false,
      requestBodySchema: customerTransactionsCreateBodySchema,
    },
    [customerTransactionsDeleteByIdId]: { rawBody: false },
  },
} as const;

export const customerTransactionOverlayProjection = customerTransactionsWriteOverlayProjection;
export const transactionsWriteOverlayProjection = customerTransactionsWriteOverlayProjection;
export const transactionWriteOverlayProjection = customerTransactionsWriteOverlayProjection;

export const customerTransactionsWriteOverlay = Object.freeze({
  schemaVersion: 1 as const,
  source: 'specs/overlays/customers/transactions-write/operations.json',
  operations: customerTransactionsWriteOverlayOperations,
});
export const customerTransactionOverlay = customerTransactionsWriteOverlay;
export const transactionsWriteOverlay = customerTransactionsWriteOverlay;
export const transactionWriteOverlay = customerTransactionsWriteOverlay;

export const customerTransactionsCreateItemSchema = transactionCreateItemSchemaDefinition;
export const customerTransactionCreateItemSchema = transactionCreateItemSchemaDefinition;
export const transactionCreateItemSchema = transactionCreateItemSchemaDefinition;
export const customerTransactionCreateBodySchema = customerTransactionsCreateBodySchema;
