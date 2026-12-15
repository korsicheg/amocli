import { canonicalOperationId, type OperationId } from '../../../contracts/operation.js';
import type { JsonSchema } from '../../../registry/types.js';

export const CURRENCIES_COLLECTION_MAX = 250;
export const CURRENCIES_MAX_PAGE = 2_147_483_647;

export const currenciesPageSchema: JsonSchema = {
  type: 'integer',
  format: 'int32',
  minimum: 1,
  maximum: CURRENCIES_MAX_PAGE,
};

export const currenciesLimitSchema: JsonSchema = {
  type: 'integer',
  format: 'int32',
  minimum: 1,
  maximum: CURRENCIES_COLLECTION_MAX,
};

export const currenciesGetId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'GET',
  path: '/api/v4/currencies',
});

export const Currencies_get = currenciesGetId;
export const currencyGetId = currenciesGetId;
export const currencyOperationIds = Object.freeze({ Currencies_get: currenciesGetId });
export const currenciesOperationIds = currencyOperationIds;

export type CurrenciesOverlayOperation = {
  readonly id: OperationId;
  readonly rawBody: false;
};

export const currenciesOverlayOperations: Readonly<Record<string, CurrenciesOverlayOperation>> =
  Object.freeze({
    [currenciesGetId]: { id: currenciesGetId, rawBody: false },
  });

export const currenciesOverlayProjection = Object.freeze({
  schema_version: 1 as const,
  source_metadata: {
    sdk_behavior: {
      path: 'https://github.com/amocrm/amocrm-api-php/blob/a0072fec651b84500c6767f98bbab6d1c8df9ce4/src/AmoCRM/EntitiesServices/Currencies.php',
      revision: 'a0072fec651b84500c6767f98bbab6d1c8df9ce4',
      role: 'official SDK read-only currency collection behavior',
    },
    composition: {
      consumer: 'operation registry',
      registry: 'composeCurrenciesRegistry',
      handlers: 'createCurrenciesWorkflowHandlers',
    },
  },
  operations: {
    [currenciesGetId]: { rawBody: false },
  },
});

export const currencyOverlayProjection = currenciesOverlayProjection;
export const currenciesOverlay = currenciesOverlayProjection;
export const currencyOverlay = currenciesOverlayProjection;
