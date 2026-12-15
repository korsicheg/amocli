import type { JsonSchema } from '../../../registry/types.js';

const MAX_SAFE_ID = Number.MAX_SAFE_INTEGER;
const MAX_INT32 = 2_147_483_647;

export const UNSORTED_CATEGORY_VALUES = ['sip', 'forms', 'chats', 'mail'] as const;
export const UNSORTED_WRITE_CATEGORY_VALUES = ['sip', 'forms'] as const;

const positiveIdSchema: JsonSchema = {
  type: 'integer',
  format: 'int64',
  minimum: 1,
  maximum: MAX_SAFE_ID,
};
const timestampSchema: JsonSchema = {
  type: 'integer',
  format: 'int64',
  minimum: 0,
  maximum: MAX_SAFE_ID,
};
const stringSchema: JsonSchema = { type: 'string', minLength: 1 };
const boundedStringSchema: JsonSchema = { type: 'string', minLength: 1, maxLength: 256 };
const requestIdSchema: JsonSchema = { type: 'string', minLength: 1, maxLength: 128 };
const nullableStringSchema: JsonSchema = { anyOf: [{ type: 'string' }, { type: 'null' }] };

function objectSchema(
  properties: Readonly<Record<string, JsonSchema>>,
  required: readonly string[] = [],
  additionalProperties = false,
): JsonSchema {
  return { type: 'object', properties, required, additionalProperties };
}

function arraySchema(item: JsonSchema, maxItems = 50): JsonSchema {
  return { type: 'array', minItems: 0, maxItems, items: item };
}

const customFieldValueSchema = objectSchema(
  {
    enum_code: boundedStringSchema,
    enum_id: positiveIdSchema,
    value: {
      anyOf: [
        { type: 'string' },
        { type: 'integer', minimum: -MAX_SAFE_ID, maximum: MAX_SAFE_ID },
        { type: 'boolean' },
        { type: 'null' },
      ],
    },
  },
  ['value'],
);
const customFieldSchema = objectSchema(
  {
    field_code: boundedStringSchema,
    field_id: positiveIdSchema,
    values: { type: 'array', minItems: 1, maxItems: 50, items: customFieldValueSchema },
  },
  ['values'],
);
const customFieldsSchema = arraySchema(customFieldSchema);
const relatedEntitySchema: JsonSchema = {
  type: 'object',
  properties: {
    id: positiveIdSchema,
    name: stringSchema,
    first_name: stringSchema,
    last_name: stringSchema,
    custom_fields_values: customFieldsSchema,
  },
  additionalProperties: true,
};
const unsortedEmbeddedCreateSchema = objectSchema({
  leads: arraySchema(relatedEntitySchema),
  contacts: arraySchema(relatedEntitySchema),
  companies: arraySchema(relatedEntitySchema),
});

export const formsMetadataSchema: JsonSchema = objectSchema(
  {
    form_id: { anyOf: [boundedStringSchema, positiveIdSchema] },
    form_name: boundedStringSchema,
    form_page: boundedStringSchema,
    form_sent_at: timestampSchema,
    form_type: { type: 'integer', format: 'int32', minimum: 0, maximum: MAX_INT32 },
    ip: boundedStringSchema,
    referer: boundedStringSchema,
    visitor_uid: boundedStringSchema,
  },
  ['form_id', 'form_name', 'form_page', 'form_sent_at'],
);

export const sipMetadataSchema: JsonSchema = objectSchema(
  {
    from: { anyOf: [boundedStringSchema, positiveIdSchema, { type: 'null' }] },
    phone: { anyOf: [boundedStringSchema, timestampSchema] },
    called_at: { anyOf: [timestampSchema, { type: 'null' }] },
    duration: { anyOf: [boundedStringSchema, timestampSchema, { type: 'null' }] },
    link: nullableStringSchema,
    service_code: nullableStringSchema,
    uniq: nullableStringSchema,
    is_call_event_needed: { anyOf: [{ type: 'boolean' }, { type: 'null' }] },
    call_responsible: { anyOf: [boundedStringSchema, positiveIdSchema, { type: 'null' }] },
  },
  ['phone', 'called_at', 'duration', 'link', 'service_code', 'uniq'],
);

