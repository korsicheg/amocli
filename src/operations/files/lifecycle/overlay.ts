import { canonicalOperationId, type OperationId } from '../../../contracts/operation.js';
import type { JsonSchema } from '../../../registry/types.js';

export const FILES_PATH = '/v1.0/files';
export const FILES_SESSIONS_PATH = '/v1.0/sessions';
export const FILES_COLLECTION_MAX = 250;
export const FILES_MAX_PROPERTIES = 64;
export const FILES_MAX_STRING_LENGTH = 255;
export const FILES_MAX_UUID_LENGTH = 128;
export const FILES_UPLOAD_MAX_BYTES = 1024 * 1024 * 1024;
export const FILES_UPLOAD_MAX_PART_BYTES = 64 * 1024 * 1024;
export const FILES_UPLOAD_MAX_PARTS = 1_000_000;
export const FILES_DELETE_BATCH_MAX = FILES_COLLECTION_MAX;

const MAX_SAFE_INTEGER = Number.MAX_SAFE_INTEGER;

export const fileLifecycleUuidSchema: JsonSchema = {
  type: 'string',
  minLength: 1,
  maxLength: FILES_MAX_UUID_LENGTH,
  pattern: '^(?!\\.{1,2}$)[^/\\\\?#\\u0000-\\u001f\\u007f]+$',
};

export const fileLifecycleNameSchema: JsonSchema = {
  type: 'string',
  minLength: 1,
  maxLength: FILES_MAX_STRING_LENGTH,
  pattern: '^(?!\\.{1,2}$)[^/\\\\\\u0000-\\u001f\\u007f]+$',
};

export const fileLifecycleContentTypeSchema: JsonSchema = {
  type: 'string',
  minLength: 1,
  maxLength: FILES_MAX_STRING_LENGTH,
  pattern: '^[^\\u0000-\\u001f\\u007f]+$',
};

