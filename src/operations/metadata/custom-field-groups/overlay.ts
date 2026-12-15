import { canonicalOperationId, type OperationId } from '../../../contracts/operation.js';
import type { JsonSchema } from '../../../registry/types.js';

export const CUSTOM_FIELD_GROUPS_PATH = '/api/v4/{entity_type}/custom_fields/groups';
export const CUSTOM_FIELD_GROUPS_BATCH_MAX = 50;
export const CUSTOM_FIELD_GROUPS_COLLECTION_MAX = 250;
export const CUSTOM_FIELD_GROUPS_MAX_STRING_LENGTH = 255;
export const CUSTOM_FIELD_GROUPS_MAX_REQUEST_ID_LENGTH = 128;

export const customFieldGroupEntityTypes = Object.freeze([
  'leads',
  'contacts',
  'companies',
  'customers',
] as const);

export const CUSTOM_FIELD_GROUPS_CATALOG_ENTITY_TYPE_PREFIX = 'catalogs:' as const;
const CUSTOM_FIELD_GROUPS_CATALOG_ENTITY_TYPE_PATTERN = '^catalogs:[1-9][0-9]*$';

export const customFieldGroupCatalogEntityTypeSchema: JsonSchema = {
  type: 'string',
  pattern: CUSTOM_FIELD_GROUPS_CATALOG_ENTITY_TYPE_PATTERN,
};

export const customFieldGroupEntityTypeSchema: JsonSchema = {
  oneOf: [
    { type: 'string', enum: [...customFieldGroupEntityTypes] },
    customFieldGroupCatalogEntityTypeSchema,
  ],
};

export const customFieldGroupIdSchema: JsonSchema = {
  type: 'integer',
  format: 'int64',
  minimum: 1,
  maximum: Number.MAX_SAFE_INTEGER,
};

export const customFieldGroupNameSchema: JsonSchema = {
  type: 'string',
  minLength: 1,
  maxLength: CUSTOM_FIELD_GROUPS_MAX_STRING_LENGTH,
};

export const customFieldGroupSortSchema: JsonSchema = {
  type: 'integer',
  format: 'int32',
  minimum: -2_147_483_648,
  maximum: 2_147_483_647,
};

export const customFieldGroupRequestIdSchema: JsonSchema = {
  type: 'string',
  minLength: 1,
  maxLength: CUSTOM_FIELD_GROUPS_MAX_REQUEST_ID_LENGTH,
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
    maxItems: CUSTOM_FIELD_GROUPS_BATCH_MAX,
    items: item,
  };
}

export const customFieldGroupCreateItemSchema = objectSchema(
  {
    name: customFieldGroupNameSchema,
    request_id: customFieldGroupRequestIdSchema,
    sort: customFieldGroupSortSchema,
  },
  ['name'],
);

export const customFieldGroupCreateBodySchema = batchSchema(customFieldGroupCreateItemSchema);

export const customFieldGroupUpdateByIdBodySchema = objectSchema({
  name: customFieldGroupNameSchema,
  sort: customFieldGroupSortSchema,
});

export const customFieldGroupsListId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'GET',
  path: CUSTOM_FIELD_GROUPS_PATH,
});
export const customFieldGroupsGetByIdId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'GET',
  path: `${CUSTOM_FIELD_GROUPS_PATH}/{id}`,
});
export const customFieldGroupsUpdateByIdId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'PATCH',
  path: `${CUSTOM_FIELD_GROUPS_PATH}/{id}`,
});
export const customFieldGroupsCreateId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'POST',
  path: CUSTOM_FIELD_GROUPS_PATH,
});
export const customFieldGroupsDeleteByIdId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'DELETE',
  path: `${CUSTOM_FIELD_GROUPS_PATH}/{id}`,
});

export const CustomFieldGroups_list = customFieldGroupsListId;
export const CustomFieldGroups_getById = customFieldGroupsGetByIdId;
export const CustomFieldGroups_updateById = customFieldGroupsUpdateByIdId;
export const CustomFieldGroups_create = customFieldGroupsCreateId;
export const CustomFieldGroups_deleteById = customFieldGroupsDeleteByIdId;

export const customFieldGroupsOperationIds = Object.freeze({
  CustomFieldGroups_list: customFieldGroupsListId,
  CustomFieldGroups_getById: customFieldGroupsGetByIdId,
  CustomFieldGroups_updateById: customFieldGroupsUpdateByIdId,
  CustomFieldGroups_create: customFieldGroupsCreateId,
  CustomFieldGroups_deleteById: customFieldGroupsDeleteByIdId,
});
export const customFieldGroupOperationIds = customFieldGroupsOperationIds;

export type CustomFieldGroupsOverlayOperation = {
  readonly id: OperationId;
  readonly rawBody: false;
  readonly requestBodySchema?: JsonSchema;
};

export const customFieldGroupsOverlayOperations: Readonly<
  Record<string, CustomFieldGroupsOverlayOperation>
> = Object.freeze({
  [customFieldGroupsListId]: { id: customFieldGroupsListId, rawBody: false },
  [customFieldGroupsGetByIdId]: { id: customFieldGroupsGetByIdId, rawBody: false },
  [customFieldGroupsUpdateByIdId]: {
    id: customFieldGroupsUpdateByIdId,
    rawBody: false,
    requestBodySchema: customFieldGroupUpdateByIdBodySchema,
  },
  [customFieldGroupsCreateId]: {
    id: customFieldGroupsCreateId,
    rawBody: false,
    requestBodySchema: customFieldGroupCreateBodySchema,
  },
  [customFieldGroupsDeleteByIdId]: { id: customFieldGroupsDeleteByIdId, rawBody: false },
});

export const customFieldGroupsOverlayProjection = Object.freeze({
  schema_version: 1 as const,
  source_metadata: {
    route_schema: {
      path: 'https://github.com/Hexlet/amocrm-api/blob/5a24b11242c66c5b64e4a0d1c107a45ee9dfbab3/tsp-output/schema/openapi.yaml',
      revision: '5a24b11242c66c5b64e4a0d1c107a45ee9dfbab3',
      role: 'exact custom-field-group route, method, operation-id, request and response extract',
    },
    sdk_behavior: {
      path: 'https://github.com/amocrm/amocrm-api-php/blob/a0072fec651b84500c6767f98bbab6d1c8df9ce4/src/AmoCRM/EntitiesServices/CustomFieldGroups.php',
      revision: 'a0072fec651b84500c6767f98bbab6d1c8df9ce4',
      role: 'official SDK entity-type and collection behavior',
    },
    composition: {
      consumer: 'operation registry',
      registry: 'composeCustomFieldGroupsRegistry',
      handlers: 'createCustomFieldGroupsWorkflowHandlers',
    },
  },
  operations: {
    [customFieldGroupsListId]: { rawBody: false },
    [customFieldGroupsGetByIdId]: { rawBody: false },
    [customFieldGroupsUpdateByIdId]: {
      rawBody: false,
      requestBodySchema: customFieldGroupUpdateByIdBodySchema,
    },
    [customFieldGroupsCreateId]: {
      rawBody: false,
      requestBodySchema: customFieldGroupCreateBodySchema,
    },
    [customFieldGroupsDeleteByIdId]: { rawBody: false },
  },
});

export const customFieldGroupOverlayProjection = customFieldGroupsOverlayProjection;
export const customFieldGroupsOverlay = customFieldGroupsOverlayProjection;
export const customFieldGroupOverlay = customFieldGroupsOverlayProjection;
