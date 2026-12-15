import { canonicalOperationId, type OperationId } from '../../../contracts/operation.js';
import type { JsonSchema } from '../../../registry/types.js';

export const CUSTOMERS_CRUD_BATCH_MAX = 50;
export const CUSTOMERS_CRUD_MAX_VALUES = 50;
export const CUSTOMERS_CRUD_MAX_TEXT_LENGTH = 4096;
export const CUSTOMERS_CRUD_MAX_REQUEST_ID_LENGTH = 128;

const MAX_SAFE_ID = Number.MAX_SAFE_INTEGER;

const positiveId: JsonSchema = {
  type: 'integer',
  format: 'int64',
  minimum: 1,
  maximum: MAX_SAFE_ID,
};

const nonNegativeId: JsonSchema = {
  type: 'integer',
  format: 'int64',
  minimum: 0,
  maximum: MAX_SAFE_ID,
};

const signedInteger: JsonSchema = {
  type: 'integer',
  format: 'int64',
  minimum: -MAX_SAFE_ID,
  maximum: MAX_SAFE_ID,
};

const timestamp: JsonSchema = {
  type: 'integer',
  format: 'int64',
  minimum: 0,
  maximum: MAX_SAFE_ID,
};

const text: JsonSchema = {
  type: 'string',
  minLength: 1,
  maxLength: CUSTOMERS_CRUD_MAX_TEXT_LENGTH,
};

const requestId: JsonSchema = {
  type: 'string',
  minLength: 1,
  maxLength: CUSTOMERS_CRUD_MAX_REQUEST_ID_LENGTH,
};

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

function arraySchema(item: JsonSchema, minItems = 0): JsonSchema {
  return {
    type: 'array',
    minItems,
    maxItems: CUSTOMERS_CRUD_MAX_VALUES,
    items: item,
  };
}

const tagSchema: JsonSchema = {
  allOf: [
    objectSchema({ id: positiveId, name: text, color: text }),
    { oneOf: [{ required: ['id'] }, { required: ['name'] }] },
  ],
};

const refEntitySchema = objectSchema(
  { id: positiveId, _links: { type: 'object', maxProperties: 64, additionalProperties: true } },
  ['id'],
);

const customFieldValueSchema = objectSchema(
  {
    enum_code: text,
    enum_id: positiveId,
    value: {
      anyOf: [
        text,
        { type: 'integer', format: 'int32', minimum: -2_147_483_648, maximum: 2_147_483_647 },
        { type: 'boolean' },
      ],
    },
  },
  ['value'],
);

const customFieldSchema: JsonSchema = {
  allOf: [
    objectSchema(
      {
        field_code: text,
        field_id: positiveId,
        values: arraySchema(customFieldValueSchema),
      },
      ['values'],
    ),
    { oneOf: [{ required: ['field_id'] }, { required: ['field_code'] }] },
  ],
};

const customFieldsSchema = arraySchema(customFieldSchema);

const createEmbeddedSchema = objectSchema({
  tags: arraySchema(tagSchema),
  segments: arraySchema(refEntitySchema),
});

const updateEmbeddedSchema = objectSchema({
  tags: { anyOf: [arraySchema(tagSchema), { type: 'null' }] },
  segments: { anyOf: [arraySchema(refEntitySchema), { type: 'null' }] },
});

const createProperties: Readonly<Record<string, JsonSchema>> = {
  request_id: requestId,
  name: text,
  next_price: signedInteger,
  next_date: timestamp,
  periodicity: nonNegativeId,
  created_by: nonNegativeId,
  updated_by: nonNegativeId,
  created_at: timestamp,
  status_id: nonNegativeId,
  responsible_user_id: nonNegativeId,
  main_user_id: nonNegativeId,
  custom_fields_values: customFieldsSchema,
  tags_to_add: arraySchema(tagSchema),
  _embedded: createEmbeddedSchema,
};

const updateProperties: Readonly<Record<string, JsonSchema>> = {
  id: positiveId,
  name: text,
  next_price: signedInteger,
  next_date: timestamp,
  periodicity: nonNegativeId,
  updated_by: nonNegativeId,
  updated_at: timestamp,
  status_id: nonNegativeId,
  responsible_user_id: nonNegativeId,
  main_user_id: nonNegativeId,
  custom_fields_values: customFieldsSchema,
  tags_to_add: arraySchema(tagSchema),
  tags_to_delete: arraySchema(tagSchema),
  _embedded: updateEmbeddedSchema,
};

const updateByIdProperties: Readonly<Record<string, JsonSchema>> = Object.fromEntries(
  Object.entries(updateProperties).filter(([key]) => key !== 'id'),
);

