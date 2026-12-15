import { canonicalOperationId, type OperationId } from '../../../contracts/operation.js';
import type { JsonSchema } from '../../../registry/types.js';

export const SOURCES_PATH = '/api/v4/sources';

export const sourcesReadOperationIds = Object.freeze({
  Sources_list: canonicalOperationId({
    product: 'amocrm',
    service: 'crm',
    method: 'GET',
    path: SOURCES_PATH,
  }),
  Sources_getById: canonicalOperationId({
    product: 'amocrm',
    service: 'crm',
    method: 'GET',
    path: '/api/v4/sources/{id}',
  }),
});

export const sourcesListId = sourcesReadOperationIds.Sources_list;
export const sourcesGetByIdId = sourcesReadOperationIds.Sources_getById;
export const sourceListId = sourcesListId;
export const sourceGetByIdId = sourcesGetByIdId;
export const Sources_list = sourcesListId;
export const Sources_getById = sourcesGetByIdId;

export const sourceOperationIds = sourcesReadOperationIds;
export const sourcesOperationIds = sourcesReadOperationIds;
export const sourcesReadOperationIdsMap = sourcesReadOperationIds;
export const sourceReadOperationIds = sourcesReadOperationIds;

export type SourcesReadOverlayOperation = {
  readonly id: OperationId;
  readonly rawBody: false;
  readonly requestBodySchema?: JsonSchema;
};

export const sourcesReadOverlayOperations: Readonly<Record<string, SourcesReadOverlayOperation>> =
  Object.freeze({
    [sourcesListId]: { id: sourcesListId, rawBody: false },
    [sourcesGetByIdId]: { id: sourcesGetByIdId, rawBody: false },
  });

export const sourcesReadOverlayProjection = {
  schema_version: 1,
  source_metadata: {
    route_schema: {
      path: 'https://github.com/Hexlet/amocrm-api/blob/5a24b11242c66c5b64e4a0d1c107a45ee9dfbab3/tsp-output/schema/openapi.yaml',
      revision: '5a24b11242c66c5b64e4a0d1c107a45ee9dfbab3',
      role: 'exact source read route, method, operation-id, request and response extract',
    },
    model_schema: {
      path: 'https://github.com/Hexlet/amocrm-api/blob/5a24b11242c66c5b64e4a0d1c107a45ee9dfbab3/sections/sources.tsp',
      role: 'source and source-list response model extract; website buttons are a separate interface',
    },
    corroboration: {
      path: 'https://github.com/amocrm/amocrm-api-php/blob/a0072fec651b84500c6767f98bbab6d1c8df9ce4/src/AmoCRM/EntitiesServices/Sources.php',
      revision: 'a0072fec651b84500c6767f98bbab6d1c8df9ce4',
      role: 'Russian SDK source lookup and external-id filter corroboration',
    },
    query_behavior: {
      list_parameters: ['filter'],
      get_parameters: [],
      filter: 'external_id only',
      filter_serialization: 'deep-object with repeated bracketed array values',
      pagination: 'not-evidenced',
    },
    response_behavior: {
      required_identity: 'id',
      identifier_fields: ['id', 'external_id', 'origin_code'],
      source_fields: [
        'id',
        'name',
        'pipeline_id',
        'external_id',
        'default',
        'origin_code',
        'services',
      ],
      services_projection: 'source-opaque-bounded-json-safe-array',
      services_max_items: 250,
      opaque_max_properties: 128,
      opaque_max_depth: 8,
      additive_hal: true,
      bounded_projection: true,
    },
    pagination: {
      request: 'not-evidenced',
      response: '_total_items only; page fields not evidenced',
    },
    website_buttons: {
      separate_interface: true,
      route: '/api/v4/website_buttons',
      owner: 'website buttons',
    },
    authorization: {
      mechanism: 'long-lived-token',
      forbidden_status: 403,
      mapping: 'AUTHENTICATION_ERROR',
      reason: 'upstream-rights',
    },
    errors: {
      validation_statuses: [400, 422],
      authentication_statuses: [401, 403],
      feature_status: 402,
      safe_retry_statuses: [408, 429, 500, 502, 503, 504],
      retry: 'safe reads only',
    },
    composition: {
      consumer: 'operation registry',
      registry: 'composeSourcesReadRegistry',
      handlers: 'createSourcesReadWorkflowHandlers',
      runtime: 'runtime-composition',
    },
  },
  operations: {
    [sourcesListId]: { rawBody: false },
    [sourcesGetByIdId]: { rawBody: false },
  },
} as const;

export const sourceReadOverlayProjection = sourcesReadOverlayProjection;
export const sourceOverlayProjection = sourcesReadOverlayProjection;
export const sourcesOverlayProjection = sourcesReadOverlayProjection;
export const sourcesReadOverlayOperationIds = sourcesReadOperationIds;
export const sourceReadOverlayOperationIds = sourcesReadOperationIds;
export const sourceOverlayOperationIds = sourcesReadOperationIds;
export const sourceReadOverlayOperations = sourcesReadOverlayOperations;
export const sourceOverlayOperations = sourcesReadOverlayOperations;
export const sourcesOverlayOperations = sourcesReadOverlayOperations;
export const sourceOverlay = Object.freeze({
  schemaVersion: 1 as const,
  source: 'specs/overlays/admin/sources-read/operations.json',
  operations: sourcesReadOverlayOperations,
});
export const sourceReadOverlay = sourceOverlay;
export const sourcesReadOverlay = sourceOverlay;
export const sourcesOverlay = sourceOverlay;
