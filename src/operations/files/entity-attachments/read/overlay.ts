import { canonicalOperationId, type OperationId } from '../../../../contracts/operation.js';
import type { JsonSchema } from '../../../../registry/types.js';
import { fileUuidSchema } from '../../metadata/overlay.js';

export const ENTITY_FILES_PATH = '/api/v4/{entity_type}/{entity_id}/files' as const;
export const ENTITY_FILES_COLLECTION_MAX = 250;
export const ENTITY_FILES_MAX_PROPERTIES = 64;
export const ENTITY_FILES_MAX_STRING_LENGTH = 255;
export const ENTITY_FILES_MAX_UUID_LENGTH = 128;
export const ENTITY_FILES_MAX_BEFORE_ID = Number.MAX_SAFE_INTEGER;
export const ENTITY_FILES_OPAQUE_MAX_DEPTH = 4;
export const ENTITY_FILES_OPAQUE_MAX_NODES = 64;
export const ENTITY_FILES_OPAQUE_MAX_STRING_LENGTH = 4_096;

const MAX_SAFE_INTEGER = Number.MAX_SAFE_INTEGER;

const mainEntityTypes = ['leads', 'contacts', 'companies', 'customers'] as const;

const mainEntityTypeSchema: JsonSchema = {
  type: 'string',
  enum: [...mainEntityTypes],
};

export const entityFilesEntityTypeSchema: JsonSchema = mainEntityTypeSchema;
export const entityFileEntityTypeSchema = entityFilesEntityTypeSchema;

export const entityFilesEntityIdSchema: JsonSchema = {
  type: 'integer',
  format: 'int64',
  minimum: 1,
  maximum: MAX_SAFE_INTEGER,
};
export const entityFileEntityIdSchema = entityFilesEntityIdSchema;

export const entityFilesFileUuidSchema = fileUuidSchema;
export const entityFileUuidSchema = entityFilesFileUuidSchema;

export const entityFilesRelationIdSchema: JsonSchema = {
  type: 'integer',
  format: 'int64',
  minimum: 1,
  maximum: MAX_SAFE_INTEGER,
};
export const entityFileRelationIdSchema = entityFilesRelationIdSchema;

export const entityFilesBeforeIdSchema = entityFilesRelationIdSchema;
export const entityFileBeforeIdSchema = entityFilesBeforeIdSchema;

export const entityFilesLimitSchema: JsonSchema = {
  type: 'integer',
  format: 'int32',
  minimum: 1,
  maximum: ENTITY_FILES_COLLECTION_MAX,
};
export const entityFileLimitSchema = entityFilesLimitSchema;

function objectSchema(
  properties: Readonly<Record<string, JsonSchema>>,
  required: readonly string[] = [],
  additionalProperties: JsonSchema = false,
  extra: Readonly<Record<string, unknown>> = {},
): JsonSchema {
  return {
    type: 'object',
    properties,
    required,
    additionalProperties,
    maxProperties: ENTITY_FILES_MAX_PROPERTIES,
    ...extra,
  };
}

function arraySchema(item: JsonSchema, maxItems = ENTITY_FILES_COLLECTION_MAX): JsonSchema {
  return { type: 'array', minItems: 0, maxItems, items: item };
}

const opaqueKeySchema: JsonSchema = {
  type: 'string',
  maxLength: 128,
};

function opaqueJsonSchemaAtDepth(depth: number): JsonSchema {
  const scalarSchemas: readonly JsonSchema[] = [
    { type: 'null' },
    { type: 'boolean' },
    {
      type: 'number',
      minimum: -MAX_SAFE_INTEGER,
      maximum: MAX_SAFE_INTEGER,
    },
    {
      type: 'string',
      maxLength: ENTITY_FILES_OPAQUE_MAX_STRING_LENGTH,
    },
  ];
  if (depth >= ENTITY_FILES_OPAQUE_MAX_DEPTH) return { anyOf: scalarSchemas };
  const child = opaqueJsonSchemaAtDepth(depth + 1);
  return {
    anyOf: [
      ...scalarSchemas,
      {
        type: 'array',
        minItems: 0,
        maxItems: ENTITY_FILES_OPAQUE_MAX_NODES,
        items: child,
      },
      {
        type: 'object',
        maxProperties: ENTITY_FILES_OPAQUE_MAX_NODES,
        propertyNames: opaqueKeySchema,
        additionalProperties: child,
      },
    ],
  };
}

export const entityFilesOpaqueJsonSchema = opaqueJsonSchemaAtDepth(0);
export const entityFileOpaqueJsonSchema = entityFilesOpaqueJsonSchema;