const addMetadataSchema: JsonSchema = { oneOf: [sipMetadataSchema, formsMetadataSchema] };

const requestItemProperties: Readonly<Record<string, JsonSchema>> = {
  request_id: requestIdSchema,
  source_uid: boundedStringSchema,
  source_name: boundedStringSchema,
  pipeline_id: positiveIdSchema,
  created_at: timestampSchema,
  _embedded: unsortedEmbeddedCreateSchema,
};

const addItemSchema = objectSchema({ ...requestItemProperties, metadata: addMetadataSchema }, [
  'source_uid',
  'source_name',
  'metadata',
]);
const formsCreateItemSchema = objectSchema(
  { ...requestItemProperties, metadata: formsMetadataSchema },
  ['source_uid', 'source_name', 'metadata'],
);

export const unsortedAddRequestBodySchema: JsonSchema = {
  type: 'array',
  minItems: 1,
  maxItems: 50,
  items: addItemSchema,
};
export const unsortedFormsRequestBodySchema: JsonSchema = {
  type: 'array',
  minItems: 1,
  maxItems: 50,
  items: formsCreateItemSchema,
};

const responseReferenceSchema: JsonSchema = { type: 'object', additionalProperties: true };
const responseEmbeddedSchema: JsonSchema = objectSchema(
  {
    leads: arraySchema(responseReferenceSchema),
    contacts: arraySchema(responseReferenceSchema),
    companies: arraySchema(responseReferenceSchema),
  },
  [],
  true,
);
const responseBaseProperties: Readonly<Record<string, JsonSchema>> = {
  uid: boundedStringSchema,
  account_id: positiveIdSchema,
  request_id: requestIdSchema,
  _links: { type: 'object', additionalProperties: true },
  _embedded: responseEmbeddedSchema,
};

const formsMetadataResponseSchema: JsonSchema = objectSchema({
  form_id: { anyOf: [boundedStringSchema, positiveIdSchema] },
  form_name: boundedStringSchema,
  form_page: boundedStringSchema,
  form_sent_at: timestampSchema,
  form_type: { type: 'integer', format: 'int32', minimum: 0, maximum: MAX_INT32 },
  ip: boundedStringSchema,
  referer: boundedStringSchema,
  visitor_uid: boundedStringSchema,
});
const sipMetadataResponseSchema: JsonSchema = objectSchema({
  from: { anyOf: [boundedStringSchema, positiveIdSchema, { type: 'null' }] },
  phone: { anyOf: [boundedStringSchema, timestampSchema] },
  called_at: { anyOf: [timestampSchema, { type: 'null' }] },
  duration: { anyOf: [boundedStringSchema, timestampSchema, { type: 'null' }] },
  link: nullableStringSchema,
  service_code: nullableStringSchema,
  uniq: nullableStringSchema,
  is_call_event_needed: { anyOf: [{ type: 'boolean' }, { type: 'null' }] },
  call_responsible: { anyOf: [boundedStringSchema, positiveIdSchema, { type: 'null' }] },
});
const chatsMetadataResponseSchema: JsonSchema = objectSchema({
  from: boundedStringSchema,
  to: boundedStringSchema,
  received_at: timestampSchema,
  service: boundedStringSchema,
  client: { type: 'object', additionalProperties: true },
  origin: { type: 'object', additionalProperties: true },
  last_message_text: nullableStringSchema,
  source_name: nullableStringSchema,
});
const mailMetadataResponseSchema: JsonSchema = objectSchema({
  from: { type: 'object', additionalProperties: true },
  received_at: timestampSchema,
  subject: boundedStringSchema,
  thread_id: boundedStringSchema,
  message_id: timestampSchema,
  content_summary: nullableStringSchema,
});

