import { canonicalOperationId, type OperationId } from '../../../../contracts/operation.js';

export const SALESBOT_FAMILY = 'salesbot';
export const SALESBOT_PATH = '/api/v2/salesbot/run';
export const SALESBOT_FAMILY_PATH = '@family/salesbot';

export const salesbotFamilyId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'ANY',
  path: SALESBOT_FAMILY_PATH,
});

export const salesbotRunId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'POST',
  path: SALESBOT_PATH,
});

export const Salesbot_run = salesbotRunId;
export const SalesbotRun = salesbotRunId;

export const salesbotOperationIds = Object.freeze({
  Salesbot_run: salesbotRunId,
});

export const salesbotDeferredOperationIds = Object.freeze([Salesbot_run]);
export const salesbotDeferredIds = salesbotDeferredOperationIds;

export const salesbotNonCallableIds = Object.freeze([salesbotFamilyId]);
export const salesbotDescriptorIds = salesbotNonCallableIds;
export const salesbotNonCallableOperationIds = salesbotNonCallableIds;

export const salesbotEvidence = Object.freeze({
  family: SALESBOT_FAMILY,
  deferredOperations: Object.freeze([
    {
      id: Salesbot_run,
      sourceOperationId: 'Salesbot_run',
      status: 'deferred',
    },
  ] as const),
  nonCallable: Object.freeze([
    {
      id: salesbotFamilyId,
      status: 'descriptor',
      dispatchable: false,
      note: 'Family-summary ANY is coverage metadata, a non-dispatch descriptor, not an HTTP operation.',
    },
  ] as const),
} as const);

export type SalesbotOverlayOperation = {
  readonly id: OperationId;
  readonly rawBody: false;
};

export const salesbotOverlayOperations: Readonly<Record<string, SalesbotOverlayOperation>> =
  Object.freeze({});

export const salesbotOverlayProjection = {
  schema_version: 1,
  source_metadata: {
    route_evidence: {
      path: 'https://github.com/Hexlet/amocrm-api/blob/5a24b11242c66c5b64e4a0d1c107a45ee9dfbab3/tsp-output/schema/openapi.yaml',
      revision: '5a24b11242c66c5b64e4a0d1c107a45ee9dfbab3',
      role: 'exact route, method, operation-id and title evidence for deferred legacy Salesbot operation',
      operation_ids: ['Salesbot_run'],
    },
    reconciliation: {
      path: 'https://www.amocrm.ru/developers/content/crm_platform/api-reference',
      revision: '8d30323e6f3ace88e28e5fc06c9526ed1e6f9626',
      role: 'newer v4 bot continuation evidence conflicts with the legacy v2 route; the legacy operation remains deferred',
    },
    evidence_limit:
      'The legacy /api/v2/salesbot/run route is retained as deferred evidence only; no callable request or response schema and no Salesbot execution are claimed.',
  },
  composition: {
    consumer: 'operation registry',
    registry: 'composeSalesbotRegistry',
    handlers: 'none',
    extractors: 'none',
    status: 'descriptor-only; no callable operations',
  },
  operations: {},
} as const;

export const salesBotOverlayProjection = salesbotOverlayProjection;
export const salesbotOverlay = Object.freeze({
  schemaVersion: 1 as const,
  source: 'specs/overlays/communication/salesbot/descriptor/operations.json',
  operations: salesbotOverlayOperations,
});
