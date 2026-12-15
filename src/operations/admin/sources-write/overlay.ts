import { canonicalOperationId, type OperationId } from '../../../contracts/operation.js';
import type { JsonSchema } from '../../../registry/types.js';

export const SOURCES_PATH = '/api/v4/sources';
export const SOURCES_BY_ID_PATH = '/api/v4/sources/{id}';

export const SOURCES_WRITE_BATCH_MAX = 50;
export const SOURCES_BATCH_MAX = SOURCES_WRITE_BATCH_MAX;
export const DEFAULT_SOURCES_BATCH_MAX = SOURCES_WRITE_BATCH_MAX;
export const PROJECT_SOURCES_BATCH_MAX = SOURCES_WRITE_BATCH_MAX;
export const SOURCES_CREATE_BATCH_MAX = SOURCES_WRITE_BATCH_MAX;
export const SOURCES_UPDATE_BATCH_MAX = SOURCES_WRITE_BATCH_MAX;
export const SOURCES_DELETE_BATCH_MAX = SOURCES_WRITE_BATCH_MAX;
export const SOURCES_MAX_TEXT_LENGTH = 4096;
export const SOURCES_MAX_REQUEST_ID_LENGTH = 128;
export const SOURCES_MAX_SERVICE_ITEMS = 250;
export const SOURCES_MAX_OPAQUE_PROPERTIES = 128;
export const SOURCES_MAX_OPAQUE_DEPTH = 8;

const MAX_SAFE_ID = Number.MAX_SAFE_INTEGER;

export const sourcesWritePositiveIdSchema: JsonSchema = {
  type: 'integer',
  format: 'int64',
  minimum: 1,
  maximum: MAX_SAFE_ID,
};

export const sourceWriteNameSchema: JsonSchema = {
  type: 'string',
  minLength: 1,
  maxLength: SOURCES_MAX_TEXT_LENGTH,
};

export const sourceWriteExternalIdSchema: JsonSchema = {
  type: 'string',
  minLength: 1,
  maxLength: SOURCES_MAX_TEXT_LENGTH,
};

export const sourceWriteRequestIdSchema: JsonSchema = {
  type: 'string',
  minLength: 1,
  maxLength: SOURCES_MAX_REQUEST_ID_LENGTH,
};

const sourceWriteNullablePipelineIdSchema: JsonSchema = {
  anyOf: [sourcesWritePositiveIdSchema, { type: 'null' }],
};

const sourceWriteNullableTextSchema: JsonSchema = {
  anyOf: [{ type: 'string', maxLength: SOURCES_MAX_TEXT_LENGTH }, { type: 'null' }],
};

const sourceWriteScalarSchema: JsonSchema = {
  anyOf: [
    { type: 'string', maxLength: SOURCES_MAX_TEXT_LENGTH },
    { type: 'number' },
    { type: 'boolean' },
    { type: 'null' },
  ],
};

function sourceWriteOpaqueValueDefinition(depth: number): JsonSchema {
  if (depth === 0) return sourceWriteScalarSchema;
  const reference: JsonSchema = { $ref: `#/$defs/sourceWriteOpaqueValue${depth - 1}` };
  return {
    anyOf: [
      sourceWriteScalarSchema,
      {
        type: 'array',
        maxItems: SOURCES_MAX_OPAQUE_PROPERTIES,
        items: reference,
      },
      {
        type: 'object',
        maxProperties: SOURCES_MAX_OPAQUE_PROPERTIES,
        propertyNames: { type: 'string', maxLength: SOURCES_MAX_TEXT_LENGTH },
        additionalProperties: reference,
      },
    ],
  };
}

export const sourceWriteOpaqueValueDefinitions: Readonly<Record<string, JsonSchema>> =
  Object.freeze(
    Object.fromEntries(
      Array.from({ length: SOURCES_MAX_OPAQUE_DEPTH + 1 }, (_, depth) => [
        `sourceWriteOpaqueValue${depth}`,
        sourceWriteOpaqueValueDefinition(depth),
      ]),
    ),
  );

export const sourceWriteOpaqueValueSchema: JsonSchema = {
  $ref: `#/$defs/sourceWriteOpaqueValue${SOURCES_MAX_OPAQUE_DEPTH}`,
};

export const sourceWriteServicesObjectSchema: JsonSchema = {
  type: 'object',
  maxProperties: SOURCES_MAX_OPAQUE_PROPERTIES,
  propertyNames: { type: 'string', maxLength: SOURCES_MAX_TEXT_LENGTH },
  additionalProperties: sourceWriteOpaqueValueSchema,
};

