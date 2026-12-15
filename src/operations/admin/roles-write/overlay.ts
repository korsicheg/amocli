import { canonicalOperationId, type OperationId } from '../../../contracts/operation.js';
import type { JsonSchema } from '../../../registry/types.js';

export const ROLES_WRITE_BATCH_MAX = 50;
export const ROLES_BATCH_MAX = ROLES_WRITE_BATCH_MAX;
export const DEFAULT_ROLES_BATCH_MAX = ROLES_WRITE_BATCH_MAX;
export const PROJECT_ROLES_BATCH_MAX = ROLES_WRITE_BATCH_MAX;
export const ROLES_CREATE_BATCH_MAX = ROLES_WRITE_BATCH_MAX;
export const ROLES_MAX_BATCH_SIZE = ROLES_WRITE_BATCH_MAX;
export const ROLES_MAX_TEXT_LENGTH = 4096;
export const ROLES_MAX_REQUEST_ID_LENGTH = 128;
export const ROLES_MAX_RIGHTS_PROPERTIES = 128;
export const ROLES_MAX_RIGHTS_DEPTH = 8;

const scalarRightsValueSchema: JsonSchema = {
  anyOf: [
    { type: 'string', maxLength: ROLES_MAX_TEXT_LENGTH },
    { type: 'number' },
    { type: 'boolean' },
    { type: 'null' },
  ],
};

function boundedRightsValueDefinition(depth: number): JsonSchema {
  if (depth === 0) return scalarRightsValueSchema;
  const reference: JsonSchema = { $ref: `#/$defs/rightsValue${depth - 1}` };
  return {
    anyOf: [
      scalarRightsValueSchema,
      {
        type: 'array',
        maxItems: ROLES_MAX_RIGHTS_PROPERTIES,
        items: reference,
      },
      {
        type: 'object',
        maxProperties: ROLES_MAX_RIGHTS_PROPERTIES,
        propertyNames: { type: 'string', maxLength: ROLES_MAX_TEXT_LENGTH },
        additionalProperties: reference,
      },
    ],
  };
}

export const rolesWriteRightsDefinitions: Readonly<Record<string, JsonSchema>> = Object.freeze(
  Object.fromEntries(
    Array.from({ length: ROLES_MAX_RIGHTS_DEPTH + 1 }, (_, depth) => [
      `rightsValue${depth}`,
      boundedRightsValueDefinition(depth),
    ]),
  ),
);

function rightsMapSchema(withDefinitions: boolean): JsonSchema {
  return {
    ...(withDefinitions ? { $defs: rolesWriteRightsDefinitions } : {}),
    type: 'object',
    maxProperties: ROLES_MAX_RIGHTS_PROPERTIES,
    propertyNames: { type: 'string', maxLength: ROLES_MAX_TEXT_LENGTH },
    additionalProperties: { $ref: '#/$defs/rightsValue8' },
  };
}

export const rolesWriteRightsSchema = rightsMapSchema(true);
export const rolesWriteRightsPropertySchema = rightsMapSchema(false);
export const roleWriteRightsSchema = rolesWriteRightsSchema;
export const roleRightsSchema = rolesWriteRightsSchema;

const textSchema: JsonSchema = {
  type: 'string',
  maxLength: ROLES_MAX_TEXT_LENGTH,
};

const requestIdSchema: JsonSchema = {
  type: 'string',
  minLength: 1,
  maxLength: ROLES_MAX_REQUEST_ID_LENGTH,
};

const nullableRightsSchema: JsonSchema = {
  anyOf: [rolesWriteRightsPropertySchema, { type: 'null' }],
};

export const roleCreateNameSchema = textSchema;
export const roleCreateRequestIdSchema = requestIdSchema;
export const roleUpdateNameSchema = textSchema;
export const roleUpdateRequestIdSchema = requestIdSchema;

const roleCreateItemSchema: JsonSchema = {
  type: 'object',
  properties: {
    name: textSchema,
    request_id: requestIdSchema,
    rights: rolesWriteRightsPropertySchema,
  },
  required: ['name'],
  additionalProperties: false,
  maxProperties: 3,
};

const roleUpdateByIdBodySchemaDefinition: JsonSchema = {
  type: 'object',
  properties: {
    name: textSchema,
    request_id: requestIdSchema,
    rights: nullableRightsSchema,
  },
  required: [],
  additionalProperties: false,
  maxProperties: 3,
};

function withRightsDefinitions(schema: JsonSchema): JsonSchema {
  if (typeof schema === 'boolean') throw new TypeError('role body schema must be an object');
  return { $defs: rolesWriteRightsDefinitions, ...schema };
}

export const rolesCreateBodySchema: JsonSchema = withRightsDefinitions({
  type: 'array',
  minItems: 1,
  maxItems: ROLES_WRITE_BATCH_MAX,
  items: roleCreateItemSchema,
});
export const roleCreateBodySchema = rolesCreateBodySchema;
export const rolesCreateRequestBodySchema = rolesCreateBodySchema;
export const rolesUpdateByIdBodySchema = withRightsDefinitions(roleUpdateByIdBodySchemaDefinition);
export const roleUpdateByIdBodySchema = rolesUpdateByIdBodySchema;
export const rolesUpdateByIdRequestBodySchema = rolesUpdateByIdBodySchema;

export const rolesWriteOperationIds = Object.freeze({
  Roles_create: canonicalOperationId({
    product: 'amocrm',
    service: 'crm',
    method: 'POST',
    path: '/api/v4/roles',
  }),
  Roles_updateById: canonicalOperationId({
    product: 'amocrm',
    service: 'crm',
    method: 'PATCH',
    path: '/api/v4/roles/{id}',
  }),
  Roles_deleteById: canonicalOperationId({
    product: 'amocrm',
    service: 'crm',
    method: 'DELETE',
    path: '/api/v4/roles/{id}',
  }),
});

