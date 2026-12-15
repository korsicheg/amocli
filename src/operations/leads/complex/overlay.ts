import { canonicalOperationId } from '../../../contracts/operation.js';
import { leadBasicOperationDefinitions, leadsCreateId } from '../basic/index.js';
import type { JsonSchema } from '../../../registry/types.js';

const MAX_SAFE_ID = Number.MAX_SAFE_INTEGER;

export const leadsCreateComplexId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'POST',
  path: '/api/v4/leads/complex',
});

function schemaObject(schema: JsonSchema, label: string): Record<string, unknown> {
  if (typeof schema !== 'object' || schema === null || Array.isArray(schema)) {
    throw new Error(`lead-complex ${label} schema must be an object`);
  }
  return schema;
}

function schemaProperties(schema: JsonSchema, label: string): Record<string, JsonSchema> {
  const properties = schemaObject(schema, label)['properties'];
  if (typeof properties !== 'object' || properties === null || Array.isArray(properties)) {
    throw new Error(`lead-complex ${label} schema properties are missing`);
  }
  return properties as Record<string, JsonSchema>;
}

const positiveIdSchema: JsonSchema = {
  type: 'integer',
  format: 'int64',
  minimum: 1,
  maximum: MAX_SAFE_ID,
};

const nonNegativeIntegerSchema: JsonSchema = {
  type: 'integer',
  minimum: 0,
  maximum: MAX_SAFE_ID,
};

const stringSchema: JsonSchema = { type: 'string', minLength: 1 };

const metadataObject = (
  properties: Readonly<Record<string, JsonSchema>>,
  required: readonly string[],
): JsonSchema => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
});

const formsMetadataSchema = metadataObject(
  {
    category: { const: 'forms', type: 'string' },
    form_id: { anyOf: [stringSchema, positiveIdSchema] },
    form_name: stringSchema,
    form_page: stringSchema,
    form_sent_at: { ...nonNegativeIntegerSchema, format: 'int64' },
    form_type: { ...nonNegativeIntegerSchema, format: 'int32' },
    ip: stringSchema,
    referer: stringSchema,
    visitor_uid: stringSchema,
  },
  ['category', 'form_id', 'form_name', 'form_page', 'form_sent_at'],
);

const sipMetadataSchema = metadataObject(
  {
    category: { const: 'sip', type: 'string' },
    from: { anyOf: [stringSchema, positiveIdSchema, { type: 'null' }] },
    phone: { anyOf: [stringSchema, nonNegativeIntegerSchema] },
    called_at: { anyOf: [nonNegativeIntegerSchema, { type: 'null' }] },
    duration: { anyOf: [stringSchema, nonNegativeIntegerSchema, { type: 'null' }] },
    link: { anyOf: [stringSchema, { type: 'null' }] },
    service_code: { anyOf: [stringSchema, { type: 'null' }] },
    uniq: { anyOf: [stringSchema, { type: 'null' }] },
    is_call_event_needed: { anyOf: [{ type: 'boolean' }, { type: 'null' }] },
    call_responsible: { anyOf: [stringSchema, positiveIdSchema, { type: 'null' }] },
  },
  ['category', 'phone', 'called_at', 'duration', 'link', 'service_code', 'uniq'],
);

const unsortedMetadataSchema: JsonSchema = {
  oneOf: [formsMetadataSchema, sipMetadataSchema],
};

const basicCreateDefinition = leadBasicOperationDefinitions[leadsCreateId];
if (basicCreateDefinition === undefined || basicCreateDefinition.request.body === null) {
  throw new Error('lead-complex requires the lead create definition');
}

const basicBody = schemaObject(basicCreateDefinition.request.body.schema, 'lead body');
const basicItem = schemaObject(basicBody['items'] as JsonSchema, 'lead item');
const basicItemProperties = schemaProperties(basicItem, 'lead item');
const basicEmbedded = basicItemProperties['_embedded'];
if (basicEmbedded === undefined) {
  throw new Error('lead create schema must contain _embedded');
}
const basicEmbeddedObject = schemaObject(basicEmbedded, 'embedded');
const basicEmbeddedProperties = schemaProperties(basicEmbedded, 'embedded');

function maxCustomFieldsSchema(schema: JsonSchema, label: string): JsonSchema {
  return { ...schemaObject(schema, label), maxItems: 40 };
}

function nonEmptyEmbeddedSchema(name: 'contacts' | 'companies' | 'source'): JsonSchema {
  const schema = basicEmbeddedProperties[name];
  if (schema === undefined) throw new Error(`embedded schema is missing ${name}`);
  const object = schemaObject(schema, `embedded ${name}`);
  if (name === 'source') return { ...object, minProperties: 1 };
  const items = object['items'];
  if (items === undefined) throw new Error(`embedded ${name} items are missing`);
  const item = schemaObject(items as JsonSchema, `embedded ${name} item`);
  const properties = schemaProperties(item, `embedded ${name} item`);
  return {
    ...object,
    minItems: 1,
    maxItems: 1,
    items: {
      ...item,
      minProperties: 1,
      properties: {
        ...properties,
        ...(properties['custom_fields_values'] === undefined
          ? {}
          : {
              custom_fields_values: maxCustomFieldsSchema(
                properties['custom_fields_values'],
                `embedded ${name} custom fields`,
              ),
            }),
      },
    },
  };
}

const leadComplexRequestBodySchema: JsonSchema = {
  ...basicBody,
  type: 'array',
  minItems: 1,
  maxItems: 50,
  items: {
    ...basicItem,
    properties: {
      ...basicItemProperties,
      custom_fields_values:
        basicItemProperties['custom_fields_values'] === undefined
          ? undefined
          : maxCustomFieldsSchema(
              basicItemProperties['custom_fields_values'],
              'lead custom fields',
            ),
      _embedded: {
        ...basicEmbeddedObject,
        properties: {
          ...basicEmbeddedProperties,
          contacts: nonEmptyEmbeddedSchema('contacts'),
          companies: nonEmptyEmbeddedSchema('companies'),
          metadata: unsortedMetadataSchema,
          source: nonEmptyEmbeddedSchema('source'),
        },
      },
    },
  },
};

export { leadComplexRequestBodySchema };

export const leadComplexOverlayProjection = {
  schema_version: 1,
  operations: {
    [leadsCreateComplexId]: {
      requestBodySchema: leadComplexRequestBodySchema,
    },
  },
} as const;
