const MAX_SAFE_ID = Number.MAX_SAFE_INTEGER;
const MAX_BATCH_SIZE = 50;

const positiveId = {
  type: 'integer',
  format: 'int64',
  minimum: 1,
  maximum: MAX_SAFE_ID,
} as const;

const auditId = {
  type: 'integer',
  format: 'int64',
  minimum: 0,
  maximum: MAX_SAFE_ID,
} as const;

const timestamp = {
  type: 'integer',
  format: 'int64',
  minimum: 0,
  maximum: MAX_SAFE_ID,
} as const;

const text = { type: 'string', minLength: 1 } as const;
const nullableText = { anyOf: [{ type: 'string' }, { type: 'null' }] } as const;

function objectSchema(
  properties: Record<string, unknown>,
  required: readonly string[] = [],
): Record<string, unknown> {
  return {
    type: 'object',
    properties,
    required,
    additionalProperties: false,
  };
}

function arraySchema(items: unknown, minItems = 0): Record<string, unknown> {
  return {
    type: 'array',
    minItems,
    maxItems: MAX_BATCH_SIZE,
    items,
  };
}

const tagSchema: Record<string, unknown> = {
  ...objectSchema({
    color: text,
    id: positiveId,
    name: text,
  }),
  oneOf: [{ required: ['id'] }, { required: ['name'] }],
};

const customScalarSchema = {
  anyOf: [
    { type: 'string' },
    { type: 'number', minimum: -MAX_SAFE_ID, maximum: MAX_SAFE_ID },
    { type: 'boolean' },
    { type: 'null' },
  ],
} as const;

const nullableStructuredStringSchema = {
  anyOf: [{ type: 'string' }, { type: 'null' }],
} as const;

const nullableStructuredNumberSchema = {
  anyOf: [{ type: 'number', minimum: -MAX_SAFE_ID, maximum: MAX_SAFE_ID }, { type: 'null' }],
} as const;

const nullableStructuredIdSchema = {
  anyOf: [positiveId, { type: 'null' }],
} as const;

const nullableStructuredBooleanSchema = {
  anyOf: [{ type: 'boolean' }, { type: 'null' }],
} as const;

const discountObjectSchema = objectSchema({
  type: { anyOf: [{ enum: ['amount', 'percentage'], type: 'string' }, { type: 'null' }] },
  value: nullableStructuredNumberSchema,
});

const metadataObjectSchema: Record<string, unknown> = {
  type: 'object',
  maxProperties: 64,
  propertyNames: {
    type: 'string',
    minLength: 1,
    maxLength: 64,
    pattern: '^(?!__proto__$|prototype$|constructor$)[A-Za-z0-9_.-]+$',
  },
  additionalProperties: customScalarSchema,
};

const itemMetadataSchema = {
  anyOf: [
    metadataObjectSchema,
    {
      type: 'array',
      maxItems: MAX_BATCH_SIZE,
      items: metadataObjectSchema,
    },
    { type: 'null' },
  ],
} as const;

const customStructuredObjectSchema = objectSchema({
  address: nullableStructuredStringSchema,
  address_line_1: nullableStructuredStringSchema,
  address_line_2: nullableStructuredStringSchema,
  bank_account_number: nullableStructuredStringSchema,
  bank_code: nullableStructuredStringSchema,
  bin: nullableStructuredStringSchema,
  bonus_points_per_purchase: nullableStructuredNumberSchema,
  catalog_element_id: nullableStructuredIdSchema,
  catalog_id: nullableStructuredIdSchema,
  city: nullableStructuredStringSchema,
  country: nullableStructuredStringSchema,
  description: nullableStructuredStringSchema,
  director: nullableStructuredStringSchema,
  discount: discountObjectSchema,
  entity_id: nullableStructuredIdSchema,
  entity_type: nullableStructuredStringSchema,
  egrpou: nullableStructuredStringSchema,
  enum_code: nullableStructuredStringSchema,
  enum_id: nullableStructuredIdSchema,
  external_uid: customScalarSchema,
  file_name: nullableStructuredStringSchema,
  file_size: nullableStructuredNumberSchema,
  file_uuid: nullableStructuredStringSchema,
  from: customScalarSchema,
  is_discount_recalculated: nullableStructuredBooleanSchema,
  is_total_sum_recalculated: nullableStructuredBooleanSchema,
  kpp: nullableStructuredStringSchema,
  mfo: nullableStructuredStringSchema,
  metadata: itemMetadataSchema,
  name: nullableStructuredStringSchema,
  oked: nullableStructuredStringSchema,
  phone: nullableStructuredStringSchema,
  product_id: nullableStructuredIdSchema,
  quantity: nullableStructuredNumberSchema,
  real_address: nullableStructuredStringSchema,
  sku: customScalarSchema,
  state: nullableStructuredStringSchema,
  tax_registration_reason_code: nullableStructuredStringSchema,
  to: customScalarSchema,
  total_sum: nullableStructuredNumberSchema,
  type: nullableStructuredStringSchema,
  unit_price: nullableStructuredNumberSchema,
  unit_type: nullableStructuredStringSchema,
  unp: nullableStructuredStringSchema,
  value: customScalarSchema,
  vat_id: nullableStructuredStringSchema,
  vat_rate_id: customScalarSchema,
  vat_rate_value: nullableStructuredNumberSchema,
  version_uuid: nullableStructuredStringSchema,
  zip: nullableStructuredStringSchema,
});

