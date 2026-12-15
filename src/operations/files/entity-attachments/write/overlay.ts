import { canonicalOperationId, type OperationId } from '../../../../contracts/operation.js';
import type { JsonSchema } from '../../../../registry/types.js';
import {
  ENTITY_FILES_COLLECTION_MAX,
  entityFilesEntityIdSchema,
  entityFilesEntityTypeSchema,
  entityFilesFileUuidSchema,
  entityFilesGetResponseSchema,
  entityFilesOpaqueJsonSchema,
  entityFilesRelationIdSchema,
} from '../read/overlay.js';

export {
  ENTITY_FILES_COLLECTION_MAX,
  entityFilesEntityIdSchema,
  entityFilesEntityTypeSchema,
  entityFilesFileUuidSchema,
  entityFilesGetResponseSchema,
  entityFilesOpaqueJsonSchema,
  entityFilesRelationIdSchema,
};

export const ENTITY_FILES_WRITE_PATH = '/api/v4/{entity_type}/{entity_id}/files' as const;
export const ENTITY_FILES_WRITE_BATCH_MAX = ENTITY_FILES_COLLECTION_MAX;
export const ENTITY_FILES_WRITE_MAX_PROPERTIES = 3;
export const ENTITY_FILES_WRITE_ITEM_MAX_PROPERTIES = 1;
export const ENTITY_FILES_WRITE_RESPONSE_MAX_PROPERTIES = 64;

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
    maxProperties: ENTITY_FILES_WRITE_RESPONSE_MAX_PROPERTIES,
    ...extra,
  };
}

export const entityFilesWriteItemSchema: JsonSchema = objectSchema(
  { file_uuid: entityFilesFileUuidSchema },
  ['file_uuid'],
  false,
  { maxProperties: ENTITY_FILES_WRITE_ITEM_MAX_PROPERTIES },
);

export const entityFilesWriteBodySchema: JsonSchema = {
  type: 'array',
  minItems: 1,
  maxItems: ENTITY_FILES_WRITE_BATCH_MAX,
  items: entityFilesWriteItemSchema,
};
export const entityFileWriteBodySchema = entityFilesWriteBodySchema;
export const entityFilesAttachmentBodySchema = entityFilesWriteBodySchema;

export const entityFilesWriteInputSchema: JsonSchema = objectSchema(
  {
    entity_type: entityFilesEntityTypeSchema,
    entity_id: entityFilesEntityIdSchema,
    body: entityFilesWriteBodySchema,
  },
  ['entity_type', 'entity_id', 'body'],
  false,
  { maxProperties: ENTITY_FILES_WRITE_MAX_PROPERTIES },
);
export const entityFileWriteInputSchema = entityFilesWriteInputSchema;

export const entityFilesWriteResponseLinkSchema: JsonSchema = false;

export const entityFilesWriteResponseEmbeddedSchema: JsonSchema = false;

export const entityFilesWriteResponseSchema: JsonSchema = false;
export const entityFilesAddResponseSchema: JsonSchema = false;
export const entityFileAddResponseSchema = entityFilesAddResponseSchema;
export const entityFilesMutationResponseSchema = entityFilesAddResponseSchema;

export const entityFilesDeleteResponseSchema: JsonSchema = false;
export const entityFileDeleteResponseSchema = entityFilesDeleteResponseSchema;

export const entityFilesWriteOpaqueResponseSchema = false;

export const entityFilesAddId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'PUT',
  path: ENTITY_FILES_WRITE_PATH,
});
export const entityFilesDeleteId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'DELETE',
  path: ENTITY_FILES_WRITE_PATH,
});

export const entityFileAddId = entityFilesAddId;
export const entityFileDeleteId = entityFilesDeleteId;
export const entityFilesAddOperationId = entityFilesAddId;
export const entityFilesDeleteOperationId = entityFilesDeleteId;
export const entityFilesAdd = entityFilesAddId;
export const entityFilesDelete = entityFilesDeleteId;
export const EntityFiles_add = entityFilesAddId;
export const EntityFiles_delete = entityFilesDeleteId;
export const EntityFile_add = entityFilesAddId;
export const EntityFile_delete = entityFilesDeleteId;

