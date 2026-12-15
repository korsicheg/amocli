import { canonicalOperationId, type OperationId } from '../../../contracts/operation.js';
import type { JsonSchema } from '../../../registry/types.js';

export const CUSTOM_FIELDS_PATH = '/api/v4/{entity_type}/custom_fields';
export const CUSTOM_FIELDS_BATCH_MAX = 50;
export const CUSTOM_FIELDS_COLLECTION_MAX = 250;
export const CUSTOM_FIELDS_MAX_PROPERTIES = 64;
export const CUSTOM_FIELDS_MAX_STRING_LENGTH = 255;
export const CUSTOM_FIELDS_MAX_REQUEST_ID_LENGTH = 128;

export const customFieldEntityTypes = Object.freeze([
  'leads',
  'contacts',
  'companies',
  'customers',
] as const);

export const customFieldTypes = Object.freeze([
  'text',
  'numeric',
  'checkbox',
  'select',
  'multiselect',
  'date',
  'url',
  'textarea',
  'radiobutton',
  'streetaddress',
  'smart_address',
  'birthday',
  'legal_entity',
  'date_time',
  'price',
  'category',
  'items',
  'tracking_data',
  'linked_entity',
  'chained_list',
  'monetary',
  'file',
  'payer',
  'supplier',
] as const);

export const customFieldEntityTypeSchema: JsonSchema = {
  type: 'string',
  enum: [...customFieldEntityTypes],
};

export const customFieldTypeSchema: JsonSchema = {
  type: 'string',
  enum: [...customFieldTypes],
};

export const customFieldIdSchema: JsonSchema = {
  type: 'integer',
  format: 'int64',
  minimum: 1,
  maximum: Number.MAX_SAFE_INTEGER,
};

const fieldStringSchema: JsonSchema = {
  type: 'string',
  minLength: 1,
  maxLength: CUSTOM_FIELDS_MAX_STRING_LENGTH,
};

const fieldTypeSchema = customFieldTypeSchema;

const sortSchema: JsonSchema = {
  type: 'integer',
  format: 'int32',
  minimum: -2_147_483_648,
  maximum: 2_147_483_647,
};

const requestIdSchema: JsonSchema = {
  type: 'string',
  minLength: 1,
  maxLength: CUSTOM_FIELDS_MAX_REQUEST_ID_LENGTH,
};

function objectSchema(
  properties: Readonly<Record<string, JsonSchema>>,
  required: readonly string[] = [],
  additionalProperties = false,
  maxProperties?: number,
): JsonSchema {
  return {
    type: 'object',
    properties,
    required,
    additionalProperties,
    ...(maxProperties === undefined ? {} : { maxProperties }),
  };
}

function arraySchema(item: JsonSchema, minItems: number, maxItems: number): JsonSchema {
  return { type: 'array', items: item, minItems, maxItems };
}

const additiveObjectSchema: JsonSchema = {
  type: 'object',
  maxProperties: CUSTOM_FIELDS_MAX_PROPERTIES,
  additionalProperties: true,
};

const fieldEnumsSchema = arraySchema(additiveObjectSchema, 0, CUSTOM_FIELDS_COLLECTION_MAX);
const fieldSettingsSchema = {
  type: 'object',
  maxProperties: CUSTOM_FIELDS_MAX_PROPERTIES,
  additionalProperties: true,
} satisfies JsonSchema;

const customFieldProperties: Readonly<Record<string, JsonSchema>> = {
  code: fieldStringSchema,
  enums: fieldEnumsSchema,
  group_id: customFieldIdSchema,
  is_deletable: { type: 'boolean' },
  is_multiple: { type: 'boolean' },
  is_required: { type: 'boolean' },
  is_visible: { type: 'boolean' },
  name: fieldStringSchema,
  settings: fieldSettingsSchema,
  sort: sortSchema,
  type: fieldTypeSchema,
};

const customFieldCreateProperties: Readonly<Record<string, JsonSchema>> = {
  ...customFieldProperties,
  request_id: requestIdSchema,
};

const customFieldUpdateProperties: Readonly<Record<string, JsonSchema>> = {
  id: customFieldIdSchema,
  ...customFieldProperties,
};

export const customFieldCreateItemSchema = objectSchema(customFieldCreateProperties, [
  'name',
  'type',
]);
export const customFieldCreateBodySchema = arraySchema(
  customFieldCreateItemSchema,
  1,
  CUSTOM_FIELDS_BATCH_MAX,
);

export const customFieldUpdateItemSchema = objectSchema(customFieldUpdateProperties, ['id']);
export const customFieldUpdateBodySchema = arraySchema(
  customFieldUpdateItemSchema,
  1,
  CUSTOM_FIELDS_BATCH_MAX,
);

export const customFieldUpdateByIdBodySchema = objectSchema(customFieldProperties);

export const customFieldsListId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'GET',
  path: CUSTOM_FIELDS_PATH,
});
export const customFieldsGetByIdId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'GET',
  path: `${CUSTOM_FIELDS_PATH}/{id}`,
});
export const customFieldsUpdateId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'PATCH',
  path: CUSTOM_FIELDS_PATH,
});
export const customFieldsUpdateByIdId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'PATCH',
  path: `${CUSTOM_FIELDS_PATH}/{id}`,
});
export const customFieldsCreateId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'POST',
  path: CUSTOM_FIELDS_PATH,
});
export const customFieldsDeleteByIdId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'DELETE',
  path: `${CUSTOM_FIELDS_PATH}/{id}`,
});

export const CustomFields_list = customFieldsListId;
export const CustomFields_getById = customFieldsGetByIdId;
export const CustomFields_update = customFieldsUpdateId;
export const CustomFields_updateById = customFieldsUpdateByIdId;
export const CustomFields_create = customFieldsCreateId;
export const CustomFields_deleteById = customFieldsDeleteByIdId;

export const customFieldsOperationIds = Object.freeze({
  CustomFields_list: customFieldsListId,
  CustomFields_getById: customFieldsGetByIdId,
  CustomFields_update: customFieldsUpdateId,
  CustomFields_updateById: customFieldsUpdateByIdId,
  CustomFields_create: customFieldsCreateId,
  CustomFields_deleteById: customFieldsDeleteByIdId,
});

export type CustomFieldsOverlayOperation = {
  readonly id: OperationId;
  readonly rawBody: false;
  readonly requestBodySchema?: JsonSchema;
};

export const customFieldsOverlayOperations: Readonly<Record<string, CustomFieldsOverlayOperation>> =
  Object.freeze({
    [customFieldsUpdateId]: {
      id: customFieldsUpdateId,
      rawBody: false,
      requestBodySchema: customFieldUpdateBodySchema,
    },
    [customFieldsUpdateByIdId]: {
      id: customFieldsUpdateByIdId,
      rawBody: false,
      requestBodySchema: customFieldUpdateByIdBodySchema,
    },
    [customFieldsCreateId]: {
      id: customFieldsCreateId,
      rawBody: false,
      requestBodySchema: customFieldCreateBodySchema,
    },
  });

export const customFieldsOverlayProjection = Object.freeze({
  schema_version: 1 as const,
  operations: customFieldsOverlayOperations,
});

export const customFieldOverlayProjection = customFieldsOverlayProjection;
export const customFieldsOverlay = customFieldsOverlayProjection;