export const fileLifecycleAbsolutePathSchema: JsonSchema = {
  type: 'string',
  minLength: 1,
  maxLength: 4_096,
  pattern: '^/[^\\u0000-\\u001f\\u007f]*$',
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
  additionalProperties: JsonSchema = false,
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

function arraySchema(item: JsonSchema, maxItems: number): JsonSchema {
  return { type: 'array', minItems: 1, maxItems, items: item };
}

// Session creation is limited to the fields documented by the Files API.
export const fileLifecycleUploadSessionBodySchema: JsonSchema = objectSchema(
  {
    file_name: fileLifecycleNameSchema,
    file_size: { ...nonNegativeIntegerSchema, maximum: FILES_UPLOAD_MAX_BYTES },
    content_type: fileLifecycleContentTypeSchema,
    with_preview: { type: 'boolean' },
    file_uuid: fileLifecycleUuidSchema,
  },
  ['file_name', 'file_size'],
  false,
  { maxProperties: 5 },
);

export const fileLifecycleUploadInputSchema: JsonSchema = objectSchema(
  {
    source_path: fileLifecycleAbsolutePathSchema,
    name: fileLifecycleNameSchema,
    content_type: fileLifecycleContentTypeSchema,
    with_preview: { type: 'boolean' },
    file_uuid: fileLifecycleUuidSchema,
    max_bytes: { ...nonNegativeIntegerSchema, minimum: 1, maximum: FILES_UPLOAD_MAX_BYTES },
    max_part_size: { ...positiveIntegerSchema, maximum: FILES_UPLOAD_MAX_PART_BYTES },
    max_parts: { ...positiveIntegerSchema, maximum: FILES_UPLOAD_MAX_PARTS },
  },
  ['source_path'],
  false,
);

export const fileLifecycleDeleteItemSchema: JsonSchema = objectSchema(
  { uuid: fileLifecycleUuidSchema },
  ['uuid'],
  false,
  { maxProperties: 1 },
);

export const fileLifecycleDeleteBodySchema = arraySchema(
  fileLifecycleDeleteItemSchema,
  FILES_DELETE_BATCH_MAX,
);

export const fileLifecycleDeleteInputSchema: JsonSchema = objectSchema(
  { body: fileLifecycleDeleteBodySchema },
  ['body'],
  false,
  { maxProperties: 1 },
);

const uploadedFileSchema: JsonSchema = objectSchema(
  {
    uuid: fileLifecycleUuidSchema,
    version_uuid: fileLifecycleUuidSchema,
  },
  ['uuid', 'version_uuid'],
  true,
);

export const filesUploadResponseSchema: JsonSchema = objectSchema(
  {
    file: uploadedFileSchema,
    bytes_uploaded: nonNegativeIntegerSchema,
    parts: positiveIntegerSchema,
  },
  ['file', 'bytes_uploaded', 'parts'],
  false,
  { maxProperties: 3 },
);

// DELETE /v1.0/files succeeds with HTTP 204 and an empty response body.
export const filesDeleteResponseSchema: JsonSchema = false;

export const filesUploadSessionId = canonicalOperationId({
  product: 'amocrm',
  service: 'files',
  method: 'POST',
  path: FILES_SESSIONS_PATH,
});

export const filesDeleteId = canonicalOperationId({
  product: 'amocrm',
  service: 'files',
  method: 'DELETE',
  path: FILES_PATH,
});

export const Files_uploadSession = filesUploadSessionId;
export const Files_delete = filesDeleteId;
export const fileLifecycleUploadSessionId = filesUploadSessionId;
export const fileLifecycleDeleteId = filesDeleteId;

export const filesLifecycleOperationIds = Object.freeze({
  Files_uploadSession: filesUploadSessionId,
  Files_delete: filesDeleteId,
});
export const fileLifecycleOperationIds = filesLifecycleOperationIds;

export type FilesLifecycleOverlayOperation = {
  readonly id: OperationId;
  readonly rawBody: false;
  readonly requestBodySchema?: JsonSchema;
};

export const filesLifecycleOverlayOperations: Readonly<
  Record<string, FilesLifecycleOverlayOperation>
> = Object.freeze({
  [filesUploadSessionId]: {
    id: filesUploadSessionId,
    rawBody: false,
    requestBodySchema: fileLifecycleUploadSessionBodySchema,
  },
  [filesDeleteId]: {
    id: filesDeleteId,
    rawBody: false,
    requestBodySchema: fileLifecycleDeleteBodySchema,
  },
});

export const fileLifecycleOverlayOperations = filesLifecycleOverlayOperations;

export const filesLifecycleOverlayProjection = Object.freeze({
  schema_version: 1 as const,
  source_metadata: {
    sdk_behavior: {
      path: 'https://github.com/amocrm/amocrm-api-php/blob/a0072fec651b84500c6767f98bbab6d1c8df9ce4/src/AmoCRM/EntitiesServices/Files.php',
      revision: 'a0072fec651b84500c6767f98bbab6d1c8df9ce4',
      role: 'official upload-session/chunk continuation and batch-delete protocol',
    },
    upload_semantics: {
      source: 'local-regular-file-under-owner-trusted-root',
      continuation_body: 'raw bytes',
      terminal_identity: ['uuid', 'version_uuid'],
      completion: 'session-then-bounded-parts-following-validated-same-origin-next_url',
      limits: {
        max_part_bytes: FILES_UPLOAD_MAX_PART_BYTES,
        max_transfer_bytes: FILES_UPLOAD_MAX_BYTES,
        max_parts: FILES_UPLOAD_MAX_PARTS,
      },
      url_policy: 'only-the-bound-drive-origin; no-user-supplied-upload-or-continuation-url',
    },
    official_documentation: {
      path: 'specs/overlays/files/official-source-snapshot.json',
      source_id: 'amocrm-ru-files-api',
      content_sha1: '58bc90d82ca2232b983867f7219120029b050d45',
      url: 'https://www.amocrm.ru/developers/content/files/files-api',
    },
    delete_semantics: {
      request: 'root-array-of-uuid-only-items',
      limits: { max_items: FILES_DELETE_BATCH_MAX },
      confirmation: 'required',
      unknown_outcome: 'never-retry-after-dispatch',
    },
  },
  operations: {
    [filesDeleteId]: {
      rawBody: false,
      requestBodySchema: fileLifecycleDeleteBodySchema,
    },
    [filesUploadSessionId]: {
      rawBody: false,
      requestBodySchema: fileLifecycleUploadSessionBodySchema,
    },
  },
});

export const fileLifecycleOverlayProjection = filesLifecycleOverlayProjection;
export const filesLifecycleOverlay = filesLifecycleOverlayProjection;
export const fileLifecycleOverlay = filesLifecycleOverlayProjection;