export const sourceWriteServicesSchema: JsonSchema = {
  anyOf: [
    {
      type: 'array',
      maxItems: SOURCES_MAX_SERVICE_ITEMS,
      items: sourceWriteServicesObjectSchema,
    },
    {
      type: 'array',
      maxItems: SOURCES_MAX_SERVICE_ITEMS,
      items: { type: 'string', maxLength: SOURCES_MAX_TEXT_LENGTH },
    },
  ],
};

function withOpaqueDefinitions(schema: JsonSchema): JsonSchema {
  if (typeof schema === 'boolean') throw new TypeError('source body schema must be an object');
  return { $defs: sourceWriteOpaqueValueDefinitions, ...schema };
}

function objectSchema(
  properties: Readonly<Record<string, JsonSchema>>,
  required: readonly string[] = [],
  maxProperties?: number,
): JsonSchema {
  return {
    type: 'object',
    properties,
    required,
    additionalProperties: false,
    ...(maxProperties === undefined ? {} : { maxProperties }),
  };
}

export const sourceCreateItemSchema: JsonSchema = objectSchema(
  {
    default: { type: 'boolean' },
    external_id: sourceWriteExternalIdSchema,
    name: sourceWriteNameSchema,
    origin_code: sourceWriteNullableTextSchema,
    pipeline_id: sourceWriteNullablePipelineIdSchema,
    request_id: sourceWriteRequestIdSchema,
    services: sourceWriteServicesSchema,
  },
  ['name', 'external_id'],
  7,
);

export const sourceUpdateItemSchema: JsonSchema = objectSchema(
  {
    default: { type: 'boolean' },
    external_id: sourceWriteExternalIdSchema,
    id: sourcesWritePositiveIdSchema,
    name: sourceWriteNameSchema,
    origin_code: sourceWriteNullableTextSchema,
    pipeline_id: sourceWriteNullablePipelineIdSchema,
    request_id: sourceWriteRequestIdSchema,
    services: sourceWriteServicesSchema,
  },
  ['id'],
  8,
);

export const sourceUpdateByIdBodySchema: JsonSchema = objectSchema(
  {
    default: { type: 'boolean' },
    external_id: sourceWriteExternalIdSchema,
    name: sourceWriteNameSchema,
    origin_code: sourceWriteNullableTextSchema,
    pipeline_id: sourceWriteNullablePipelineIdSchema,
    request_id: sourceWriteRequestIdSchema,
    services: sourceWriteServicesSchema,
  },
  [],
  7,
);

export const sourceDeleteItemSchema: JsonSchema = objectSchema(
  { id: sourcesWritePositiveIdSchema },
  ['id'],
  1,
);

export const sourcesCreateBodySchema = withOpaqueDefinitions({
  type: 'array',
  minItems: 1,
  maxItems: SOURCES_CREATE_BATCH_MAX,
  items: sourceCreateItemSchema,
});
export const sourcesUpdateBodySchema = withOpaqueDefinitions({
  type: 'array',
  minItems: 1,
  maxItems: SOURCES_UPDATE_BATCH_MAX,
  items: sourceUpdateItemSchema,
});
export const sourcesUpdateByIdBodySchema = withOpaqueDefinitions(sourceUpdateByIdBodySchema);
export const sourcesDeleteBodySchema = {
  type: 'array',
  minItems: 1,
  maxItems: SOURCES_DELETE_BATCH_MAX,
  items: sourceDeleteItemSchema,
} as const satisfies JsonSchema;

export const sourceCreateBodySchema = sourcesCreateBodySchema;
export const sourceUpdateBodySchema = sourcesUpdateBodySchema;
export const sourceDeleteBodySchema = sourcesDeleteBodySchema;
export const sourceUpdateByIdRequestBodySchema = sourcesUpdateByIdBodySchema;
export const sourcesCreateRequestBodySchema = sourcesCreateBodySchema;
export const sourcesUpdateRequestBodySchema = sourcesUpdateBodySchema;
export const sourcesDeleteRequestBodySchema = sourcesDeleteBodySchema;

export const sourcesWriteOperationIds = Object.freeze({
  Sources_create: canonicalOperationId({
    product: 'amocrm',
    service: 'crm',
    method: 'POST',
    path: SOURCES_PATH,
  }),
  Sources_update: canonicalOperationId({
    product: 'amocrm',
    service: 'crm',
    method: 'PATCH',
    path: SOURCES_PATH,
  }),
  Sources_updateById: canonicalOperationId({
    product: 'amocrm',
    service: 'crm',
    method: 'PATCH',
    path: SOURCES_BY_ID_PATH,
  }),
  Sources_delete: canonicalOperationId({
    product: 'amocrm',
    service: 'crm',
    method: 'DELETE',
    path: SOURCES_PATH,
  }),
  Sources_deleteById: canonicalOperationId({
    product: 'amocrm',
    service: 'crm',
    method: 'DELETE',
    path: SOURCES_BY_ID_PATH,
  }),
});