const customValueContentSchema: Record<string, unknown> = {
  anyOf: [
    customScalarSchema,
    customStructuredObjectSchema,
    {
      type: 'array',
      maxItems: MAX_BATCH_SIZE,
      items: {
        anyOf: [customScalarSchema, customStructuredObjectSchema],
      },
    },
  ],
};

const customFieldValueSchema = objectSchema(
  {
    enum_code: text,
    enum_id: positiveId,
    value: customValueContentSchema,
  },
  ['value'],
);

const customFieldSchema = {
  allOf: [
    objectSchema(
      {
        field_code: text,
        field_id: positiveId,
        values: arraySchema(customFieldValueSchema),
      },
      ['values'],
    ),
    {
      oneOf: [{ required: ['field_id'] }, { required: ['field_code'] }],
    },
  ],
};

const customFieldsSchema = {
  anyOf: [arraySchema(customFieldSchema), { type: 'null' }],
};

const createEmbeddedSchema = objectSchema({
  tags: {
    anyOf: [arraySchema(tagSchema), { type: 'null' }],
  },
});

const updateEmbeddedSchema = objectSchema({
  tags: {
    anyOf: [arraySchema(tagSchema), { type: 'null' }],
  },
});

const createProperties = {
  _embedded: createEmbeddedSchema,
  created_at: timestamp,
  created_by: auditId,
  custom_fields_values: customFieldsSchema,
  first_name: text,
  last_name: text,
  name: text,
  request_id: text,
  responsible_user_id: auditId,
  tags_to_add: arraySchema(tagSchema),
  updated_at: timestamp,
  updated_by: auditId,
};

const updateProperties = {
  _embedded: updateEmbeddedSchema,
  created_at: timestamp,
  created_by: auditId,
  custom_fields_values: customFieldsSchema,
  first_name: text,
  id: positiveId,
  last_name: text,
  name: text,
  responsible_user_id: auditId,
  tags_to_add: arraySchema(tagSchema),
  tags_to_delete: arraySchema(tagSchema),
  updated_at: timestamp,
  updated_by: auditId,
};

const updateByIdProperties = Object.fromEntries(
  Object.entries(updateProperties).filter(([key]) => key !== 'id'),
);

export const contactsCreateBodySchema = arraySchema(objectSchema(createProperties), 1);
export const contactsUpdateBodySchema = arraySchema(objectSchema(updateProperties, ['id']), 1);
export const contactsUpdateByIdBodySchema = objectSchema(updateByIdProperties);

export const contactOverlayProjection = {
  schema_version: 1,
  operations: {
    '["amocrm","crm","POST","/api/v4/contacts"]': {
      requestBodySchema: contactsCreateBodySchema,
    },
    '["amocrm","crm","PATCH","/api/v4/contacts"]': {
      requestBodySchema: contactsUpdateBodySchema,
    },
    '["amocrm","crm","PATCH","/api/v4/contacts/{id}"]': {
      requestBodySchema: contactsUpdateByIdBodySchema,
    },
  },
} as const;

export const contactsOverlayProjection = contactOverlayProjection;
export const contactsMutationOverlayProjection = contactOverlayProjection;

export type ContactOverlayProjection = typeof contactOverlayProjection;

const responseCustomFieldValueSchema = objectSchema(
  {
    enum_code: text,
    enum_id: positiveId,
    value: customValueContentSchema,
  },
  ['value'],
);

const responseCustomFieldSchema = objectSchema(
  {
    field_code: text,
    field_id: positiveId,
    field_name: text,
    field_type: text,
    values: arraySchema(responseCustomFieldValueSchema),
  },
  ['values'],
);

export const contactResponseCustomFieldsSchema = {
  anyOf: [arraySchema(responseCustomFieldSchema, 0), { type: 'null' }],
};
export const contactResponseProperties = {
  _embedded: { type: 'object', additionalProperties: true },
  _links: { type: 'object', additionalProperties: true },
  account_id: { anyOf: [positiveId, { type: 'null' }] },
  created_at: { anyOf: [timestamp, { type: 'null' }] },
  created_by: { anyOf: [auditId, { type: 'null' }] },
  custom_fields_values: contactResponseCustomFieldsSchema,
  first_name: nullableText,
  group_id: { anyOf: [positiveId, { type: 'null' }] },
  id: positiveId,
  last_name: nullableText,
  name: nullableText,
  responsible_user_id: { anyOf: [auditId, { type: 'null' }] },
  request_id: text,
  updated_at: timestamp,
  updated_by: { anyOf: [auditId, { type: 'null' }] },
};
