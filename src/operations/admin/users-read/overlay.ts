import { canonicalOperationId, type OperationId } from '../../../contracts/operation.js';
import type { JsonSchema } from '../../../registry/types.js';

export const usersReadOperationIds = Object.freeze({
  Users_list: canonicalOperationId({
    product: 'amocrm',
    service: 'crm',
    method: 'GET',
    path: '/api/v4/users',
  }),
  Users_getById: canonicalOperationId({
    product: 'amocrm',
    service: 'crm',
    method: 'GET',
    path: '/api/v4/users/{id}',
  }),
});

export const usersListId = usersReadOperationIds.Users_list;
export const usersGetByIdId = usersReadOperationIds.Users_getById;
export const userListId = usersListId;
export const userGetByIdId = usersGetByIdId;
export const Users_list = usersListId;
export const Users_getById = usersGetByIdId;

export const userOperationIds = usersReadOperationIds;
export const usersOperationIds = usersReadOperationIds;
export const usersReadOperationIdsMap = usersReadOperationIds;

export type UsersReadOverlayOperation = {
  readonly id: OperationId;
  readonly rawBody: false;
  readonly requestBodySchema?: JsonSchema;
};

export const usersReadOverlayOperations: Readonly<Record<string, UsersReadOverlayOperation>> =
  Object.freeze({
    [usersListId]: { id: usersListId, rawBody: false },
    [usersGetByIdId]: { id: usersGetByIdId, rawBody: false },
  });

export const usersReadOverlayProjection = {
  schema_version: 1,
  source_metadata: {
    route_schema: {
      path: 'https://github.com/Hexlet/amocrm-api/blob/5a24b11242c66c5b64e4a0d1c107a45ee9dfbab3/tsp-output/schema/openapi.yaml',
      revision: '5a24b11242c66c5b64e4a0d1c107a45ee9dfbab3',
      role: 'exact users read route, method, operation-id, request and response extract',
    },
    query_behavior: {
      list_parameters: ['limit', 'page', 'with'],
      get_parameters: ['with'],
      filter: 'not-evidenced',
      pagination: 'limit-and-page',
    },
    response_behavior: {
      required_identity: 'id',
      rights_fields: [
        'catalog_access',
        'companies',
        'contacts',
        'group_id',
        'is_active',
        'is_admin',
        'is_free',
        'leads',
        'mail_access',
        'role_id',
        'status_rights',
        'tasks',
      ],
      embedded_relations: ['groups', 'roles'],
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
      registry: 'composeUsersReadRegistry',
      handlers: 'createUsersReadWorkflowHandlers',
    },
  },
  operations: {
    [usersListId]: { rawBody: false },
    [usersGetByIdId]: { rawBody: false },
  },
} as const;

export const userReadOverlayProjection = usersReadOverlayProjection;
export const userOverlayProjection = usersReadOverlayProjection;
export const usersOverlayProjection = usersReadOverlayProjection;
export const usersReadOverlayOperationIds = usersReadOperationIds;
export const userOverlayOperationIds = usersReadOperationIds;
export const userOverlayOperations = usersReadOverlayOperations;
export const userOverlay = Object.freeze({
  schemaVersion: 1 as const,
  source: 'specs/overlays/admin/users-read/operations.json',
  operations: usersReadOverlayOperations,
});
export const usersReadOverlay = userOverlay;
export const usersOverlay = userOverlay;
