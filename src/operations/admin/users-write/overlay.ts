import { canonicalOperationId, type OperationId } from '../../../contracts/operation.js';
import type { JsonSchema } from '../../../registry/types.js';

export const USERS_CREATE_PATH = '/api/v4/users';
export const USERS_CREATE_BATCH_MAX = 10;
export const USERS_BATCH_MAX = USERS_CREATE_BATCH_MAX;
export const DEFAULT_USERS_BATCH_MAX = USERS_CREATE_BATCH_MAX;
export const PROJECT_USERS_BATCH_MAX = USERS_CREATE_BATCH_MAX;
export const USERS_CREATE_MAX_BATCH_SIZE = USERS_CREATE_BATCH_MAX;
export const USERS_CREATE_NAME_MAX_LENGTH = 50;
export const USERS_CREATE_PASSWORD_MIN_LENGTH = 6;
export const USERS_CREATE_MAX_REQUEST_ID_LENGTH = 128;
export const USERS_CREATE_MAX_RIGHTS_PROPERTIES = 128;
export const USERS_CREATE_MAX_TEXT_LENGTH = 4096;
const passwordMinimum = USERS_CREATE_PASSWORD_MIN_LENGTH;

export const USERS_CREATE_NAME_PATTERN = '^(?! *$)(?!.*(?:https?://|www\\.))[\\p{L}\\p{N} .@_-]+$';
export const USERS_CREATE_PASSWORD_PATTERN = '^(?=.*[a-z])(?=.*[A-Z])(?=.*[0-9])[\\s\\S]+$';

export const USERS_CREATE_LANG_VALUES = Object.freeze(['en', 'ru', 'es'] as const);
export const USERS_CREATE_LANGUAGES = USERS_CREATE_LANG_VALUES;

export const USERS_CREATE_RIGHTS_ACTION_VALUES = Object.freeze(['A', 'G', 'M', 'D'] as const);
export const USERS_CREATE_RIGHTS_ADD_VALUES = Object.freeze(['A', 'D'] as const);
export const USERS_CREATE_RIGHTS_STATUS_VALUES = Object.freeze(['A', 'D'] as const);
export const USERS_CREATE_RIGHT_ACTION_VALUES = USERS_CREATE_RIGHTS_ACTION_VALUES;
export const USERS_CREATE_RIGHTS_PERMISSIONS = USERS_CREATE_RIGHTS_ACTION_VALUES;

export const USERS_CREATE_ENTITY_RIGHT_ACTIONS = Object.freeze([
  'view',
  'edit',
  'add',
  'delete',
  'export',
] as const);
export const USERS_CREATE_TASK_RIGHT_ACTIONS = Object.freeze(['edit', 'delete'] as const);
export const USERS_CREATE_STATUS_RIGHT_ACTIONS = Object.freeze([
  'view',
  'edit',
  'delete',
  'export',
] as const);

const positiveIdSchema: JsonSchema = {
  type: 'integer',
  format: 'int64',
  minimum: 1,
  maximum: Number.MAX_SAFE_INTEGER,
};

const nullableIdSchema: JsonSchema = {
  anyOf: [positiveIdSchema, { type: 'null' }],
};

export const usersCreateEmailSchema: JsonSchema = {
  type: 'string',
  minLength: 1,
  maxLength: USERS_CREATE_MAX_TEXT_LENGTH,
};

export const usersCreateNameSchema: JsonSchema = {
  type: 'string',
  minLength: 1,
  maxLength: USERS_CREATE_NAME_MAX_LENGTH,
  pattern: USERS_CREATE_NAME_PATTERN,
};

const passwordSchema: JsonSchema = {
  type: 'string',
  minLength: passwordMinimum,
  pattern: USERS_CREATE_PASSWORD_PATTERN,
};
export const usersCreatePasswordSchema = passwordSchema;

export const usersCreateLangSchema: JsonSchema = {
  type: 'string',
  enum: [...USERS_CREATE_LANG_VALUES],
};

export const usersCreateRequestIdSchema: JsonSchema = {
  type: 'string',
  minLength: 1,
  maxLength: USERS_CREATE_MAX_REQUEST_ID_LENGTH,
};

const addPermissionSchema: JsonSchema = {
  type: 'string',
  enum: [...USERS_CREATE_RIGHTS_ADD_VALUES],
};

