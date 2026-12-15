import { canonicalOperationId, type OperationId } from '../../../contracts/operation.js';
import type { JsonSchema } from '../../../registry/types.js';

export const CATALOG_ELEMENTS_PATH = '/api/v4/catalogs/{catalog_id}/elements';
export const CATALOG_ELEMENTS_BATCH_MAX = 50;
export const CATALOG_ELEMENTS_MAX_VALUES = 50;
export const CATALOG_ELEMENTS_MAX_TEXT_LENGTH = 4096;
export const CATALOG_ELEMENTS_MAX_REQUEST_ID_LENGTH = 128;

const MAX_SAFE_ID = Number.MAX_SAFE_INTEGER;

export const catalogElementIdSchema: JsonSchema = {
  type: 'integer',
  format: 'int64',
  minimum: 1,
  maximum: MAX_SAFE_ID,
};

const nameSchema: JsonSchema = {
  type: 'string',
  minLength: 1,
  maxLength: CATALOG_ELEMENTS_MAX_TEXT_LENGTH,
};

const requestIdSchema: JsonSchema = {
  type: 'string',
  minLength: 1,
  maxLength: CATALOG_ELEMENTS_MAX_REQUEST_ID_LENGTH,
};

const customFieldCodeSchema: JsonSchema = {
  type: 'string',
  minLength: 1,
  maxLength: CATALOG_ELEMENTS_MAX_TEXT_LENGTH,
};

const customFieldValueSchema: JsonSchema = {
  type: 'object',
  properties: {
    enum_code: customFieldCodeSchema,
    enum_id: catalogElementIdSchema,
    value: true,
  },
  required: ['value'],
  additionalProperties: false,
};

export const catalogElementCustomFieldSchema: JsonSchema = {
  allOf: [
    {
      type: 'object',
      properties: {
        field_code: customFieldCodeSchema,
        field_id: catalogElementIdSchema,
        values: {
          type: 'array',
          minItems: 1,
          maxItems: CATALOG_ELEMENTS_MAX_VALUES,
          items: customFieldValueSchema,
        },
      },
      required: ['values'],
      additionalProperties: false,
    },
    {
      anyOf: [{ required: ['field_id'] }, { required: ['field_code'] }],
    },
  ],
};

export const catalogElementCustomFieldsSchema: JsonSchema = {
  type: 'array',
  minItems: 1,
  maxItems: CATALOG_ELEMENTS_MAX_VALUES,
  items: catalogElementCustomFieldSchema,
};

const elementProperties: Readonly<Record<string, JsonSchema>> = {
  custom_fields_values: catalogElementCustomFieldsSchema,
  name: nameSchema,
  request_id: requestIdSchema,
};

const catalogElementCreateItemSchema: JsonSchema = {
  type: 'object',
  properties: elementProperties,
  required: ['name'],
  additionalProperties: false,
};

const catalogElementUpdateItemSchema: JsonSchema = {
  type: 'object',
  properties: { id: catalogElementIdSchema, ...elementProperties },
  required: ['id'],
  additionalProperties: false,
};

const catalogElementUpdateByIdSchema: JsonSchema = {
  type: 'object',
  properties: elementProperties,
  required: [],
  additionalProperties: false,
};

export const catalogElementsCreateBodySchema: JsonSchema = {
  type: 'array',
  minItems: 1,
  maxItems: CATALOG_ELEMENTS_BATCH_MAX,
  items: catalogElementCreateItemSchema,
};

export const catalogElementsUpdateBodySchema: JsonSchema = {
  type: 'array',
  minItems: 1,
  maxItems: CATALOG_ELEMENTS_BATCH_MAX,
  items: catalogElementUpdateItemSchema,
};

export const catalogElementsUpdateByIdBodySchema = catalogElementUpdateByIdSchema;

export const catalogElementsListId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'GET',
  path: CATALOG_ELEMENTS_PATH,
});
export const catalogElementsGetByIdId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'GET',
  path: `${CATALOG_ELEMENTS_PATH}/{id}`,
});
export const catalogElementsUpdateId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'PATCH',
  path: CATALOG_ELEMENTS_PATH,
});
export const catalogElementsUpdateByIdId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'PATCH',
  path: `${CATALOG_ELEMENTS_PATH}/{id}`,
});
export const catalogElementsCreateId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'POST',
  path: CATALOG_ELEMENTS_PATH,
});

export const CatalogElements_list = catalogElementsListId;
export const CatalogElements_getById = catalogElementsGetByIdId;
export const CatalogElements_update = catalogElementsUpdateId;
export const CatalogElements_updateById = catalogElementsUpdateByIdId;
export const CatalogElements_create = catalogElementsCreateId;

export const catalogElementsOperationIds = Object.freeze({
  CatalogElements_list: catalogElementsListId,
  CatalogElements_getById: catalogElementsGetByIdId,
  CatalogElements_update: catalogElementsUpdateId,
  CatalogElements_updateById: catalogElementsUpdateByIdId,
  CatalogElements_create: catalogElementsCreateId,
});
export const catalogElementOperationIds = catalogElementsOperationIds;

export type CatalogElementsOverlayOperation = {
  readonly id: OperationId;
  readonly rawBody: false;
  readonly requestBodySchema?: JsonSchema;
};

export const catalogElementsOverlayOperations: Readonly<
  Record<string, CatalogElementsOverlayOperation>
> = Object.freeze({
  [catalogElementsListId]: { id: catalogElementsListId, rawBody: false },
  [catalogElementsGetByIdId]: { id: catalogElementsGetByIdId, rawBody: false },
  [catalogElementsUpdateId]: {
    id: catalogElementsUpdateId,
    rawBody: false,
    requestBodySchema: catalogElementsUpdateBodySchema,
  },
  [catalogElementsUpdateByIdId]: {
    id: catalogElementsUpdateByIdId,
    rawBody: false,
    requestBodySchema: catalogElementsUpdateByIdBodySchema,
  },
  [catalogElementsCreateId]: {
    id: catalogElementsCreateId,
    rawBody: false,
    requestBodySchema: catalogElementsCreateBodySchema,
  },
});

export const catalogElementsOverlayProjection = Object.freeze({
  schema_version: 1 as const,
  operations: {
    [catalogElementsListId]: { rawBody: false },
    [catalogElementsGetByIdId]: { rawBody: false },
    [catalogElementsUpdateId]: {
      rawBody: false,
      requestBodySchema: catalogElementsUpdateBodySchema,
    },
    [catalogElementsUpdateByIdId]: {
      rawBody: false,
      requestBodySchema: catalogElementsUpdateByIdBodySchema,
    },
    [catalogElementsCreateId]: {
      rawBody: false,
      requestBodySchema: catalogElementsCreateBodySchema,
    },
  },
});

export const catalogElementOverlayProjection = catalogElementsOverlayProjection;
export const catalogElementsOverlay = catalogElementsOverlayProjection;
export const catalogElementOverlay = catalogElementsOverlayProjection;
export const catalogElementsOverlayOperationIds = catalogElementsOperationIds;