export const rolesMutationOperationIds = rolesWriteOperationIds;
export const rolesOperationIds = rolesWriteOperationIds;
export const roleOperationIds = rolesWriteOperationIds;

export const rolesCreateId = rolesWriteOperationIds.Roles_create;
export const rolesUpdateByIdId = rolesWriteOperationIds.Roles_updateById;
export const rolesDeleteByIdId = rolesWriteOperationIds.Roles_deleteById;
export const roleCreateId = rolesCreateId;
export const roleUpdateByIdId = rolesUpdateByIdId;
export const roleDeleteByIdId = rolesDeleteByIdId;
export const Roles_create = rolesCreateId;
export const Roles_updateById = rolesUpdateByIdId;
export const Roles_deleteById = rolesDeleteByIdId;

export type RolesWriteOverlayOperation = {
  readonly id: OperationId;
  readonly rawBody: false;
  readonly requestBodySchema?: JsonSchema;
};
export type RoleWriteOverlayOperation = RolesWriteOverlayOperation;

export const rolesWriteOverlayOperations: Readonly<Record<string, RolesWriteOverlayOperation>> =
  Object.freeze({
    [rolesCreateId]: {
      id: rolesCreateId,
      rawBody: false,
      requestBodySchema: rolesCreateBodySchema,
    },
    [rolesUpdateByIdId]: {
      id: rolesUpdateByIdId,
      rawBody: false,
      requestBodySchema: rolesUpdateByIdBodySchema,
    },
    [rolesDeleteByIdId]: {
      id: rolesDeleteByIdId,
      rawBody: false,
    },
  });

export const roleWriteOverlayOperations = rolesWriteOverlayOperations;
export const rolesMutationOverlayOperations = rolesWriteOverlayOperations;

export const rolesWriteOverlayProjection = {
  schema_version: 1,
  source_metadata: {
    route_schema: {
      path: 'https://github.com/Hexlet/amocrm-api/blob/5a24b11242c66c5b64e4a0d1c107a45ee9dfbab3/tsp-output/schema/openapi.yaml',
      revision: '5a24b11242c66c5b64e4a0d1c107a45ee9dfbab3',
      role: 'exact role mutation routes, methods, operation-ids, request and response extract',
    },
    request_behavior: {
      create_route: '/api/v4/roles',
      create_method: 'POST',
      create_root: 'array',
      create_max_batch_items: ROLES_WRITE_BATCH_MAX,
      create_required_item_fields: ['name'],
      create_optional_item_fields: ['request_id', 'rights'],
      update_by_id_route: '/api/v4/roles/{id}',
      update_by_id_method: 'PATCH',
      update_by_id_body: 'object',
      update_by_id_optional_fields: ['name', 'request_id', 'rights'],
      delete_by_id_route: '/api/v4/roles/{id}',
      delete_by_id_method: 'DELETE',
      delete_by_id_response_status: 200,
      delete_by_id_response_media_type: 'application/json',
      delete_by_id_response_schema: 'EmptyResponse',
      rights: 'source-opaque-bounded-json-safe-map',
      correlation_field: 'request_id',
    },
    response_behavior: {
      create_response_shape: 'collection',
      update_by_id_response_shape: 'entity',
      delete_by_id_response_status: 200,
      required_identity: 'id',
      rights_projection: 'source-opaque-bounded-json-safe-map',
      rights_max_properties: ROLES_MAX_RIGHTS_PROPERTIES,
      rights_max_depth: ROLES_MAX_RIGHTS_DEPTH,
      embedded_relations: ['users'],
      additive_hal: true,
      bounded_projection: true,
    },
    correlation: {
      create_request_id: 'optional-and-positional-when-absent',
      create_response: 'request-id-order',
      update_by_id_target: 'path-id-and-response-id',
      delete_by_id_target: 'path-id',
    },
    risk: {
      effect: 'privilege-changing-account-configuration',
      level: 'high',
      confirmation: 'required',
      blast_radius: 'account',
      external_effect: 'account-configuration-change',
      reversible: 'create-and-update-only',
    },
    mutation_safety: {
      retry: 'never',
      dispatch_failure: 'unknown-outcome',
      reconciliation: 'required-before-retry-or-cleanup',
    },
    authorization: {
      forbidden_status: 403,
      mapping: 'AUTHENTICATION_ERROR',
      reason: 'upstream-rights',
    },
    composition: {
      consumer: 'operation registry',
      registry: 'composeRolesWriteRegistry',
      handlers: 'createRolesWriteWorkflowHandlers',
      extractor: 'rolesWriteMutationFieldExtractors',
      runtime: 'runtime-composition',
    },
  },
  operations: {
    [rolesCreateId]: {
      rawBody: false,
      requestBodySchema: rolesCreateBodySchema,
    },
    [rolesUpdateByIdId]: {
      rawBody: false,
      requestBodySchema: rolesUpdateByIdBodySchema,
    },
    [rolesDeleteByIdId]: {
      rawBody: false,
    },
  },
} as const;

export const roleWriteOverlayProjection = rolesWriteOverlayProjection;
export const rolesMutationOverlayProjection = rolesWriteOverlayProjection;
export const roleMutationOverlayProjection = rolesWriteOverlayProjection;
export const rolesOverlayProjection = rolesWriteOverlayProjection;

export const rolesWriteOverlay = Object.freeze({
  schemaVersion: 1 as const,
  source: 'specs/overlays/admin/roles-write/operations.json',
  operations: rolesWriteOverlayOperations,
});
export const roleWriteOverlay = rolesWriteOverlay;
export const rolesMutationOverlay = rolesWriteOverlay;
export const roleOverlay = rolesWriteOverlay;
