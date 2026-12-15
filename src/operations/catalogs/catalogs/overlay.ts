import { canonicalOperationId, type OperationId } from '../../../contracts/operation.js';
import type { JsonSchema } from '../../../registry/types.js';

const MAX_SAFE_ID = Number.MAX_SAFE_INTEGER;
const MAX_BATCH_SIZE = 50;
const MAX_TEXT_LENGTH = 4096;
const MAX_REQUEST_ID_LENGTH = 128;
const MAX_INT32 = 2_147_483_647;

const positiveId: JsonSchema = {
  type: 'integer',
  format: 'int64',
  minimum: 1,
  maximum: MAX_SAFE_ID,
};

const nameSchema: JsonSchema = {
  type: 'string',
  minLength: 1,
  maxLength: MAX_TEXT_LENGTH,
};

const requestIdSchema: JsonSchema = {
  type: 'string',
  minLength: 1,
  maxLength: MAX_REQUEST_ID_LENGTH,
};

const sortSchema: JsonSchema = {
  type: 'integer',
  format: 'int32',
  minimum: -2_147_483_648,
  maximum: MAX_INT32,
};

const catalogTypeSchema: JsonSchema = {
  type: 'string',
  minLength: 1,
  maxLength: 64,
};

function objectSchema(
  properties: Readonly<Record<string, JsonSchema>>,
  required: readonly string[] = [],
): JsonSchema {
  return {
    type: 'object',
    properties,
    required,
    additionalProperties: false,
  };
}

function batchSchema(item: JsonSchema): JsonSchema {
  return {
    type: 'array',
    minItems: 1,
    maxItems: MAX_BATCH_SIZE,
    items: item,
  };
}

export const catalogOverlayOperationIds = Object.freeze({
  Catalogs_list: canonicalOperationId({
    product: 'amocrm',
    service: 'crm',
    method: 'GET',
    path: '/api/v4/catalogs',
  }),
  Catalogs_getById: canonicalOperationId({
    product: 'amocrm',
    service: 'crm',
    method: 'GET',
    path: '/api/v4/catalogs/{id}',
  }),
  Catalogs_update: canonicalOperationId({
    product: 'amocrm',
    service: 'crm',
    method: 'PATCH',
    path: '/api/v4/catalogs',
  }),
  Catalogs_updateById: canonicalOperationId({
    product: 'amocrm',
    service: 'crm',
    method: 'PATCH',
    path: '/api/v4/catalogs/{id}',
  }),
  Catalogs_create: canonicalOperationId({
    product: 'amocrm',
    service: 'crm',
    method: 'POST',
    path: '/api/v4/catalogs',
  }),
});

const catalogCreateItemSchema = objectSchema(
  {
    can_add_elements: { type: 'boolean' },
    can_link_multiple: { type: 'boolean' },
    name: nameSchema,
    request_id: requestIdSchema,
    sort: sortSchema,
    type: catalogTypeSchema,
  },
  ['name'],
);

const catalogUpdateItemSchema = objectSchema(
  {
    can_add_elements: { type: 'boolean' },
    can_link_multiple: { type: 'boolean' },
    id: positiveId,
    name: nameSchema,
    request_id: requestIdSchema,
    sort: sortSchema,
  },
  ['id'],
);

const catalogUpdateByIdSchema = objectSchema({
  can_add_elements: { type: 'boolean' },
  can_link_multiple: { type: 'boolean' },
  name: nameSchema,
  request_id: requestIdSchema,
  sort: sortSchema,
});

export const catalogsCreateBodySchema = batchSchema(catalogCreateItemSchema);
export const catalogsUpdateBodySchema = batchSchema(catalogUpdateItemSchema);
export const catalogsUpdateByIdBodySchema = catalogUpdateByIdSchema;

export const catalogOverlayProjection = {
  schema_version: 1,
  operations: {
    [catalogOverlayOperationIds.Catalogs_list]: { rawBody: false },
    [catalogOverlayOperationIds.Catalogs_getById]: { rawBody: false },
    [catalogOverlayOperationIds.Catalogs_update]: {
      rawBody: false,
      requestBodySchema: catalogsUpdateBodySchema,
    },
    [catalogOverlayOperationIds.Catalogs_updateById]: {
      rawBody: false,
      requestBodySchema: catalogsUpdateByIdBodySchema,
    },
    [catalogOverlayOperationIds.Catalogs_create]: {
      rawBody: false,
      requestBodySchema: catalogsCreateBodySchema,
    },
  },
} as const;

export const catalogsOverlayProjection = catalogOverlayProjection;

export type CatalogOverlayOperation = {
  readonly id: OperationId;
  readonly rawBody: boolean;
  readonly requestBodySchema?: JsonSchema;
};

export const catalogOverlayOperations: Readonly<Record<string, CatalogOverlayOperation>> =
  Object.freeze(
    Object.fromEntries(
      Object.entries(catalogOverlayProjection.operations).map(([id, correction]) => [
        id,
        { id, ...correction },
      ]),
    ),
  ) as Readonly<Record<string, CatalogOverlayOperation>>;

export const catalogOverlay = Object.freeze({
  schemaVersion: 1 as const,
  source: 'specs/overlays/catalogs/catalogs/operations.json',
  operations: catalogOverlayOperations,
});

export const catalogsOverlayOperationIds = catalogOverlayOperationIds;
export const catalogsOverlayOperations = catalogOverlayOperations;
export const catalogsOverlay = catalogOverlay;
