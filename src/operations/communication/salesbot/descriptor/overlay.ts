import { canonicalOperationId, type OperationId } from '../../../../contracts/operation.js';

export const SALESBOT_FAMILY = 'salesbot';
export const SALESBOT_FAMILY_PATH = '@family/salesbot';

export const salesbotFamilyId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'ANY',
  path: SALESBOT_FAMILY_PATH,
});

export const salesbotNonCallableIds = Object.freeze([salesbotFamilyId]);

export const salesbotEvidence = Object.freeze({
  family: SALESBOT_FAMILY,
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
    reconciliation: {
      path: 'https://www.amocrm.ru/developers/content/crm_platform/api-reference',
      revision: '8d30323e6f3ace88e28e5fc06c9526ed1e6f9626',
      role: 'current v4 bot continuation evidence; family summary is non-callable',
    },
    evidence_limit:
      'This family summary does not define a callable request or response schema; v4 bot continuation is implemented separately.',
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

export const salesbotOverlay = Object.freeze({
  schemaVersion: 1 as const,
  source: 'specs/overlays/communication/salesbot/descriptor/operations.json',
  operations: salesbotOverlayOperations,
});
