import { canonicalOperationId, type OperationId } from '../../../contracts/operation.js';
import type { JsonSchema } from '../../../registry/types.js';

export const TAGS_PATH = '/api/v4/{entity_type}/tags';
export const TAGS_BATCH_MAX = 50;
export const TAGS_COLLECTION_MAX = 250;
export const TAGS_MAX_STRING_LENGTH = 255;
export const TAGS_MAX_REQUEST_ID_LENGTH = 128;

export const tagEntityTypes = Object.freeze([
  'leads',
  'contacts',
  'companies',
  'customers',
] as const);

export const tagColors = Object.freeze([
  'EBEBEB',
  'D0D0D0',
  'F2DDF7',
  'D1A4DC',
  'FF8F92',
  'FFC8C8',
  'C7DB8C',
  'DDEBB5',
  '8699DA',
  'AABDFF',
  'FFCE5A',
  'FFE193',
  '90CDB0',
  'C6F4DE',
  'A9A5D7',
  'D8D5FF',
  '86C0FC',
  '832161',
  '6A0F49',
  '0C7C59',
  '10599D',
  '9D2B32',
  '247BA0',
] as const);

export const tagEntityTypeSchema: JsonSchema = {
  type: 'string',
  enum: [...tagEntityTypes],
};

export const tagIdSchema: JsonSchema = {
  type: 'integer',
  format: 'int64',
  minimum: 1,
  maximum: Number.MAX_SAFE_INTEGER,
};

export const tagNameSchema: JsonSchema = {
  type: 'string',
  minLength: 1,
  maxLength: TAGS_MAX_STRING_LENGTH,
};

export const tagColorSchema: JsonSchema = {
  type: 'string',
  enum: [...tagColors],
};

export const tagRequestIdSchema: JsonSchema = {
  type: 'string',
  minLength: 1,
  maxLength: TAGS_MAX_REQUEST_ID_LENGTH,
};

export const tagPageSchema: JsonSchema = {
  type: 'integer',
  format: 'int32',
  minimum: 1,
  maximum: 2_147_483_647,
};

export const tagLimitSchema: JsonSchema = {
  type: 'integer',
  format: 'int32',
  minimum: 1,
  maximum: TAGS_COLLECTION_MAX,
};

const tagFilterIdSchema: JsonSchema = {
  anyOf: [
    tagIdSchema,
    {
      type: 'array',
      minItems: 1,
      maxItems: TAGS_COLLECTION_MAX,
      items: tagIdSchema,
    },
  ],
};

export const tagFilterSchema: JsonSchema = {
  type: 'object',
  properties: {
    id: tagFilterIdSchema,
    name: tagNameSchema,
  },
  required: [],
  additionalProperties: false,
};

function objectSchema(
  properties: Readonly<Record<string, JsonSchema>>,
  required: readonly string[] = [],
): JsonSchema {
  return { type: 'object', properties, required, additionalProperties: false };
}

function batchSchema(item: JsonSchema): JsonSchema {
  return {
    type: 'array',
    minItems: 1,
    maxItems: TAGS_BATCH_MAX,
    items: item,
  };
}

export const tagCreateItemSchema = objectSchema(
  {
    color: tagColorSchema,
    name: tagNameSchema,
    request_id: tagRequestIdSchema,
  },
  ['name'],
);

export const tagCreateBodySchema = batchSchema(tagCreateItemSchema);

export const tagsListId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'GET',
  path: TAGS_PATH,
});

export const tagsCreateId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'POST',
  path: TAGS_PATH,
});

export const Tags_list = tagsListId;
export const Tags_create = tagsCreateId;
export const tagListId = tagsListId;
export const tagCreateId = tagsCreateId;

export const tagsOperationIds = Object.freeze({
  Tags_list: tagsListId,
  Tags_create: tagsCreateId,
});
export const tagOperationIds = tagsOperationIds;

export type TagsOverlayOperation = {
  readonly id: OperationId;
  readonly rawBody: false;
  readonly requestBodySchema?: JsonSchema;
};

export const tagsOverlayOperations: Readonly<Record<string, TagsOverlayOperation>> = Object.freeze({
  [tagsListId]: { id: tagsListId, rawBody: false },
  [tagsCreateId]: {
    id: tagsCreateId,
    rawBody: false,
    requestBodySchema: tagCreateBodySchema,
  },
});

export const tagsOverlayProjection = Object.freeze({
  schema_version: 1 as const,
  source_metadata: {
    route_schema: {
      path: 'https://github.com/Hexlet/amocrm-api/blob/5a24b11242c66c5b64e4a0d1c107a45ee9dfbab3/tsp-output/schema/openapi.yaml',
      revision: '5a24b11242c66c5b64e4a0d1c107a45ee9dfbab3',
      role: 'exact tag route, method, operation-id, request and response extract',
    },
    sdk_behavior: {
      path: 'https://github.com/amocrm/amocrm-api-php/blob/a0072fec651b84500c6767f98bbab6d1c8df9ce4/src/AmoCRM/EntitiesServices/EntityTags.php',
      revision: 'a0072fec651b84500c6767f98bbab6d1c8df9ce4',
      role: 'official tag entity-type and collection behavior',
    },
    composition: {
      consumer: 'operation registry',
      registry: 'composeTagsRegistry',
      handlers: 'createTagsWorkflowHandlers',
    },
  },
  operations: {
    [tagsListId]: { rawBody: false },
    [tagsCreateId]: {
      rawBody: false,
      requestBodySchema: tagCreateBodySchema,
    },
  },
});

export const tagOverlayProjection = tagsOverlayProjection;
export const tagsOverlay = tagsOverlayProjection;
export const tagOverlay = tagsOverlayProjection;