export const sourcesMutationOperationIds = sourcesWriteOperationIds;
export const sourceWriteOperationIds = sourcesWriteOperationIds;
export const sourceMutationOperationIds = sourcesWriteOperationIds;
export const sourcesOperationIds = sourcesWriteOperationIds;

export const sourcesCreateId = sourcesWriteOperationIds.Sources_create;
export const sourcesUpdateId = sourcesWriteOperationIds.Sources_update;
export const sourcesUpdateByIdId = sourcesWriteOperationIds.Sources_updateById;
export const sourcesDeleteId = sourcesWriteOperationIds.Sources_delete;
export const sourcesDeleteByIdId = sourcesWriteOperationIds.Sources_deleteById;
export const sourceCreateId = sourcesCreateId;
export const sourceUpdateId = sourcesUpdateId;
export const sourceUpdateByIdId = sourcesUpdateByIdId;
export const sourceDeleteId = sourcesDeleteId;
export const sourceDeleteByIdId = sourcesDeleteByIdId;
export const Sources_create = sourcesCreateId;
export const Sources_update = sourcesUpdateId;
export const Sources_updateById = sourcesUpdateByIdId;
export const Sources_delete = sourcesDeleteId;
export const Sources_deleteById = sourcesDeleteByIdId;

export type SourcesWriteOverlayOperation = {
  readonly id: OperationId;
  readonly rawBody: false;
  readonly requestBodySchema?: JsonSchema;
};
export type SourceWriteOverlayOperation = SourcesWriteOverlayOperation;

export const sourcesWriteOverlayOperations: Readonly<Record<string, SourcesWriteOverlayOperation>> =
  Object.freeze({
    [sourcesCreateId]: {
      id: sourcesCreateId,
      rawBody: false,
      requestBodySchema: sourcesCreateBodySchema,
    },
    [sourcesUpdateId]: {
      id: sourcesUpdateId,
      rawBody: false,
      requestBodySchema: sourcesUpdateBodySchema,
    },
    [sourcesUpdateByIdId]: {
      id: sourcesUpdateByIdId,
      rawBody: false,
      requestBodySchema: sourcesUpdateByIdBodySchema,
    },
    [sourcesDeleteId]: {
      id: sourcesDeleteId,
      rawBody: false,
      requestBodySchema: sourcesDeleteBodySchema,
    },
    [sourcesDeleteByIdId]: {
      id: sourcesDeleteByIdId,
      rawBody: false,
    },
  });

export const sourceWriteOverlayOperations = sourcesWriteOverlayOperations;
export const sourcesMutationOverlayOperations = sourcesWriteOverlayOperations;
export const sourceMutationOverlayOperations = sourcesWriteOverlayOperations;

