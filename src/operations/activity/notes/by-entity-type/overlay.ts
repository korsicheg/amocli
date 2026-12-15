import { canonicalOperationId, type OperationId } from '../../../../contracts/operation.js';
import type { JsonSchema } from '../../../../registry/types.js';

const MAX_SAFE_ID = Number.MAX_SAFE_INTEGER;
const MAX_BATCH_SIZE = 50;

const positiveIdSchema: JsonSchema = {
  type: 'integer',
  format: 'int64',
  minimum: 1,
  maximum: MAX_SAFE_ID,
};

const nonNegativeIdSchema: JsonSchema = {
  type: 'integer',
  format: 'int64',
  minimum: 0,
  maximum: MAX_SAFE_ID,
};

const nonEmptyStringSchema: JsonSchema = { type: 'string', minLength: 1 };
const requestIdSchema: JsonSchema = { type: 'string', minLength: 1, maxLength: 128 };

function objectSchema(
  properties: Readonly<Record<string, JsonSchema>>,
  required: readonly string[] = [],
): JsonSchema {
  return {
    type: 'object',
    properties,
    required,
    additionalProperties: false,
  };
}

function arraySchema(item: JsonSchema, minItems = 1, maxItems?: number): JsonSchema {
  return {
    type: 'array',
    items: item,
    minItems,
    ...(maxItems === undefined ? {} : { maxItems }),
  };
}

const noteTypeValues = [
  'common',
  'call_in',
  'call_out',
  'service_message',
  'message_cashier',
  'geolocation',
  'sms_in',
  'sms_out',
  'extended_service_message',
  'attachment',
] as const;

export const noteTypeKeys = Object.freeze([...noteTypeValues]);

const callResponsibleSchema: JsonSchema = {
  anyOf: [nonEmptyStringSchema, positiveIdSchema, { type: 'null' }],
};

const callParamsSchema = objectSchema(
  {
    uniq: nonEmptyStringSchema,
    duration: { anyOf: [nonNegativeIdSchema, nonEmptyStringSchema] },
    source: nonEmptyStringSchema,
    link: nonEmptyStringSchema,
    phone: nonEmptyStringSchema,
    call_result: nonEmptyStringSchema,
    call_status: nonNegativeIdSchema,
    call_responsible: callResponsibleSchema,
  },
  ['uniq', 'duration', 'source'],
);

const messageCashierParamsSchema = objectSchema(
  {
    status: { type: 'string', enum: ['created', 'shown', 'canceled'] },
    text: nonEmptyStringSchema,
  },
  ['status', 'text'],
);

const noteParamsByType: Readonly<Record<string, JsonSchema>> = Object.freeze({
  common: objectSchema({ text: nonEmptyStringSchema }, ['text']),
  call_in: callParamsSchema,
  call_out: callParamsSchema,
  service_message: objectSchema({ service: nonEmptyStringSchema, text: nonEmptyStringSchema }, [
    'service',
    'text',
  ]),
  message_cashier: messageCashierParamsSchema,
  geolocation: objectSchema(
    {
      address: nonEmptyStringSchema,
      text: nonEmptyStringSchema,
      latitude: nonEmptyStringSchema,
      longitude: nonEmptyStringSchema,
    },
    ['address', 'text', 'latitude', 'longitude'],
  ),
  sms_in: objectSchema({ text: nonEmptyStringSchema, phone: nonEmptyStringSchema }, [
    'text',
    'phone',
  ]),
  sms_out: objectSchema({ text: nonEmptyStringSchema, phone: nonEmptyStringSchema }, [
    'text',
    'phone',
  ]),
  extended_service_message: objectSchema(
    { service: nonEmptyStringSchema, text: nonEmptyStringSchema },
    ['service', 'text'],
  ),
  attachment: objectSchema(
    {
      version_uuid: nonEmptyStringSchema,
      file_uuid: nonEmptyStringSchema,
      file_name: nonEmptyStringSchema,
    },
    ['file_uuid', 'file_name'],
  ),
});

const createCommonProperties: Readonly<Record<string, JsonSchema>> = {
  entity_id: positiveIdSchema,
  created_by: nonNegativeIdSchema,
  responsible_user_id: nonNegativeIdSchema,
  request_id: requestIdSchema,
  is_need_to_trigger_digital_pipeline: { type: 'boolean' },
};

