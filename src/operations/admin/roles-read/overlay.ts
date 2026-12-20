import { canonicalOperationId, type OperationId } from '../../../contracts/operation.js';
import type { JsonSchema } from '../../../registry/types.js';

export const rolesReadOperationIds = Object.freeze({
  Roles_list: canonicalOperationId({
    product: 'amocrm',
    service: 'crm',
    method: 'GET',
    path: '/api/v4/roles',
  }),
  Roles_getById: canonicalOperationId({
    product: 'amocrm',
    service: 'crm',
    method: 'GET',
    path: '/api/v4/roles/{id}',
  }),
});

export const rolesListId = rolesReadOperationIds.Roles_list;
export const rolesGetByIdId = rolesReadOperationIds.Roles_getById;

export type RolesReadOverlayOperation = {
  readonly id: OperationId;
  readonly rawBody: false;
  readonly requestBodySchema?: JsonSchema;
};

export const rolesReadOverlayOperations: Readonly<Record<string, RolesReadOverlayOperation>> =
  Object.freeze({
    [rolesListId]: { id: rolesListId, rawBody: false },
    [rolesGetByIdId]: { id: rolesGetByIdId, rawBody: false },
  });

export const rolesReadOverlayProjection = {
  schema_version: 1,
  source_metadata: {
    route_schema: {
      path: 'https://github.com/Hexlet/amocrm-api/blob/5a24b11242c66c5b64e4a0d1c107a45ee9dfbab3/tsp-output/schema/openapi.yaml',
      revision: '5a24b11242c66c5b64e4a0d1c107a45ee9dfbab3',
      role: 'exact roles read route, method, operation-id, request and response extract',
    },
    query_behavior: {
      list_parameters: ['limit', 'page', 'with'],
      get_parameters: ['with'],
      filter: 'not-evidenced',
      pagination: 'limit-and-page',
    },
    response_behavior: {
      required_identity: 'id',
      rights_projection: 'source-opaque-bounded-json-safe-map',
      rights_max_properties: 128,
      rights_max_depth: 8,
      embedded_relations: ['users'],

      additive_hal: true,
      bounded_projection: true,
    },
    authorization: {
      mechanism: 'long-lived-token',
      forbidden_status: 403,
      mapping: 'AUTHENTICATION_ERROR',
      reason: 'upstream-rights',
    },
    composition: {
      consumer: 'operation registry',
      registry: 'composeRolesReadRegistry',
      handlers: 'createRolesReadWorkflowHandlers',
      runtime: 'runtime-composition',
    },
  },
  operations: {
    [rolesListId]: { rawBody: false },
    [rolesGetByIdId]: { rawBody: false },
  },
} as const;

export const roleOverlay = Object.freeze({
  schemaVersion: 1 as const,
  source: 'specs/overlays/admin/roles-read/operations.json',
  operations: rolesReadOverlayOperations,
});