export const sourcesWriteOverlayProjection = {
  schema_version: 1,
  source_metadata: {
    route_schema: {
      path: 'https://github.com/Hexlet/amocrm-api/blob/5a24b11242c66c5b64e4a0d1c107a45ee9dfbab3/tsp-output/schema/openapi.yaml',
      revision: '5a24b11242c66c5b64e4a0d1c107a45ee9dfbab3',
      role: 'exact source mutation routes, methods, operation-ids, request and response extract',
    },
    model_schema: {
      path: 'https://github.com/Hexlet/amocrm-api/blob/5a24b11242c66c5b64e4a0d1c107a45ee9dfbab3/sections/sources.tsp',
      role: 'source mutation fields and response models; website buttons are a separate interface',
    },
    corroboration: {
      path: 'https://github.com/amocrm/amocrm-api-php/blob/a0072fec651b84500c6767f98bbab6d1c8df9ce4/src/AmoCRM/EntitiesServices/Sources.php',
      revision: 'a0072fec651b84500c6767f98bbab6d1c8df9ce4',
      role: 'Russian SDK source add, update and delete route corroboration',
    },
    request_behavior: {
      create_route: SOURCES_PATH,
      create_method: 'POST',
      create_root: 'array',
      create_max_batch_items: SOURCES_CREATE_BATCH_MAX,
      create_required_item_fields: ['name', 'external_id'],
      create_optional_item_fields: [
        'pipeline_id',
        'default',
        'origin_code',
        'services',
        'request_id',
      ],
      update_route: SOURCES_PATH,
      update_method: 'PATCH',
      update_root: 'array',
      update_max_batch_items: SOURCES_UPDATE_BATCH_MAX,
      update_required_item_fields: ['id'],
      update_optional_item_fields: [
        'name',
        'pipeline_id',
        'external_id',
        'default',
        'origin_code',
        'services',
        'request_id',
      ],
      update_by_id_route: SOURCES_BY_ID_PATH,
      update_by_id_method: 'PATCH',
      update_by_id_body: 'object',
      update_by_id_optional_fields: [
        'name',
        'pipeline_id',
        'external_id',
        'default',
        'origin_code',
        'services',
        'request_id',
      ],
      delete_route: SOURCES_PATH,
      delete_method: 'DELETE',
      delete_root: 'array',
      delete_max_batch_items: SOURCES_DELETE_BATCH_MAX,
      delete_required_item_fields: ['id'],
      delete_by_id_route: SOURCES_BY_ID_PATH,
      delete_by_id_method: 'DELETE',
      delete_by_id_body: 'none',
      services: 'bounded source-opaque JSON-safe object-or-string array',
    },
    response_behavior: {
      documented_success_status: 200,
      documented_media_type: 'application/json',
      create_response_schema: 'SourceCreateResponse',
      update_response_schema: 'SourceUpdateResponse',
      delete_response_schema: 'EmptyResponse',
      required_identity: 'id',
      services_max_items: SOURCES_MAX_SERVICE_ITEMS,
      opaque_max_properties: SOURCES_MAX_OPAQUE_PROPERTIES,
      opaque_max_depth: SOURCES_MAX_OPAQUE_DEPTH,
      additive_hal: true,
      bounded_projection: true,
    },
    correlation: {
      create_request_id: 'optional-and-generated-when-absent',
      create_response: 'request-id-set; order-independent',
      update_request_id: 'optional-and-generated-when-absent',
      update_response: 'id-and-request-id-pair-set; order-independent',
      update_by_id_target: 'path-id-and-response-id',
      delete_target: 'request-body-id-set; no response readback',
      delete_by_id_target: 'path-id',
    },
    risk: {
      create: {
        effect: 'create-or-action',
        level: 'high',
        reversible: true,
        blast_radius: 'account',
        external_effect: 'account-configuration-change',
        confirmation: 'required',
      },
      update: {
        effect: 'update',
        level: 'high',
        reversible: true,
        blast_radius: 'account',
        external_effect: 'account-configuration-change',
        confirmation: 'required',
      },
      update_by_id: {
        effect: 'update',
        level: 'high',
        reversible: true,
        blast_radius: 'account',
        external_effect: 'account-configuration-change',
        confirmation: 'required',
      },
      delete: {
        effect: 'delete-or-unlink',
        level: 'high',
        reversible: false,
        blast_radius: 'account',
        external_effect: 'account-configuration-change',
        confirmation: 'required',
      },
      delete_by_id: {
        effect: 'delete-or-unlink',
        level: 'high',
        reversible: false,
        blast_radius: 'account',
        external_effect: 'account-configuration-change',
        confirmation: 'required',
      },
    },
    mutation_safety: {
      retry: 'never',
      dispatch_failure: 'unknown-outcome',
      ambiguous_statuses: [408, '5xx'],
      invalid_success: 'unknown-outcome',
      reconciliation: 'required-before-retry-or-cleanup',
    },
    authorization: {
      forbidden_status: 403,
      mapping: 'AUTHENTICATION_ERROR',
      reason: 'upstream-rights',
    },
    composition: {
      consumer: 'operation registry',
      registry: 'composeSourcesWriteRegistry',
      handlers: 'createSourcesWriteWorkflowHandlers',
      extractor: 'sourcesWriteMutationFieldExtractors',
      runtime: 'runtime-composition',
    },
  },
  operations: {
    [sourcesCreateId]: {
      rawBody: false,
      requestBodySchema: sourcesCreateBodySchema,
    },
    [sourcesUpdateId]: {
      rawBody: false,
      requestBodySchema: sourcesUpdateBodySchema,
    },
    [sourcesUpdateByIdId]: {
      rawBody: false,
      requestBodySchema: sourcesUpdateByIdBodySchema,
    },
    [sourcesDeleteId]: {
      rawBody: false,
      requestBodySchema: sourcesDeleteBodySchema,
    },
    [sourcesDeleteByIdId]: {
      rawBody: false,
    },
  },
} as const;

export const sourceWriteOverlayProjection = sourcesWriteOverlayProjection;
export const sourcesMutationOverlayProjection = sourcesWriteOverlayProjection;
export const sourceMutationOverlayProjection = sourcesWriteOverlayProjection;
export const sourcesOverlayProjection = sourcesWriteOverlayProjection;

export const sourcesWriteOverlay = Object.freeze({
  schemaVersion: 1 as const,
  source: 'specs/overlays/admin/sources-write/operations.json',
  operations: sourcesWriteOverlayOperations,
});
export const sourceWriteOverlay = sourcesWriteOverlay;
export const sourcesMutationOverlay = sourcesWriteOverlay;
export const sourceMutationOverlay = sourcesWriteOverlay;
export const sourcesOverlay = sourcesWriteOverlay;
