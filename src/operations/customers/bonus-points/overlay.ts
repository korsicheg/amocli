import { canonicalOperationId, type OperationId } from '../../../contracts/operation.js';
import type { JsonSchema } from '../../../registry/types.js';

export const CUSTOMER_BONUS_POINTS_PATH = '/api/v4/customers/{customer_id}/bonus_points' as const;
export const CUSTOMER_BONUS_POINTS_CHANGE_PATH = CUSTOMER_BONUS_POINTS_PATH;

const MAX_SAFE_ID = Number.MAX_SAFE_INTEGER;

const bonusPointsAmountSchemaDefinition: JsonSchema = {
  type: 'integer',
  format: 'int64',
  minimum: 0,
  maximum: MAX_SAFE_ID,
};

const earnSchema: JsonSchema = {
  type: 'object',
  properties: { earn: bonusPointsAmountSchemaDefinition },
  required: ['earn'],
  additionalProperties: false,
};

const redeemSchema: JsonSchema = {
  type: 'object',
  properties: { redeem: bonusPointsAmountSchemaDefinition },
  required: ['redeem'],
  additionalProperties: false,
};

export const customerBonusPointsAmountSchema = bonusPointsAmountSchemaDefinition;
export const customerBonusPointsEarnSchema = earnSchema;
export const customerBonusPointsRedeemSchema = redeemSchema;
export const customerBonusPointsBodySchema: JsonSchema = {
  oneOf: [earnSchema, redeemSchema],
};
export const customerBonusPointsRequestBodySchema = customerBonusPointsBodySchema;
export const customerBonusPointsChangeAmountSchema = customerBonusPointsAmountSchema;
export const customerBonusPointsChangeBodySchema = customerBonusPointsBodySchema;
export const customerBonusPointsChangeRequestBodySchema = customerBonusPointsBodySchema;
export const bonusPointsAmountSchema = customerBonusPointsAmountSchema;
export const bonusPointsBodySchema = customerBonusPointsBodySchema;
export const bonusPointsRequestBodySchema = customerBonusPointsBodySchema;

export const customerBonusPointsChangeId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'POST',
  path: CUSTOMER_BONUS_POINTS_PATH,
});
export const customerBonusPointsChangeOperationId = customerBonusPointsChangeId;
export const customerBonusPointsOperationId = customerBonusPointsChangeId;
export const customerBonusPointsId = customerBonusPointsChangeId;
export const customerBonusPointsChange = customerBonusPointsChangeId;
export const bonusPointsChangeId = customerBonusPointsChangeId;
export const bonusPointsChangeOperationId = customerBonusPointsChangeId;
export const CustomerBonusPoints_change = customerBonusPointsChangeId;

export const customerBonusPointsOperationIds = Object.freeze({
  CustomerBonusPoints_change: customerBonusPointsChangeId,
});
export const customerBonusPointsChangeOperationIds = customerBonusPointsOperationIds;
export const bonusPointsOperationIds = customerBonusPointsOperationIds;

export type CustomerBonusPointsOverlayOperation = {
  readonly id: OperationId;
  readonly rawBody: false;
  readonly requestBodySchema: JsonSchema;
};

export const customerBonusPointsOverlayOperations: Readonly<
  Record<string, CustomerBonusPointsOverlayOperation>
> = Object.freeze({
  [customerBonusPointsChangeId]: {
    id: customerBonusPointsChangeId,
    rawBody: false,
    requestBodySchema: customerBonusPointsBodySchema,
  },
});
export const customerBonusPointsChangeOverlayOperations = customerBonusPointsOverlayOperations;
export const bonusPointsOverlayOperations = customerBonusPointsOverlayOperations;

export const customerBonusPointsOverlayProjection = {
  schema_version: 1,
  source_metadata: {
    route_schema: {
      path: 'https://github.com/Hexlet/amocrm-api/blob/5a24b11242c66c5b64e4a0d1c107a45ee9dfbab3/tsp-output/schema/openapi.yaml',
      revision: '5a24b11242c66c5b64e4a0d1c107a45ee9dfbab3',
      role: 'exact CustomerBonusPoints_change route, method, operation ID and response extract',
    },
    official_models: {
      path: 'https://www.amocrm.ru/developers/content/crm_platform/customers-api',
      role: 'official bonus-point request constraints, response field and media types',
    },
    official_documentation: {
      path: 'https://www.amocrm.ru/developers/content/crm_platform/customers-api',
      role: 'official bonus-point request constraints, response field and media types',
    },
    request_behavior: {
      customer_id: 'positive safe integer path identifier',
      operation: 'earn-or-redeem',
      mutually_exclusive_amount_fields: ['earn', 'redeem'],
      both_amount_fields_forbidden: true,
      operation_type_and_reason_fields: 'not evidenced and rejected',
    },
    response_behavior: {
      documented_media_type: 'application/hal+json',
      required_field: 'bonus_points',
      integer_fields: ['bonus_points'],
      amount_semantics: 'non-negative int64 bonus-point balance',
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
      registry: 'composeCustomerBonusPointsRegistry',
      handlers: 'createCustomerBonusPointsWorkflowHandlers',
      extractor: 'customerBonusPointsMutationFieldExtractors',
      runtime: 'runtime-composition',
    },
  },
  operations: {
    [customerBonusPointsChangeId]: {
      rawBody: false,
      requestBodySchema: customerBonusPointsBodySchema,
    },
  },
} as const;

export const customerBonusPointsChangeOverlayProjection = customerBonusPointsOverlayProjection;
export const bonusPointsOverlayProjection = customerBonusPointsOverlayProjection;
export const customerBonusPointsOverlay = Object.freeze({
  schemaVersion: 1 as const,
  source: 'specs/overlays/customers/bonus-points/operations.json',
  operations: customerBonusPointsOverlayOperations,
});
export const customerBonusPointsChangeOverlay = customerBonusPointsOverlay;
export const bonusPointsOverlay = customerBonusPointsOverlay;