const entityFileLinkSchema = objectSchema(
  { file_uuid: entityFilesFileUuidSchema, id: entityFilesRelationIdSchema },
  ['file_uuid', 'id'],
  entityFilesOpaqueJsonSchema,
);

export const entityFilesLinkSchema = entityFileLinkSchema;
export const entityFileLinkResponseSchema = entityFileLinkSchema;

const entityFilesLinksSchema = objectSchema({}, [], entityFilesOpaqueJsonSchema, {
  maxProperties: ENTITY_FILES_MAX_PROPERTIES,
});

export const entityFilesGetResponseSchema: JsonSchema = objectSchema(
  {
    _embedded: objectSchema(
      { files: arraySchema(entityFileLinkSchema) },
      ['files'],
      entityFilesOpaqueJsonSchema,
    ),
    _links: entityFilesLinksSchema,
  },
  ['_embedded', '_links'],
  entityFilesOpaqueJsonSchema,
);
export const entityFilesResponseSchema = entityFilesGetResponseSchema;
export const entityFileResponseSchema = entityFilesGetResponseSchema;

export const entityFilesGetId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'GET',
  path: ENTITY_FILES_PATH,
});
export const entityFileGetId = entityFilesGetId;
export const EntityFiles_get = entityFilesGetId;
export const EntityFile_get = entityFilesGetId;

export const entityFilesOperationIds = Object.freeze({ EntityFiles_get: entityFilesGetId });
export const entityFileOperationIds = entityFilesOperationIds;

export type EntityFilesReadOverlayOperation = {
  readonly id: OperationId;
  readonly rawBody: false;
};

export const entityFilesReadOverlayOperations: Readonly<
  Record<string, EntityFilesReadOverlayOperation>
> = Object.freeze({
  [entityFilesGetId]: { id: entityFilesGetId, rawBody: false },
});
export const entityFileReadOverlayOperations = entityFilesReadOverlayOperations;
export const entityFilesOverlayOperations = entityFilesReadOverlayOperations;

export const entityFilesReadOverlayProjection = Object.freeze({
  schema_version: 1 as const,
  source_metadata: {
    sdk_behavior: {
      path: 'https://github.com/amocrm/amocrm-api-php/blob/a0072fec651b84500c6767f98bbab6d1c8df9ce4/src/AmoCRM/EntitiesServices/EntityFiles.php',
      revision: 'a0072fec651b84500c6767f98bbab6d1c8df9ce4',
      role: 'entity file-link route, supported entity kinds, pagination and file_uuid projection',
    },
    file_model_boundary: {
      path: 'https://github.com/amocrm/amocrm-api-php/blob/a0072fec651b84500c6767f98bbab6d1c8df9ce4/src/AmoCRM/Models/FileLinkModel.php',
      revision: 'a0072fec651b84500c6767f98bbab6d1c8df9ce4',
      role: 'entity attachments are file links, not full Files objects or version reads',
    },
    official_documentation: {
      path: 'specs/overlays/files/official-source-snapshot.json',
      source_id: 'amocrm-ru-files-api',
      content_sha1: '58bc90d82ca2232b983867f7219120029b050d45',
      url: 'https://www.amocrm.ru/developers/content/files/files-api',
    },
    request_behavior: {
      method: 'GET',
      path: ENTITY_FILES_PATH,
      entity_types: [...mainEntityTypes],
      query: ['limit', 'before_id'],
      before_id_semantics: 'relation IDs lower than before_id',
      body: 'none',
    },
    response_behavior: {
      success_statuses: [200],
      empty_statuses: [204],
      error_statuses: [400, 401, 403, 404],
      success_media_type: 'application/hal+json',
      error_media_type: 'application/problem+json',
      shape:
        '_embedded.files[] items require file_uuid and relation id; extra fields are bounded additive JSON',
    },
    auth: {
      service_origin: 'account-subdomain',
      credential_audience: 'crm-service',
      drive_origin: 'not used; full file metadata/download remains in Files operations',
    },
    composition: {
      consumer: 'operation registry',
      registry: 'composeEntityFilesReadRegistry',
      handlers: 'createEntityFilesReadWorkflowHandlers',
      runtime: 'runtime-composition',
    },
  },
  operations: {
    [entityFilesGetId]: { rawBody: false },
  },
});

export const entityFileReadOverlayProjection = entityFilesReadOverlayProjection;
export const entityFilesOverlayProjection = entityFilesReadOverlayProjection;
export const entityFilesReadOverlay = Object.freeze({
  schemaVersion: 1 as const,
  source: 'specs/overlays/files/entity-attachments/read/operations.json',
  operations: entityFilesReadOverlayOperations,
});
export const entityFileReadOverlay = entityFilesReadOverlay;
export const entityFilesOverlay = entityFilesReadOverlay;