function typedNoteBranch(
  commonProperties: Readonly<Record<string, JsonSchema>>,
  required: readonly string[],
  noteType: (typeof noteTypeValues)[number],
): JsonSchema {
  return {
    type: 'object',
    properties: {
      ...commonProperties,
      note_type: { const: noteType },
      params: noteParamsByType[noteType] ?? objectSchema({}),
    },
    required: [...required, 'note_type', 'params'],
    additionalProperties: false,
  };
}

const noteCreateItemBranches = noteTypeValues.map((noteType) =>
  typedNoteBranch(createCommonProperties, ['entity_id'], noteType),
);

const noteUpdateItemBranches = noteTypeValues.map((noteType) =>
  typedNoteBranch({ entity_id: positiveIdSchema, id: positiveIdSchema }, ['id'], noteType),
);

const noteUpdateItemWithoutPayloadSchema: JsonSchema = {
  type: 'object',
  properties: { entity_id: positiveIdSchema, id: positiveIdSchema },
  required: ['id'],
  additionalProperties: false,
};

const noteUpdateByIdWithoutPayloadSchema: JsonSchema = {
  type: 'object',
  properties: { entity_id: positiveIdSchema },
  additionalProperties: false,
};

export const noteCreateItemSchema: JsonSchema = { oneOf: noteCreateItemBranches };
export const noteUpdateItemSchema: JsonSchema = {
  oneOf: [...noteUpdateItemBranches, noteUpdateItemWithoutPayloadSchema],
};
export const noteUpdateByIdBodySchema: JsonSchema = {
  oneOf: [
    ...noteTypeValues.map((noteType) =>
      typedNoteBranch({ entity_id: positiveIdSchema }, [], noteType),
    ),
    noteUpdateByIdWithoutPayloadSchema,
  ],
};

export const noteCreateBodySchema = arraySchema(noteCreateItemSchema, 1, MAX_BATCH_SIZE);
export const noteUpdateBodySchema = arraySchema(noteUpdateItemSchema, 1, MAX_BATCH_SIZE);

export const entityNotesListId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'GET',
  path: '/api/v4/{entity_type}/notes',
});
export const entityNotesGetByIdId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'GET',
  path: '/api/v4/{entity_type}/notes/{id}',
});
export const entityNotesUpdateId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'PATCH',
  path: '/api/v4/{entity_type}/notes',
});
export const entityNotesUpdateByIdId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'PATCH',
  path: '/api/v4/{entity_type}/notes/{id}',
});
export const entityNotesCreateId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'POST',
  path: '/api/v4/{entity_type}/notes',
});

export const EntityNotes_list = entityNotesListId;
export const EntityNotes_getById = entityNotesGetByIdId;
export const EntityNotes_update = entityNotesUpdateId;
export const EntityNotes_updateById = entityNotesUpdateByIdId;
export const EntityNotes_create = entityNotesCreateId;

export const entityNotesOperationIds = Object.freeze({
  EntityNotes_list: entityNotesListId,
  EntityNotes_getById: entityNotesGetByIdId,
  EntityNotes_update: entityNotesUpdateId,
  EntityNotes_updateById: entityNotesUpdateByIdId,
  EntityNotes_create: entityNotesCreateId,
});

export type EntityNotesOperationId =
  (typeof entityNotesOperationIds)[keyof typeof entityNotesOperationIds];

export type EntityNotesOverlayOperation = {
  readonly id: OperationId;
  readonly rawBody: false;
  readonly requestBodySchema: JsonSchema;
};

export const entityNotesOverlayOperations: Readonly<Record<string, EntityNotesOverlayOperation>> =
  Object.freeze({
    [entityNotesUpdateId]: {
      id: entityNotesUpdateId,
      rawBody: false,
      requestBodySchema: noteUpdateBodySchema,
    },
    [entityNotesUpdateByIdId]: {
      id: entityNotesUpdateByIdId,
      rawBody: false,
      requestBodySchema: noteUpdateByIdBodySchema,
    },
    [entityNotesCreateId]: {
      id: entityNotesCreateId,
      rawBody: false,
      requestBodySchema: noteCreateBodySchema,
    },
  });

export const entityNotesOverlayProjection = Object.freeze({
  schema_version: 1 as const,
  operations: entityNotesOverlayOperations,
});

export const entityNotesOverlay = entityNotesOverlayProjection;
export const noteByEntityTypeOverlayProjection = entityNotesOverlayProjection;
export const entityNotesByEntityTypeOverlayProjection = entityNotesOverlayProjection;
export const noteOverlay = entityNotesOverlayProjection;