function actionRightsSchema(
  actions: readonly string[],
  permissionSchemas: Readonly<Record<string, JsonSchema>>,
  values: readonly string[] = USERS_CREATE_RIGHTS_ACTION_VALUES,
): JsonSchema {
  const defaultPermissionSchema = {
    type: 'string',
    enum: [...values],
  } as JsonSchema;
  return {
    type: 'object',
    properties: Object.fromEntries(
      actions.map((action) => [action, permissionSchemas[action] ?? defaultPermissionSchema]),
    ),
    required: [],
    additionalProperties: false,
    maxProperties: actions.length,
  };
}

export const usersCreateLeadsRightsSchema = actionRightsSchema(USERS_CREATE_ENTITY_RIGHT_ACTIONS, {
  add: addPermissionSchema,
});
export const usersCreateContactsRightsSchema = actionRightsSchema(
  USERS_CREATE_ENTITY_RIGHT_ACTIONS,
  { add: addPermissionSchema },
);
export const usersCreateCompaniesRightsSchema = actionRightsSchema(
  USERS_CREATE_ENTITY_RIGHT_ACTIONS,
  { add: addPermissionSchema },
);
export const usersCreateTasksRightsSchema = actionRightsSchema(USERS_CREATE_TASK_RIGHT_ACTIONS, {});
export const usersCreateStatusRightsValuesSchema = actionRightsSchema(
  USERS_CREATE_STATUS_RIGHT_ACTIONS,
  {},
  USERS_CREATE_RIGHTS_STATUS_VALUES,
);

export const usersCreateStatusRightSchema: JsonSchema = {
  type: 'object',
  properties: {
    entity_type: { type: 'string', const: 'leads' },
    pipeline_id: positiveIdSchema,
    rights: usersCreateStatusRightsValuesSchema,
    status_id: positiveIdSchema,
  },
  required: ['entity_type', 'pipeline_id', 'status_id', 'rights'],
  additionalProperties: false,
  maxProperties: 4,
};

const granularRightNames = ['leads', 'contacts', 'companies', 'tasks'] as const;
const roleIgnoredRightNames = [
  'leads',
  'contacts',
  'companies',
  'tasks',
  'status_rights',
  'mail_access',
  'catalog_access',
] as const;
const freeIgnoredRightNames = [...roleIgnoredRightNames, 'role_id', 'group_id'] as const;

function forbiddenProperties(names: readonly string[]): { readonly not: JsonSchema } {
  return { not: { anyOf: names.map((name) => ({ required: [name] })) } };
}

const freeRightsVariant: JsonSchema = {
  required: ['is_free'],
  properties: { is_free: { const: true } },
  ...forbiddenProperties(freeIgnoredRightNames),
};

const roleRightsVariant: JsonSchema = {
  required: ['role_id'],
  properties: { role_id: positiveIdSchema },
  not: {
    anyOf: [
      ...roleIgnoredRightNames.map((name) => ({ required: [name] })),
      {
        properties: { is_free: { const: true } },
        required: ['is_free'],
      },
    ],
  },
};

const granularRightsVariant: JsonSchema = {
  required: [...granularRightNames],
  not: {
    anyOf: [
      {
        properties: { is_free: { const: true } },
        required: ['is_free'],
      },
      {
        properties: { role_id: positiveIdSchema },
        required: ['role_id'],
      },
    ],
  },
};
export const usersCreateRightsSchema: JsonSchema = {
  type: 'object',
  properties: {
    catalog_access: { type: 'boolean' },
    companies: usersCreateCompaniesRightsSchema,
    contacts: usersCreateContactsRightsSchema,
    group_id: nullableIdSchema,
    is_active: { type: 'boolean' },
    is_admin: { type: 'boolean' },
    is_free: { type: 'boolean' },
    leads: usersCreateLeadsRightsSchema,
    mail_access: { type: 'boolean' },
    role_id: nullableIdSchema,
    status_rights: {
      anyOf: [
        {
          type: 'array',
          maxItems: USERS_CREATE_MAX_RIGHTS_PROPERTIES,
          items: usersCreateStatusRightSchema,
        },
        { type: 'null' },
      ],
    },
    tasks: usersCreateTasksRightsSchema,
  },
  required: [],
  additionalProperties: false,
  maxProperties: USERS_CREATE_MAX_RIGHTS_PROPERTIES,
  oneOf: [freeRightsVariant, roleRightsVariant, granularRightsVariant],
};

