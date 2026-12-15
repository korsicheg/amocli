import { canonicalOperationId, type OperationId } from '../../../contracts/operation.js';
import type { JsonSchema } from '../../../registry/types.js';

export const FILES_PATH = '/v1.0/files';
export const FILES_ONE_PATH = `${FILES_PATH}/{uuid}`;
export const FILES_COLLECTION_MAX = 250;
export const FILES_MAX_PROPERTIES = 64;
export const FILES_MAX_STRING_LENGTH = 255;
export const FILES_MAX_UUID_LENGTH = 128;
export const FILES_MAX_PREVIEWS = 64;
export const FILES_MAX_LINKS = 64;

const MAX_SAFE_INTEGER = Number.MAX_SAFE_INTEGER;

export const fileUuidSchema: JsonSchema = {
  type: 'string',
  minLength: 1,
  maxLength: FILES_MAX_UUID_LENGTH,
  pattern: '^(?!\\.{1,2}$)[^/\\\\?#\\u0000-\\u001f\\u007f]+$',
};

export const fileNameSchema: JsonSchema = {
  type: 'string',
  minLength: 1,
  maxLength: FILES_MAX_STRING_LENGTH,
};

export const fileVersionUuidSchema = fileUuidSchema;

const boundedStringSchema: JsonSchema = {
  type: 'string',
  minLength: 1,
  maxLength: FILES_MAX_STRING_LENGTH,
};

const positiveIntegerSchema: JsonSchema = {
  type: 'integer',
  format: 'int64',
  minimum: 1,
  maximum: MAX_SAFE_INTEGER,
};

const nonNegativeIntegerSchema: JsonSchema = {
  type: 'integer',
  format: 'int64',
  minimum: 0,
  maximum: MAX_SAFE_INTEGER,
};

function objectSchema(
  properties: Readonly<Record<string, JsonSchema>>,
  required: readonly string[] = [],
  additionalProperties = false,
  extra: Readonly<Record<string, unknown>> = {},
): JsonSchema {
  return {
    type: 'object',
    properties,
    required,
    additionalProperties,
    maxProperties: FILES_MAX_PROPERTIES,
    ...extra,
  };
}

function arraySchema(item: JsonSchema, maxItems = FILES_COLLECTION_MAX): JsonSchema {
  return { type: 'array', minItems: 0, maxItems, items: item };
}

function nullable(schema: JsonSchema): JsonSchema {
  return { anyOf: [schema, { type: 'null' }] };
}

function stringOrStringArray(maxItems = FILES_COLLECTION_MAX): JsonSchema {
  return {
    anyOf: [
      boundedStringSchema,
      { type: 'array', minItems: 1, maxItems, items: boundedStringSchema },
    ],
  };
}

function positiveIntegerOrArray(): JsonSchema {
  return {
    anyOf: [
      positiveIntegerSchema,
      {
        type: 'array',
        minItems: 1,
        maxItems: FILES_COLLECTION_MAX,
        items: positiveIntegerSchema,
      },
    ],
  };
}

const fileFilterRangeSchema = objectSchema(
  {
    from: nonNegativeIntegerSchema,
    to: nonNegativeIntegerSchema,
    unit: positiveIntegerSchema,
  },
  [],
  false,
);

const fileDateFilterSchema = objectSchema(
  {
    from: nonNegativeIntegerSchema,
    to: nonNegativeIntegerSchema,
    type: boundedStringSchema,
    date_preset: boundedStringSchema,
  },
  [],
  false,
);

export const fileFilterSchema: JsonSchema = objectSchema({
  uuid: stringOrStringArray(),
  name: fileNameSchema,
  extensions: {
    type: 'array',
    minItems: 1,
    maxItems: FILES_COLLECTION_MAX,
    items: boundedStringSchema,
  },
  term: boundedStringSchema,
  source_id: positiveIntegerSchema,
  deleted: { type: 'boolean' },
  size: fileFilterRangeSchema,
  date: fileDateFilterSchema,
  created_by: positiveIntegerOrArray(),
  updated_by: positiveIntegerOrArray(),
});

export const filesWithSchema: JsonSchema = {
  anyOf: [
    { type: 'string', enum: ['deleted', 'unbilled', 'deleted,unbilled', 'unbilled,deleted'] },
    {
      type: 'array',
      minItems: 1,
      maxItems: 2,
      uniqueItems: true,
      items: { type: 'string', enum: ['deleted', 'unbilled'] },
    },
  ],
};

export const filePageSchema: JsonSchema = {
  type: 'integer',
  format: 'int32',
  minimum: 1,
  maximum: 2_147_483_647,
};

export const fileLimitSchema: JsonSchema = {
  type: 'integer',
  format: 'int32',
  minimum: 1,
  maximum: FILES_COLLECTION_MAX,
};

export const fileUpdateBodySchema: JsonSchema = objectSchema(
  {
    name: fileNameSchema,
    version_uuid: fileVersionUuidSchema,
  },
  [],
  false,
  {
    minProperties: 1,
    maxProperties: 1,
    oneOf: [{ required: ['name'] }, { required: ['version_uuid'] }],
  },
);

