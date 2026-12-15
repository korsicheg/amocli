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

const genericStructuredValueSchema = objectSchema({
  address: nullableStructuredStringSchema,
  address_line_1: nullableStructuredStringSchema,
  address_line_2: nullableStructuredStringSchema,
  bank_account_number: nullableStructuredStringSchema,
  bank_code: nullableStructuredStringSchema,
  bin: nullableStructuredStringSchema,
  bonus_points_per_purchase: nullableStructuredNumberSchema,
  city: nullableStructuredStringSchema,
  country: nullableStructuredStringSchema,
  description: nullableStructuredStringSchema,
  director: nullableStructuredStringSchema,
  discount: discountObjectSchema,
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

const legalEntityValueSchema = objectSchema(
  {
    address: nullableStructuredStringSchema,
    bank_account_number: nullableStructuredStringSchema,
    bank_code: nullableStructuredStringSchema,
    director: nullableStructuredStringSchema,
    entity_type: { type: 'integer', minimum: 1, maximum: MAX_SAFE_ID },
    external_uid: customScalarSchema,
    name: text,
    real_address: nullableStructuredStringSchema,
    tax_registration_reason_code: nullableStructuredStringSchema,
    vat_id: customScalarSchema,
  },
  ['name', 'entity_type'],
);

const linkedEntityValueSchema = objectSchema(
  {
    catalog_id: nullableStructuredIdSchema,
    entity_id: positiveId,
    entity_type: text,
    name: nullableStructuredStringSchema,
  },
  ['entity_id', 'entity_type'],
);

const customValueContentSchema: Record<string, unknown> = {
  anyOf: [
    customScalarSchema,
    genericStructuredValueSchema,
    legalEntityValueSchema,
    linkedEntityValueSchema,
  ],
};

const valueItemSchema = objectSchema(
  {
    enum_code: text,
    enum_id: positiveId,
    value: customValueContentSchema,
  },
  ['value'],
);

const enumOnlyItemSchema = {
  oneOf: [
    objectSchema({ enum_id: positiveId }, ['enum_id']),
    objectSchema({ enum_code: text }, ['enum_code']),
  ],
};

const chainedListItemSchema = objectSchema(
  {
    catalog_element_id: positiveId,
    catalog_id: positiveId,
  },
  ['catalog_id', 'catalog_element_id'],
);

const customFieldValueSchema = {
  oneOf: [valueItemSchema, enumOnlyItemSchema, chainedListItemSchema],
};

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

const embeddedSchema = objectSchema({
  tags: {
    anyOf: [arraySchema(tagSchema), { type: 'null' }],
  },
});

const createProperties = {
  _embedded: embeddedSchema,
  created_at: timestamp,
  created_by: auditId,
  custom_fields_values: customFieldsSchema,
  name: text,
  request_id: text,
  responsible_user_id: auditId,
  tags_to_add: arraySchema(tagSchema),
  updated_at: timestamp,
  updated_by: auditId,
};

const updateProperties = {
  _embedded: embeddedSchema,
  created_at: timestamp,
  created_by: auditId,
  custom_fields_values: customFieldsSchema,
  id: positiveId,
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

export const companiesCreateBodySchema = arraySchema(objectSchema(createProperties), 1);
export const companiesUpdateBodySchema = arraySchema(objectSchema(updateProperties, ['id']), 1);
export const companiesUpdateByIdBodySchema = objectSchema(updateByIdProperties);

export const companyOverlayProjection = {
  schema_version: 1,
  operations: {
    '["amocrm","crm","POST","/api/v4/companies"]': {
      requestBodySchema: companiesCreateBodySchema,
    },
    '["amocrm","crm","PATCH","/api/v4/companies"]': {
      requestBodySchema: companiesUpdateBodySchema,
    },
    '["amocrm","crm","PATCH","/api/v4/companies/{id}"]': {
      requestBodySchema: companiesUpdateByIdBodySchema,
    },
  },
} as const;

export const companiesOverlayProjection = companyOverlayProjection;
export const companiesMutationOverlayProjection = companyOverlayProjection;

export type CompanyOverlayProjection = typeof companyOverlayProjection;

const responseCustomFieldValueSchema = customFieldValueSchema;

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

export const companyResponseCustomFieldsSchema = {
  anyOf: [arraySchema(responseCustomFieldSchema, 0), { type: 'null' }],
};

export const companyResponseProperties = {
  _embedded: { type: 'object', additionalProperties: true },
  _links: { type: 'object', additionalProperties: true },
  account_id: { anyOf: [positiveId, { type: 'null' }] },
  created_at: { anyOf: [timestamp, { type: 'null' }] },
  created_by: { anyOf: [auditId, { type: 'null' }] },
  custom_fields_values: companyResponseCustomFieldsSchema,
  group_id: { anyOf: [positiveId, { type: 'null' }] },
  id: positiveId,
  name: nullableText,
  responsible_user_id: { anyOf: [auditId, { type: 'null' }] },
  request_id: text,
  updated_at: timestamp,
  updated_by: { anyOf: [auditId, { type: 'null' }] },
};
