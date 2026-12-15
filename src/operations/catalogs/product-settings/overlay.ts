import { canonicalOperationId, type OperationId } from '../../../contracts/operation.js';

export const PRODUCT_SETTINGS_PATH = '/api/v4/catalogs/products/settings';
export const PRODUCTS_SETTINGS_PATH = PRODUCT_SETTINGS_PATH;

export const productsSettingsId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'GET',
  path: PRODUCT_SETTINGS_PATH,
});

export const productsUpdateSettingsId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'PATCH',
  path: PRODUCT_SETTINGS_PATH,
});

export const Products_settings = productsSettingsId;
export const Products_updateSettings = productsUpdateSettingsId;
export const productSettingsGetId = productsSettingsId;
export const productSettingsUpdateId = productsUpdateSettingsId;

export const productSettingsOperationIds = Object.freeze({
  Products_settings: productsSettingsId,
  Products_updateSettings: productsUpdateSettingsId,
});
export const productsSettingsOperationIds = productSettingsOperationIds;

export type ProductSettingsOverlayOperation = {
  readonly id: OperationId;
  readonly rawBody: false;
};

export const productSettingsOverlayOperations: Readonly<
  Record<string, ProductSettingsOverlayOperation>
> = Object.freeze({
  [productsSettingsId]: { id: productsSettingsId, rawBody: false },
  [productsUpdateSettingsId]: { id: productsUpdateSettingsId, rawBody: false },
});
export const productsSettingsOverlayOperations = productSettingsOverlayOperations;

export const productSettingsEvidence = Object.freeze({
  conflict:
    'The official Kommo OpenAPI snapshot is not materialized locally, so exact product-settings schema reconciliation remains open.',
  reason:
    'The local official SDK corroborates the GET and PATCH route identities, but request and response schemas are unresolved.',
  capability:
    'Route-identity-only descriptor; no payload or response shape is claimed and neither operation is dispatchable.',
});

export const productSettingsOverlayProjection = Object.freeze({
  schema_version: 1 as const,
  source_metadata: {
    sdk_behavior: {
      path: 'https://github.com/amocrm/amocrm-api-php/blob/a0072fec651b84500c6767f98bbab6d1c8df9ce4/src/AmoCRM/EntitiesServices/Products.php',
      revision: 'a0072fec651b84500c6767f98bbab6d1c8df9ce4',
      role: 'official SDK corroboration for the product-settings route identities',
      model_path:
        'https://github.com/amocrm/amocrm-api-php/blob/a0072fec651b84500c6767f98bbab6d1c8df9ce4/src/AmoCRM/Models/ProductsSettingsModel.php',
      limitation:
        'SDK behavior is evidence only; it does not supply a callable payload schema here.',
    },
    evidence: productSettingsEvidence,
  },
  composition: {
    consumer: 'operation registry',
    registry: 'composeProductSettingsRegistry',
    handlers: 'none',
    extractors: 'none',
    status: 'descriptor-only; deferred to ',
  },
  operations: {
    [productsSettingsId]: { rawBody: false },
    [productsUpdateSettingsId]: { rawBody: false },
  },
});

export const productsSettingsOverlayProjection = productSettingsOverlayProjection;
export const productSettingsOverlay = Object.freeze({
  schemaVersion: 1 as const,
  source: 'specs/overlays/catalogs/product-settings/operations.json',
  operations: productSettingsOverlayOperations,
});
export const productsOverlay = productSettingsOverlay;