export const customersCreateBodySchema: JsonSchema = {
  type: 'array',
  minItems: 1,
  maxItems: CUSTOMERS_CRUD_BATCH_MAX,
  items: objectSchema(createProperties),
};

export const customersUpdateBodySchema: JsonSchema = {
  type: 'array',
  minItems: 1,
  maxItems: CUSTOMERS_CRUD_BATCH_MAX,
  items: objectSchema(updateProperties, ['id']),
};

export const customersUpdateByIdBodySchema: JsonSchema = objectSchema(updateByIdProperties);

export const customersCreateId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'POST',
  path: '/api/v4/customers',
});

export const customersUpdateId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'PATCH',
  path: '/api/v4/customers',
});

export const customersUpdateByIdId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'PATCH',
  path: '/api/v4/customers/{id}',
});

export const customerCreateId = customersCreateId;
export const customerUpdateId = customersUpdateId;
export const customerUpdateByIdId = customersUpdateByIdId;
export const Customers_create = customersCreateId;
export const Customers_update = customersUpdateId;
export const Customers_updateById = customersUpdateByIdId;

export const customerCrudOperationIds = Object.freeze({
  Customers_create: customersCreateId,
  Customers_update: customersUpdateId,
  Customers_updateById: customersUpdateByIdId,
});
export const customersCrudOperationIds = customerCrudOperationIds;
export const customerOperationIds = customerCrudOperationIds;
export const customersOperationIds = customerCrudOperationIds;

export type CustomerCrudOverlayOperation = {
  readonly id: OperationId;
  readonly rawBody: false;
  readonly requestBodySchema: JsonSchema;
};

export const customerCrudOverlayOperations: Readonly<Record<string, CustomerCrudOverlayOperation>> =
  Object.freeze({
    [customersCreateId]: {
      id: customersCreateId,
      rawBody: false,
      requestBodySchema: customersCreateBodySchema,
    },
    [customersUpdateId]: {
      id: customersUpdateId,
      rawBody: false,
      requestBodySchema: customersUpdateBodySchema,
    },
    [customersUpdateByIdId]: {
      id: customersUpdateByIdId,
      rawBody: false,
      requestBodySchema: customersUpdateByIdBodySchema,
    },
  });

export const customersOverlayProjection = {
  schema_version: 1,
  source_metadata: {
    route_schema: {
      path: 'https://github.com/Hexlet/amocrm-api/blob/5a24b11242c66c5b64e4a0d1c107a45ee9dfbab3/tsp-output/schema/openapi.yaml',
      revision: '5a24b11242c66c5b64e4a0d1c107a45ee9dfbab3',
      role: 'exact customer CRUD routes, methods, operation IDs and response extracts',
    },
    official_models: {
      path: 'https://github.com/Hexlet/amocrm-api/blob/5a24b11242c66c5b64e4a0d1c107a45ee9dfbab3/sections/customers.tsp',
      role: 'customer create/update fields, root arrays and collection responses',
    },
    shared_models: {
      path: 'https://github.com/Hexlet/amocrm-api/blob/5a24b11242c66c5b64e4a0d1c107a45ee9dfbab3/sections/types.tsp',
      role: 'tag, reference entity and custom field value semantics',
    },
    request_behavior: {
      root_array_mutations: true,
      update_by_id_body_excludes_id: true,
      response_shape: 'collection',
    },
    response_behavior: {
      integer_money_fields: ['next_price'],
      integer_money_minimum: 'not-constrained',
      custom_field_value_types: ['string', 'int32', 'boolean'],
    },
    correlation: {
      create_request_id: 'optional-and-generated-when-absent',
      batch_update: 'entity-id-order',
      update_by_id: 'path-id',
    },
    feature_gate: {
      availability: 'feature-gated',
      unavailable_statuses: [402, 403],
      mapping: 'FEATURE_UNAVAILABLE',
    },
    composition: {
      consumer: 'operation registry',
      registry: 'composeCustomerCrudRegistry',
      handlers: 'createCustomerCrudWorkflowHandlers',
    },
  },
  operations: {
    [customersCreateId]: { rawBody: false, requestBodySchema: customersCreateBodySchema },
    [customersUpdateId]: { rawBody: false, requestBodySchema: customersUpdateBodySchema },
    [customersUpdateByIdId]: {
      rawBody: false,
      requestBodySchema: customersUpdateByIdBodySchema,
    },
  },
} as const;

export const customerCrudOverlayProjection = customersOverlayProjection;
export const customerOverlayProjection = customersOverlayProjection;
export const customersOverlayOperations = customerCrudOverlayOperations;
export const customerOverlay = Object.freeze({
  schemaVersion: 1 as const,
  source: 'specs/overlays/customers/crud/operations.json',
  operations: customerCrudOverlayOperations,
});
export const customersOverlay = customerOverlay;