export const usersCreateItemSchema: JsonSchema = {
  type: 'object',
  properties: {
    email: usersCreateEmailSchema,
    lang: usersCreateLangSchema,
    name: usersCreateNameSchema,
    password: passwordSchema,
    request_id: usersCreateRequestIdSchema,
    rights: usersCreateRightsSchema,
  },
  required: ['email', 'name', 'password'],
  additionalProperties: false,
  maxProperties: 6,
};

export const usersCreateBodySchema: JsonSchema = {
  type: 'array',
  minItems: 1,
  maxItems: USERS_CREATE_BATCH_MAX,
  items: usersCreateItemSchema,
};
export const usersCreateRequestBodySchema = usersCreateBodySchema;

export const usersCreateId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'POST',
  path: USERS_CREATE_PATH,
});

export const userCreateId = usersCreateId;
export const usersCreateOperationId = usersCreateId;
export const Users_create = usersCreateId;

export const usersWriteOperationIds = Object.freeze({
  Users_create: usersCreateId,
});
export const usersCreateOperationIds = usersWriteOperationIds;
export const usersOperationIds = usersWriteOperationIds;
export const userOperationIds = usersWriteOperationIds;

export type UsersCreateOverlayOperation = {
  readonly id: OperationId;
  readonly rawBody: false;
  readonly requestBodySchema: JsonSchema;
};

export const usersCreateOverlayOperations: Readonly<Record<string, UsersCreateOverlayOperation>> =
  Object.freeze({
    [usersCreateId]: {
      id: usersCreateId,
      rawBody: false,
      requestBodySchema: usersCreateBodySchema,
    },
  });

export const usersWriteOverlayOperations = usersCreateOverlayOperations;
export const userOverlayOperations = usersCreateOverlayOperations;

export const usersCreateOverlayProjection = {
  schema_version: 1,
  source_metadata: {
    route_schema: {
      path: 'https://github.com/Hexlet/amocrm-api/blob/5a24b11242c66c5b64e4a0d1c107a45ee9dfbab3/tsp-output/schema/openapi.yaml',
      revision: '5a24b11242c66c5b64e4a0d1c107a45ee9dfbab3',
      role: 'exact Users_create route, method, operation-id, request and response extract',
    },
    request_behavior: {
      route: USERS_CREATE_PATH,
      method: 'POST',
      root: 'array',
      max_batch_items: USERS_CREATE_BATCH_MAX,
      official_batch_limit: USERS_CREATE_BATCH_MAX,
      required_item_fields: ['email', 'name', 'password'],
      optional_item_fields: ['lang', 'request_id', 'rights'],
      name_max_length: USERS_CREATE_NAME_MAX_LENGTH,
      password_min_length: passwordMinimum,
      password_complexity: ['digit', 'lowercase', 'uppercase'],
      lang_values: [...USERS_CREATE_LANG_VALUES],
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
      correlation_field: 'request_id',
    },
    risk: {
      effect: 'create-or-action',
      level: 'high',
      confirmation: 'required',
      blast_radius: 'account',
      external_effect: 'account-configuration-change',
      retry: 'none',
      unknown_outcome: 'after-dispatch-reconciliation-required',
    },
    security: {
      sensitive_fields: ['password'],
      input: 'accepted only for dispatch; never included in audit metadata or snapshots',
      response: 'redact password-shaped response fields before returning or serializing',
    },
    composition: {
      consumer: 'operation registry',
      registry: 'composeUsersCreateRegistry',
      handlers: 'createUsersCreateWorkflowHandlers',
      extractor: 'usersCreateMutationFieldExtractors',
      runtime: 'runtime-composition',
    },
  },
  operations: {
    [usersCreateId]: {
      rawBody: false,
      requestBodySchema: usersCreateBodySchema,
    },
  },
} as const;

export const usersWriteOverlayProjection = usersCreateOverlayProjection;
export const userCreateOverlayProjection = usersCreateOverlayProjection;
export const userOverlayProjection = usersCreateOverlayProjection;
export const usersOverlayProjection = usersCreateOverlayProjection;
export const usersCreateOverlay = Object.freeze({
  schemaVersion: 1 as const,
  source: 'specs/overlays/admin/users-write/operations.json',
  operations: usersCreateOverlayOperations,
});
export const usersWriteOverlay = usersCreateOverlay;
export const userOverlay = usersCreateOverlay;