export const entityFilesWriteOperationIds = Object.freeze({
  EntityFiles_add: entityFilesAddId,
  EntityFiles_delete: entityFilesDeleteId,
});
export const entityFileWriteOperationIds = entityFilesWriteOperationIds;
export const entityFilesOperationIds = entityFilesWriteOperationIds;
export const entityFileOperationIds = entityFilesWriteOperationIds;

export type EntityFilesWriteOverlayOperation = {
  readonly id: OperationId;
  readonly rawBody: false;
  readonly requestBodySchema: JsonSchema;
};

export const entityFilesWriteOverlayOperations: Readonly<
  Record<string, EntityFilesWriteOverlayOperation>
> = Object.freeze({
  [entityFilesAddId]: {
    id: entityFilesAddId,
    rawBody: false,
    requestBodySchema: entityFilesWriteBodySchema,
  },
  [entityFilesDeleteId]: {
    id: entityFilesDeleteId,
    rawBody: false,
    requestBodySchema: entityFilesWriteBodySchema,
  },
});
export const entityFileWriteOverlayOperations = entityFilesWriteOverlayOperations;
export const entityFilesMutationOverlayOperations = entityFilesWriteOverlayOperations;

export const entityFilesWriteOverlayProjection = Object.freeze({
  schema_version: 1 as const,
  source_metadata: {
    sdk_behavior: {
      path: 'https://github.com/amocrm/amocrm-api-php/blob/a0072fec651b84500c6767f98bbab6d1c8df9ce4/src/AmoCRM/EntitiesServices/EntityFiles.php',
      revision: 'a0072fec651b84500c6767f98bbab6d1c8df9ce4',
      role: 'entity file-link PUT/DELETE methods, supported entity kinds and collection behavior',
    },
    file_link_model: {
      path: 'https://github.com/amocrm/amocrm-api-php/blob/a0072fec651b84500c6767f98bbab6d1c8df9ce4/src/AmoCRM/Models/FileLinkModel.php',
      revision: 'a0072fec651b84500c6767f98bbab6d1c8df9ce4',
      role: 'request items are file_uuid-only links; version UUID fields are not asserted',
    },
    official_documentation: {
      path: 'specs/overlays/files/official-source-snapshot.json',
      source_id: 'amocrm-ru-files-api',
      content_sha1: '58bc90d82ca2232b983867f7219120029b050d45',
      url: 'https://www.amocrm.ru/developers/content/files/files-api',
    },
    request_behavior: {
      methods: ['PUT', 'DELETE'],
      path: ENTITY_FILES_WRITE_PATH,
      entity_types: ['leads', 'contacts', 'companies', 'customers'],
      body: 'root array of file_uuid-only objects',
    },
    response_behavior: {
      success_statuses: [202],
      success_body: 'empty',
      error_statuses: [400, 401, 403, 404],
      success_media_type: 'application/hal+json',
      error_media_type: 'application/problem+json',
    },
    safety_boundary: {
      service_origin: 'account-subdomain',
      credential_audience: 'crm-service',
      file_object_deletion: 'not performed; DELETE only unlinks entity associations',
    },
    composition: {
      consumer: 'operation registry',
      registry: 'composeEntityFilesWriteRegistry',
      handlers: 'createEntityFilesWriteWorkflowHandlers',
      runtime: 'runtime-composition',
    },
  },
  operations: {
    [entityFilesAddId]: {
      rawBody: false,
      requestBodySchema: entityFilesWriteBodySchema,
    },
    [entityFilesDeleteId]: {
      rawBody: false,
      requestBodySchema: entityFilesWriteBodySchema,
    },
  },
});

export const entityFileWriteOverlayProjection = entityFilesWriteOverlayProjection;
export const entityFilesMutationOverlayProjection = entityFilesWriteOverlayProjection;
export const entityFilesWriteOverlay = Object.freeze({
  schemaVersion: 1 as const,
  source: 'specs/overlays/files/entity-attachments/write/operations.json',
  operations: entityFilesWriteOverlayOperations,
});
export const entityFileWriteOverlay = entityFilesWriteOverlay;
export const entityFilesMutationOverlay = entityFilesWriteOverlay;