const fileActorSchema = objectSchema(
  { id: positiveIntegerSchema, type: boundedStringSchema },
  ['id', 'type'],
  true,
);

const fileLinksSchema = objectSchema({}, [], true, { maxProperties: FILES_MAX_LINKS });
const filePreviewSchema = objectSchema({}, [], true);

export const fileMetadataSchema: JsonSchema = objectSchema(
  {
    id: positiveIntegerSchema,
    uuid: fileUuidSchema,
    version_uuid: nullable(fileVersionUuidSchema),
    name: fileNameSchema,
    size: nonNegativeIntegerSchema,
    metadata: objectSchema(
      {
        extension: boundedStringSchema,
        mime_type: boundedStringSchema,
      },
      [],
      true,
    ),
    created_at: nonNegativeIntegerSchema,
    created_by: nullable(fileActorSchema),
    updated_at: nonNegativeIntegerSchema,
    updated_by: nullable(fileActorSchema),
    deleted_at: nullable(nonNegativeIntegerSchema),
    deleted_by: nullable(fileActorSchema),
    has_multiple_versions: { type: 'boolean' },
    is_trashed: { type: 'boolean' },
    sanitized_name: fileNameSchema,
    source_id: nullable(positiveIntegerSchema),
    previews: nullable(arraySchema(filePreviewSchema, FILES_MAX_PREVIEWS)),
    type: boundedStringSchema,
    _links: fileLinksSchema,
  },
  ['uuid'],
  true,
);

export const filesCollectionResponseSchema: JsonSchema = objectSchema(
  {
    _embedded: objectSchema({ files: arraySchema(fileMetadataSchema) }, ['files'], true),
    _links: fileLinksSchema,
    _page: nullable(filePageSchema),
  },
  ['_embedded'],
  true,
);

export const filesGetResponseSchema = filesCollectionResponseSchema;
export const filesGetOneResponseSchema = fileMetadataSchema;
export const filesUpdateOneResponseSchema = fileMetadataSchema;

export const filesGetId = canonicalOperationId({
  product: 'amocrm',
  service: 'files',
  method: 'GET',
  path: FILES_PATH,
});

export const filesGetOneId = canonicalOperationId({
  product: 'amocrm',
  service: 'files',
  method: 'GET',
  path: FILES_ONE_PATH,
});

export const filesUpdateOneId = canonicalOperationId({
  product: 'amocrm',
  service: 'files',
  method: 'PATCH',
  path: FILES_ONE_PATH,
});

export const Files_get = filesGetId;
export const Files_getOne = filesGetOneId;
export const Files_updateOne = filesUpdateOneId;

export const filesOperationIds = Object.freeze({
  Files_get: filesGetId,
  Files_getOne: filesGetOneId,
  Files_updateOne: filesUpdateOneId,
});

export const fileOperationIds = filesOperationIds;

export type FilesOverlayOperation = {
  readonly id: OperationId;
  readonly rawBody: false;
  readonly requestBodySchema?: JsonSchema;
};

export const filesOverlayOperations: Readonly<Record<string, FilesOverlayOperation>> =
  Object.freeze({
    [filesGetId]: { id: filesGetId, rawBody: false },
    [filesGetOneId]: { id: filesGetOneId, rawBody: false },
    [filesUpdateOneId]: {
      id: filesUpdateOneId,
      rawBody: false,
      requestBodySchema: fileUpdateBodySchema,
    },
  });

export const filesOverlayProjection = Object.freeze({
  schema_version: 1 as const,
  source_metadata: {
    sdk_behavior: {
      path: 'https://github.com/amocrm/amocrm-api-php/blob/a0072fec651b84500c6767f98bbab6d1c8df9ce4/src/AmoCRM/EntitiesServices/Files.php',
      revision: 'a0072fec651b84500c6767f98bbab6d1c8df9ce4',
      role: 'official Files routes, metadata fields, update behavior, and version UUIDs',
    },
    file_model: {
      path: 'https://github.com/amocrm/amocrm-api-php/blob/a0072fec651b84500c6767f98bbab6d1c8df9ce4/src/AmoCRM/Models/Files/FileModel.php',
      revision: 'a0072fec651b84500c6767f98bbab6d1c8df9ce4',
      role: 'trusted update fields and bounded file metadata projection',
    },
    official_documentation: {
      path: 'specs/overlays/files/official-source-snapshot.json',
      source_id: 'amocrm-ru-files-api',
      content_sha1: '58bc90d82ca2232b983867f7219120029b050d45',
      url: 'https://www.amocrm.ru/developers/content/files/files-api',
    },
    composition: {
      consumer: 'operation registry',
      registry: 'composeFilesMetadataRegistry',
      handlers: 'createFilesMetadataWorkflowHandlers',
    },
  },
  operations: {
    [filesGetId]: { rawBody: false },
    [filesGetOneId]: { rawBody: false },
    [filesUpdateOneId]: { rawBody: false, requestBodySchema: fileUpdateBodySchema },
  },
});

export const fileOverlayProjection = filesOverlayProjection;
export const filesOverlay = filesOverlayProjection;
export const fileOverlay = filesOverlayProjection;