function responseItem(category: string, metadata: JsonSchema): JsonSchema {
  return objectSchema(
    {
      ...responseBaseProperties,
      category: { const: category, type: 'string' },
      created_at: timestampSchema,
      pipeline_id: positiveIdSchema,
      source_name: nullableStringSchema,
      source_uid: nullableStringSchema,
      metadata,
    },
    ['uid', 'category'],
    true,
  );
}

const unsortedItemSchema: JsonSchema = {
  oneOf: [
    responseItem('sip', sipMetadataResponseSchema),
    responseItem('forms', formsMetadataResponseSchema),
    responseItem('chats', chatsMetadataResponseSchema),
    responseItem('mail', mailMetadataResponseSchema),
  ],
};

export const unsortedListResponseSchema: JsonSchema = objectSchema(
  {
    _embedded: objectSchema({ unsorted: { type: 'array', items: unsortedItemSchema } }, [], true),
    _links: { type: 'object', additionalProperties: true },
    _page: { type: 'integer', format: 'int32', minimum: 1, maximum: MAX_INT32 },
    _page_count: { type: 'integer', format: 'int32', minimum: 0, maximum: MAX_INT32 },
    _total_items: { type: 'integer', format: 'int32', minimum: 0, maximum: MAX_INT32 },
  },
  [],
  true,
);

const createdResponseItemSchema = objectSchema(
  {
    uid: boundedStringSchema,
    account_id: positiveIdSchema,
    request_id: requestIdSchema,
    _links: { type: 'object', additionalProperties: true },
    _embedded: responseEmbeddedSchema,
  },
  ['request_id'],
  true,
);

export const unsortedWriteResponseSchema: JsonSchema = objectSchema(
  {
    _embedded: objectSchema(
      { unsorted: { type: 'array', minItems: 1, items: createdResponseItemSchema } },
      ['unsorted'],
      true,
    ),
    _links: { type: 'object', additionalProperties: true },
    _total_items: { type: 'integer', format: 'int32', minimum: 0, maximum: MAX_INT32 },
  },
  ['_embedded'],
  true,
);

export const unsortedSummaryResponseSchema: JsonSchema = objectSchema(
  {
    total: { type: 'integer', minimum: 0, maximum: MAX_SAFE_ID },
    accepted: { type: 'integer', minimum: 0, maximum: MAX_SAFE_ID },
    declined: { type: 'integer', minimum: 0, maximum: MAX_SAFE_ID },
    average_sort_time: { type: 'integer', minimum: 0, maximum: MAX_SAFE_ID },
    categories: { type: 'object', additionalProperties: true },
  },
  [],
  true,
);

export const unsortedIntakeOverlayProjection = {
  schema_version: 1,
  operations: {
    '["amocrm","crm","GET","/api/v4/leads/unsorted"]': {},
    '["amocrm","crm","GET","/api/v4/leads/unsorted/summary"]': {},
    '["amocrm","crm","POST","/api/v4/leads/unsorted/{category}"]': {
      requestBodySchema: unsortedAddRequestBodySchema,
    },
    '["amocrm","crm","POST","/api/v4/leads/unsorted/forms"]': {
      requestBodySchema: unsortedFormsRequestBodySchema,
    },
  },
} as const;

export const unsortedOverlayProjection = unsortedIntakeOverlayProjection;
export const unsortedIntakeOverlay = unsortedIntakeOverlayProjection;
export const unsortedOverlay = unsortedIntakeOverlayProjection;

export {
  addItemSchema,
  addMetadataSchema,
  chatsMetadataResponseSchema,
  formsCreateItemSchema,
  formsMetadataResponseSchema,
  mailMetadataResponseSchema,
  sipMetadataResponseSchema,
  unsortedEmbeddedCreateSchema,
  unsortedItemSchema,
};
