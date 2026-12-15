import {
  OperationIdSchema,
  operationIdentityFromId,
  RetryPolicySchema,
  type OperationId,
  type RetryPolicy,
} from '../../../contracts/index.js';
import { JsonValueSchema } from '../../../contracts/request.js';
import {
  ERROR_CODES,
  errorResult,
  successResult,
  type NormalizedError,
  type ResultEnvelope,
} from '../../../contracts/result.js';
import { executorError } from '../../../executor/errors.js';
import type { CustomWorkflowHandler, ExecutorTransport } from '../../../executor/types.js';
import type {
  JsonSchema,
  Registry,
  RegistryOperation,
  RegistryParameter,
  RegistryRequestBody,
  RegistryResponseProjection,
  ValidationResult,
} from '../../../registry/types.js';
import { validateJsonValue } from '../../../registry/validator.js';
import type { AccountId } from '../../../contracts/account.js';
import type { BoundedHttpResponse, TransportRequest } from '../../../transport/client.js';
import { eventOverlayOperationIds, eventOverlayOperations } from './overlay.js';

const MAX_SAFE_ID = Number.MAX_SAFE_INTEGER;
const MAX_FILTER_IDS = 10;
const MAX_EVENT_ID_LENGTH = 128;
const JSON_MEDIA_TYPE = 'application/hal+json';
const EVENTS_PATH = '/api/v4/events';

const EVENT_TYPES = [
  'lead_added',
  'lead_deleted',
  'lead_restored',
  'lead_status_changed',
  'lead_linked',
  'lead_unlinked',
  'contact_added',
  'contact_deleted',
  'contact_restored',
  'contact_linked',
  'contact_unlinked',
  'company_added',
  'company_deleted',
  'company_restored',
  'company_linked',
  'company_unlinked',
  'customer_added',
  'customer_deleted',
  'customer_status_changed',
  'customer_linked',
  'customer_unlinked',
  'task_added',
  'task_deleted',
  'task_completed',
  'task_type_changed',
  'task_text_changed',
  'task_deadline_changed',
  'task_result_added',
  'incoming_call',
  'outgoing_call',
  'incoming_chat_message',
  'outgoing_chat_message',
  'entity_direct_message',
  'incoming_sms',
  'outgoing_sms',
  'entity_tag_added',
  'entity_tag_deleted',
  'entity_linked',
  'entity_unlinked',
  'sale_field_changed',
  'name_field_changed',
  'ltv_field_changed',
  'custom_field_value_changed',
  'entity_responsible_changed',
  'robot_replied',
  'intent_identified',
  'nps_rate_added',
  'link_followed',
  'transaction_added',
  'common_note_added',
  'common_note_deleted',
  'attachment_note_added',
  'targeting_in_note_added',
  'targeting_out_note_added',
  'geo_note_added',
  'service_note_added',
  'site_visit_note_added',
  'message_to_cashier_note_added',
  'key_action_completed',
  'entity_merged',
] as const;

export const eventTypeKeys = Object.freeze([...EVENT_TYPES]);

export type EventQueryStyle = 'scalar' | 'deep-object';

export type EventOperationDefinition = {
  readonly id: OperationId;
  readonly request: {
    readonly parameters: readonly RegistryParameter[];
    readonly body: RegistryRequestBody | null;
    readonly inputSchema: JsonSchema;
    readonly queryStyle: EventQueryStyle;
  };
  readonly response: RegistryResponseProjection;
};

export type EventsOperationDefinition = EventOperationDefinition;
export type EventResponseValidator = (value: unknown) => ValidationResult;
export type EventWorkflowHandlers = Readonly<Record<string, CustomWorkflowHandler>>;
export type EventsWorkflowHandlers = EventWorkflowHandlers;

function nullable(schema: JsonSchema): JsonSchema {
  return { anyOf: [schema, { type: 'null' }] };
}

function objectSchema(
  properties: Readonly<Record<string, JsonSchema>>,
  required: readonly string[] = [],
  additionalProperties = false,
): JsonSchema {
  return {
    type: 'object',
    properties,
    required,
    additionalProperties,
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

function scalarOrArray(item: JsonSchema, maxItems?: number): JsonSchema {
  return { anyOf: [item, arraySchema(item, 1, maxItems)] };
}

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

const timestampSchema: JsonSchema = {
  type: 'integer',
  format: 'int64',
  minimum: 0,
  maximum: MAX_SAFE_ID,
};

const pageSchema: JsonSchema = {
  type: 'integer',
  format: 'int32',
  minimum: 1,
  maximum: MAX_SAFE_ID,
};

const limitSchema: JsonSchema = {
  type: 'integer',
  format: 'int32',
  minimum: 1,
  maximum: 100,
};

const eventIdSchema: JsonSchema = {
  type: 'string',
  minLength: 1,
  maxLength: MAX_EVENT_ID_LENGTH,
};

const filterTextSchema: JsonSchema = {
  type: 'string',
  minLength: 1,
};

const eventTypeSchema: JsonSchema = {
  anyOf: [
    { type: 'string', enum: [...EVENT_TYPES] },
    { type: 'string', pattern: '^custom_field_[1-9][0-9]*_value_changed$' },
  ],
};

function eventTypeContainingSchema(type: JsonSchema): JsonSchema {
  return {
    anyOf: [type, { type: 'array', items: eventTypeSchema, contains: type, minContains: 1 }],
  };
}

const eventEntitySchema: JsonSchema = {
  anyOf: [
    { type: 'string', enum: ['lead', 'contact', 'company', 'customer', 'task'] },
    { type: 'string', pattern: '^catalog_[1-9][0-9]*$' },
  ],
};

const eventTypeFilterSchema = scalarOrArray(eventTypeSchema);
const eventEntityFilterSchema = scalarOrArray(eventEntitySchema);
const eventEntityForIdFilterSchema = scalarOrArray(eventEntitySchema, 1);
const eventIdFilterSchema = scalarOrArray(eventIdSchema);
const eventUserFilterSchema = scalarOrArray(nonNegativeIdSchema, MAX_FILTER_IDS);
const eventEntityIdFilterSchema = scalarOrArray(positiveIdSchema, MAX_FILTER_IDS);
const valueTextFilterSchema = scalarOrArray(filterTextSchema);

const dateRangeSchema: JsonSchema = {
  type: 'object',
  properties: { from: timestampSchema, to: timestampSchema },
  required: [],
  additionalProperties: false,
  minProperties: 1,
};
const eventCreatedAtFilterSchema: JsonSchema = {
  anyOf: [timestampSchema, dateRangeSchema],
};

const leadStatusValueSchema = objectSchema(
  { pipeline_id: positiveIdSchema, status_id: positiveIdSchema },
  ['pipeline_id', 'status_id'],
  true,
);
const customerStatusValueSchema = objectSchema(
  { status_id: positiveIdSchema },
  ['status_id'],
  true,
);
const valueBeforeAfterObjectSchema: JsonSchema = {
  type: 'object',
  properties: {
    leads_statuses: arraySchema(leadStatusValueSchema),
    customers_statuses: arraySchema(customerStatusValueSchema),
    responsible_user_id: valueTextFilterSchema,
    custom_field_values: valueTextFilterSchema,
    value: valueTextFilterSchema,
  },
  required: [],
  additionalProperties: false,
  minProperties: 1,
};
const eventValueFilterSchema = {
  anyOf: [filterTextSchema, arraySchema(filterTextSchema), valueBeforeAfterObjectSchema],
};

const eventFilterBaseSchema: JsonSchema = {
  type: 'object',
  properties: {
    id: eventIdFilterSchema,
    created_at: eventCreatedAtFilterSchema,
    created_by: eventUserFilterSchema,
    entity: eventEntityFilterSchema,
    entity_id: eventEntityIdFilterSchema,
    type: eventTypeFilterSchema,
    value_before: eventValueFilterSchema,
    value_after: eventValueFilterSchema,
  },
  required: [],
  additionalProperties: false,
  dependentRequired: { entity_id: ['entity'] },
  dependentSchemas: {
    entity_id: { properties: { entity: eventEntityForIdFilterSchema } },
  },
};

const customFieldValueEventTypeSchema: JsonSchema = {
  type: 'string',
  pattern: '^custom_field_[1-9][0-9]*_value_changed$',
};
const supportedValueEventTypeSchema: JsonSchema = {
  anyOf: [
    { const: 'nps_rate_added' },
    { const: 'sale_field_changed' },
    { const: 'name_field_changed' },
    { const: 'ltv_field_changed' },
    { const: 'custom_field_value_changed' },
  ],
};

const eventFilterSchema: JsonSchema = {
  allOf: [
    eventFilterBaseSchema,
    {
      if: {
        required: ['value_before'],
        properties: { value_before: { type: 'object', required: ['leads_statuses'] } },
      },
      then: {
        required: ['type'],
        properties: { type: eventTypeContainingSchema({ const: 'lead_status_changed' }) },
      },
    },
    {
      if: {
        required: ['value_after'],
        properties: { value_after: { type: 'object', required: ['leads_statuses'] } },
      },
      then: {
        required: ['type'],
        properties: { type: eventTypeContainingSchema({ const: 'lead_status_changed' }) },
      },
    },
    {
      if: {
        required: ['value_before'],
        properties: { value_before: { type: 'object', required: ['customers_statuses'] } },
      },
      then: {
        required: ['type'],
        properties: { type: eventTypeContainingSchema({ const: 'customer_status_changed' }) },
      },
    },
    {
      if: {
        required: ['value_after'],
        properties: { value_after: { type: 'object', required: ['customers_statuses'] } },
      },
      then: {
        required: ['type'],
        properties: { type: eventTypeContainingSchema({ const: 'customer_status_changed' }) },
      },
    },
    {
      if: {
        required: ['value_before'],
        properties: { value_before: { type: 'object', required: ['responsible_user_id'] } },
      },
      then: {
        required: ['type'],
        properties: { type: eventTypeContainingSchema({ const: 'entity_responsible_changed' }) },
      },
    },
    {
      if: {
        required: ['value_after'],
        properties: { value_after: { type: 'object', required: ['responsible_user_id'] } },
      },
      then: {
        required: ['type'],
        properties: { type: eventTypeContainingSchema({ const: 'entity_responsible_changed' }) },
      },
    },
    {
      if: {
        required: ['value_before'],
        properties: { value_before: { type: 'object', required: ['custom_field_values'] } },
      },
      then: {
        required: ['type'],
        properties: { type: eventTypeContainingSchema(customFieldValueEventTypeSchema) },
      },
    },
    {
      if: {
        required: ['value_after'],
        properties: { value_after: { type: 'object', required: ['custom_field_values'] } },
      },
      then: {
        required: ['type'],
        properties: { type: eventTypeContainingSchema(customFieldValueEventTypeSchema) },
      },
    },
    {
      if: {
        required: ['value_before'],
        properties: { value_before: { type: 'object', required: ['value'] } },
      },
      then: {
        required: ['type'],
        properties: {
          type: {
            anyOf: [
              supportedValueEventTypeSchema,
              {
                type: 'array',
                items: eventTypeSchema,
                contains: supportedValueEventTypeSchema,
                minContains: 1,
              },
            ],
          },
        },
      },
    },
    {
      if: {
        required: ['value_after'],
        properties: { value_after: { type: 'object', required: ['value'] } },
      },
      then: {
        required: ['type'],
        properties: {
          type: {
            anyOf: [
              supportedValueEventTypeSchema,
              {
                type: 'array',
                items: eventTypeSchema,
                contains: supportedValueEventTypeSchema,
                minContains: 1,
              },
            ],
          },
        },
      },
    },
  ],
};

const withSchema: JsonSchema = { type: 'string', minLength: 1 };
const languageCodeSchema: JsonSchema = {
  type: 'string',
  enum: ['en', 'es', 'ru', 'pt'],
};

const listParameters: readonly RegistryParameter[] = [
  {
    name: 'filter',
    location: 'query',
    required: false,
    repeated: false,
    nullable: false,
    schema: eventFilterSchema,
  },
  {
    name: 'limit',
    location: 'query',
    required: false,
    repeated: false,
    nullable: false,
    schema: limitSchema,
  },
  {
    name: 'page',
    location: 'query',
    required: false,
    repeated: false,
    nullable: false,
    schema: pageSchema,
  },
  {
    name: 'with',
    location: 'query',
    required: false,
    repeated: false,
    nullable: false,
    schema: withSchema,
  },
];

const eventIdPathParameter: RegistryParameter = {
  name: 'id',
  location: 'path',
  required: true,
  repeated: false,
  nullable: false,
  schema: eventIdSchema,
};

const eventValueObjectSchema: JsonSchema = objectSchema(
  {
    task: objectSchema({ id: positiveIdSchema, text: { type: 'string' } }, [], true),
    helpbot: objectSchema({ id: positiveIdSchema }, [], true),
    transaction: objectSchema({ id: positiveIdSchema }, [], true),
    note: objectSchema({ id: positiveIdSchema }, [], true),
    nps: objectSchema({ rate: { type: 'integer', minimum: 0, maximum: 10 } }, [], true),
    message: objectSchema(
      {
        id: eventIdSchema,
        text: { type: 'string' },
        origin: { type: 'string' },
        author_id: nonNegativeIdSchema,
        talk_id: nonNegativeIdSchema,
      },
      [],
      true,
    ),
    tag: objectSchema({ name: { type: 'string' } }, [], true),
    lead_status: objectSchema({ id: positiveIdSchema, pipeline_id: positiveIdSchema }, [], true),
    customer_status: objectSchema({ id: positiveIdSchema }, [], true),
    responsible_user: objectSchema({ id: nonNegativeIdSchema }, [], true),
    task_deadline: objectSchema({ timestamp: timestampSchema }, [], true),
    task_type: objectSchema({ id: positiveIdSchema }, [], true),
    custom_field_value: objectSchema(
      {
        field_id: positiveIdSchema,
        field_type: nonNegativeIdSchema,
        enum_id: nullable(positiveIdSchema),
        text: { type: 'string' },
      },
      [],
      true,
    ),
    link: objectSchema(
      {
        entity: objectSchema(
          { id: positiveIdSchema, type: { type: 'string', minLength: 1 } },
          [],
          true,
        ),
      },
      [],
      true,
    ),
    unlink: objectSchema(
      {
        entity: objectSchema(
          { id: positiveIdSchema, type: { type: 'string', minLength: 1 } },
          [],
          true,
        ),
      },
      [],
      true,
    ),
  },
  [],
  true,
);

const eventItemResponseProperties: Readonly<Record<string, JsonSchema>> = {
  _embedded: nullable(objectSchema({}, [], true)),
  _links: nullable(objectSchema({}, [], true)),
  account_id: nullable(positiveIdSchema),
  created_at: nullable(timestampSchema),
  created_by: nullable(nonNegativeIdSchema),
  entity_id: nullable(positiveIdSchema),
  entity_type: nullable({ type: 'string', minLength: 1 }),
  id: nullable(eventIdSchema),
  type: nullable({ type: 'string', minLength: 1 }),
  value_after: nullable(arraySchema(eventValueObjectSchema, 0)),
  value_before: nullable(arraySchema(eventValueObjectSchema, 0)),
};

const eventItemResponseSchema = objectSchema(eventItemResponseProperties, [], true);
const eventCollectionResponseSchema = objectSchema(
  {
    _embedded: nullable(
      objectSchema({ events: nullable(arraySchema(eventItemResponseSchema, 0)) }, [], true),
    ),
    _links: nullable(objectSchema({}, [], true)),
    _page: nullable(pageSchema),
  },
  [],
  true,
);
const eventEntityResponseSchema = eventItemResponseSchema;

const eventTypeItemResponseSchema = objectSchema(
  {
    key: { type: 'string', minLength: 1 },
    type: nonNegativeIdSchema,
    lang: { type: 'string', minLength: 1 },
  },
  [],
  true,
);
const eventTypesEmbeddedResponseSchema = objectSchema(
  { events_types: arraySchema(eventTypeItemResponseSchema, 0) },
  ['events_types'],
  true,
);
const eventTypesResponseSchema = objectSchema(
  {
    _embedded: eventTypesEmbeddedResponseSchema,
    _links: nullable(objectSchema({}, [], true)),
    _page: nullable(pageSchema),
    _total_items: nullable(nonNegativeIdSchema),
  },
  ['_embedded'],
  true,
);

const eventListId = eventOverlayOperationIds.Events_list;
const eventGetByIdId = eventOverlayOperationIds.Events_getById;
const eventListTypesId = eventOverlayOperationIds.Events_listTypes;

const readInputSchema = objectSchema(
  Object.fromEntries(listParameters.map((parameter) => [parameter.name, parameter.schema])),
);
const getByIdInputSchema = objectSchema({ id: eventIdSchema, with: withSchema }, ['id']);
const listTypesInputSchema = objectSchema({ language_code: languageCodeSchema });

const eventDefinitions: readonly EventOperationDefinition[] = [
  {
    id: eventListId,
    request: {
      parameters: listParameters,
      body: null,
      inputSchema: readInputSchema,
      queryStyle: 'deep-object',
    },
    response: { mediaType: JSON_MEDIA_TYPE, schema: eventCollectionResponseSchema },
  },
  {
    id: eventGetByIdId,
    request: {
      parameters: [
        eventIdPathParameter,
        {
          name: 'with',
          location: 'query',
          required: false,
          repeated: false,
          nullable: false,
          schema: withSchema,
        },
      ],
      body: null,
      inputSchema: getByIdInputSchema,
      queryStyle: 'scalar',
    },
    response: { mediaType: JSON_MEDIA_TYPE, schema: eventEntityResponseSchema },
  },
  {
    id: eventListTypesId,
    request: {
      parameters: [
        {
          name: 'language_code',
          location: 'query',
          required: false,
          repeated: false,
          nullable: false,
          schema: languageCodeSchema,
        },
      ],
      body: null,
      inputSchema: listTypesInputSchema,
      queryStyle: 'scalar',
    },
    response: { mediaType: JSON_MEDIA_TYPE, schema: eventTypesResponseSchema },
  },
];

function keyed<T extends { readonly id: string }>(
  items: readonly T[],
): Readonly<Record<string, T>> {
  const result: Record<string, T> = {};
  for (const item of items) result[item.id] = item;
  return Object.freeze(result);
}

export const eventOperationDefinitions = keyed(eventDefinitions);
export const eventsOperationDefinitions = eventOperationDefinitions;

const argumentSchemas: Record<string, JsonSchema> = {};
const responseValidators: Record<string, EventResponseValidator> = {};
for (const definition of eventDefinitions) {
  argumentSchemas[definition.id] = definition.request.inputSchema;
  responseValidators[definition.id] = (value) =>
    validateJsonValue(value, definition.response.schema);
}
export const eventArgumentSchemas = Object.freeze(argumentSchemas);
export const eventsArgumentSchemas = eventArgumentSchemas;
export const eventResponseValidators = Object.freeze(responseValidators);
export const eventsResponseValidators = eventResponseValidators;

export const eventOperationIds = Object.freeze({
  Events_list: eventListId,
  Events_getById: eventGetByIdId,
  Events_listTypes: eventListTypesId,
});
export const eventsOperationIds = eventOperationIds;

export function eventOperationDefinition(operationId: unknown): EventOperationDefinition {
  const parsed = OperationIdSchema.safeParse(operationId);
  if (!parsed.success) throw new TypeError('event operation ID is invalid');
  const definition = eventOperationDefinitions[parsed.data];
  if (definition === undefined)
    throw new TypeError(`event operation is not defined: ${parsed.data}`);
  return definition;
}
export const eventsOperationDefinition = eventOperationDefinition;

export function composeEventOperation(
  operation: RegistryOperation,
  definition: EventOperationDefinition,
): RegistryOperation {
  if (operation.metadata.id !== definition.id) {
    throw new Error(`event operation definition does not match ${operation.metadata.id}`);
  }
  const identity = operationIdentityFromId(definition.id);
  if (
    identity.product !== 'amocrm' ||
    identity.service !== 'crm' ||
    identity.method !== 'GET' ||
    !identity.path.startsWith(EVENTS_PATH)
  ) {
    throw new Error(`event operation path is not owned by events: ${definition.id}`);
  }
  return {
    ...operation,
    metadata: {
      ...operation.metadata,
      implementation: 'custom-workflow',
      verification: 'wire-tested',
    },
    request: {
      ...operation.request,
      parameters: definition.request.parameters,
      body: definition.request.body,
      inputSchema: definition.request.inputSchema,
    },
    response: definition.response,
  };
}

export function composeEventRegistry(registry: Registry): Registry {
  const operations: Record<string, RegistryOperation> = { ...registry.operations };
  for (const definition of eventDefinitions) {
    const overlay = eventOverlayOperations[definition.id];
    if (overlay === undefined || overlay.id !== definition.id || overlay.rawBody !== false) {
      throw new Error(`event overlay projection is missing: ${definition.id}`);
    }
    const operation = operations[definition.id];
    if (operation === undefined) throw new Error(`event operation is missing: ${definition.id}`);
    operations[definition.id] = composeEventOperation(operation, definition);
  }
  return { ...registry, operations };
}
export const composeEventsRegistry = composeEventRegistry;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function scalarQueryValue(value: unknown, name: string): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value === 'boolean') return String(value);
  throw new TypeError(`query parameter ${name} must be scalar`);
}

function isCommaSeparatedValuePath(name: string): boolean {
  return name.endsWith('[responsible_user_id]') || name.endsWith('[custom_field_values]');
}

function appendDeepQuery(search: URLSearchParams, name: string, value: unknown): void {
  if (Array.isArray(value) && isCommaSeparatedValuePath(name)) {
    search.append(name, value.map((item) => scalarQueryValue(item, name)).join(','));
    return;
  }
  if (Array.isArray(value)) {
    const indexed = value.some(isRecord);
    value.forEach((item, index) => {
      appendDeepQuery(search, indexed ? `${name}[${index}]` : `${name}[]`, item);
    });
    return;
  }
  if (isRecord(value)) {
    for (const key of Object.keys(value).sort()) {
      appendDeepQuery(search, `${name}[${key}]`, value[key]);
    }
    return;
  }
  if (value === null) {
    search.append(name, '');
    return;
  }
  search.append(name, scalarQueryValue(value, name));
}

function compilePath(
  definition: EventOperationDefinition,
  argumentsValue: Record<string, unknown>,
): string {
  let path = operationIdentityFromId(definition.id).path;
  for (const parameter of definition.request.parameters) {
    if (parameter.location !== 'path') continue;
    const value = argumentsValue[parameter.name];
    if (typeof value !== 'string' || value.length === 0 || value.length > MAX_EVENT_ID_LENGTH) {
      throw new TypeError(`path parameter ${parameter.name} must be a non-empty safe string`);
    }
    path = path.replaceAll(`{${parameter.name}}`, encodeURIComponent(value));
  }
  if (path.includes('{') || path.includes('}'))
    throw new TypeError('event operation path is unresolved');
  return path;
}

function filterValues(value: unknown): readonly Record<string, unknown>[] {
  if (!isRecord(value)) return [];
  return [value];
}

function filterTypes(value: unknown): readonly string[] {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.filter((item): item is string => typeof item === 'string');
  return [];
}

function assertValueFilterTypes(filter: Record<string, unknown>): void {
  const types = filterTypes(filter['type']);
  const valueFilters = [filter['value_before'], filter['value_after']];
  for (const value of valueFilters) {
    for (const entry of filterValues(value)) {
      if (Object.hasOwn(entry, 'leads_statuses') && !types.includes('lead_status_changed')) {
        throw new TypeError('leads_statuses value filters require lead_status_changed');
      }
      if (
        Object.hasOwn(entry, 'customers_statuses') &&
        !types.includes('customer_status_changed')
      ) {
        throw new TypeError('customers_statuses value filters require customer_status_changed');
      }
      if (
        Object.hasOwn(entry, 'responsible_user_id') &&
        !types.includes('entity_responsible_changed')
      ) {
        throw new TypeError('responsible_user_id value filters require entity_responsible_changed');
      }
      if (Object.hasOwn(entry, 'custom_field_values')) {
        if (
          types.length !== 1 ||
          !/^custom_field_(?:[1-9][0-9]*)_value_changed$/u.test(types[0] ?? '')
        ) {
          throw new TypeError(
            'custom_field_values value filters require one custom field event type',
          );
        }
      }
      if (Object.hasOwn(entry, 'value')) {
        const supported = new Set([
          'nps_rate_added',
          'sale_field_changed',
          'name_field_changed',
          'ltv_field_changed',
          'custom_field_value_changed',
        ]);
        if (types.length !== 1 || !supported.has(types[0] ?? '')) {
          throw new TypeError('value filters require one supported value event type');
        }
      }
    }
  }
}

function assertEventCrossFields(argumentsValue: Record<string, unknown>): void {
  const filter = argumentsValue['filter'];
  if (!isRecord(filter)) return;
  const entityIds = filter['entity_id'];
  if (entityIds !== undefined) {
    const entities = Array.isArray(filter['entity']) ? filter['entity'] : [filter['entity']];
    if (entities.length !== 1) {
      throw new TypeError('event entity_id filters require exactly one entity type');
    }
    if (Array.isArray(entityIds) && entityIds.length > MAX_FILTER_IDS) {
      throw new TypeError(`event entity_id filters support at most ${MAX_FILTER_IDS} IDs`);
    }
  }
  const createdAt = filter['created_at'];
  if (isRecord(createdAt)) {
    const from = createdAt['from'];
    const to = createdAt['to'];
    if (typeof from === 'number' && typeof to === 'number' && from > to) {
      throw new TypeError('event created_at filter range is reversed');
    }
  }
  assertValueFilterTypes(filter);
}

export function compileEventRequest(
  operationId: unknown,
  argumentsValue: unknown,
  accountId: AccountId,
  signal: AbortSignal,
): TransportRequest {
  const definition = eventOperationDefinition(operationId);
  const validation = validateJsonValue(argumentsValue, definition.request.inputSchema);
  if (!validation.success || !isRecord(argumentsValue)) {
    throw new TypeError('event arguments are invalid');
  }
  assertEventCrossFields(argumentsValue);
  const query = new URLSearchParams();
  for (const parameter of definition.request.parameters) {
    if (parameter.location !== 'query') continue;
    const value = argumentsValue[parameter.name];
    if (value === undefined) continue;
    appendDeepQuery(query, parameter.name, value);
  }
  return {
    accountId,
    method: 'GET',
    path: compilePath(definition, argumentsValue),
    effect: 'read',
    operationId: definition.id,
    signal,
    headers: { accept: definition.response.mediaType },
    retryPolicy: readRetryPolicy,
    ...(query.size === 0 ? {} : { query }),
  };
}

const readRetryPolicy: RetryPolicy = Object.freeze(
  RetryPolicySchema.parse({
    mode: 'safe-only',
    maxAttempts: 3,
    totalDeadlineMs: 30_000,
    baseDelayMs: 100,
    maxDelayMs: 1_000,
    retryableMethods: ['GET'],
    retryableEffects: ['read'],
    retryableStatusCodes: [408, 429, 500, 502, 503, 504],
    honorRetryAfter: true,
  }),
);

function jsonMediaType(mediaType: string | null | undefined): boolean {
  if (mediaType === null || mediaType === undefined) return false;
  const value = mediaType.toLowerCase().split(';', 1)[0] ?? '';
  return value === 'application/json' || value.endsWith('+json');
}

function responseError(response: BoundedHttpResponse): NormalizedError | undefined {
  if (response.status >= 200 && response.status < 300) return undefined;
  if (response.status === 401 || response.status === 403) {
    return executorError(
      ERROR_CODES.AUTHENTICATION_ERROR,
      'never',
      response.status,
      'upstream-authentication',
    );
  }
  if (response.status === 402) {
    return executorError(
      ERROR_CODES.FEATURE_UNAVAILABLE,
      'never',
      response.status,
      'upstream-feature-unavailable',
    );
  }
  if (response.status === 408) {
    return executorError(ERROR_CODES.TIMEOUT, 'safe', response.status, 'upstream-timeout');
  }
  if (response.status === 429) {
    return executorError(ERROR_CODES.THROTTLED, 'safe', response.status, 'upstream-throttled');
  }
  return executorError(ERROR_CODES.UPSTREAM_FAILURE, 'never', response.status, 'upstream-status');
}

export function parseEventResponse(
  operationId: unknown,
  response: BoundedHttpResponse,
): ResultEnvelope {
  const definition = eventOperationDefinition(operationId);
  const error = responseError(response);
  if (error !== undefined) return errorResult(definition.id, error);
  if (response.body.byteLength === 0) return successResult(definition.id);
  const contentType = response.headers.get('content-type');
  if (contentType !== null && !jsonMediaType(contentType)) {
    return errorResult(
      definition.id,
      executorError(
        ERROR_CODES.UPSTREAM_FAILURE,
        'never',
        response.status,
        'response-media-type-invalid',
      ),
    );
  }
  let value: unknown;
  try {
    value = response.json();
  } catch {
    return errorResult(
      definition.id,
      executorError(
        ERROR_CODES.UPSTREAM_FAILURE,
        'never',
        response.status,
        'response-json-invalid',
      ),
    );
  }
  const validation = eventResponseValidators[definition.id]?.(value);
  if (validation === undefined || !validation.success) {
    return errorResult(
      definition.id,
      executorError(
        ERROR_CODES.UPSTREAM_FAILURE,
        'never',
        response.status,
        'response-schema-invalid',
      ),
    );
  }
  const parsed = JsonValueSchema.safeParse(value);
  if (!parsed.success) {
    return errorResult(
      definition.id,
      executorError(
        ERROR_CODES.UPSTREAM_FAILURE,
        'never',
        response.status,
        'response-value-invalid',
      ),
    );
  }
  return successResult(definition.id, parsed.data);
}

export function createEventWorkflowHandlers(transport: ExecutorTransport): EventWorkflowHandlers {
  const handlers: Record<string, CustomWorkflowHandler> = {};
  for (const definition of eventDefinitions) {
    handlers[definition.id] = async ({
      arguments: argumentsValue,
      accountId,
      signal,
      observer,
    }) => {
      const request = compileEventRequest(definition.id, argumentsValue, accountId, signal);
      const response = await transport.request(request, observer);
      return {
        result: parseEventResponse(definition.id, response),
        dispatched: true,
      };
    };
  }
  return Object.freeze(handlers);
}

export const createEventsWorkflowHandlers = createEventWorkflowHandlers;

export type EventComposition = {
  readonly registry: Registry;
  readonly customWorkflowHandlers: EventWorkflowHandlers;
};
export type EventsComposition = EventComposition;

export function composeEvents(registry: Registry, transport: ExecutorTransport): EventComposition {
  return Object.freeze({
    registry: composeEventRegistry(registry),
    customWorkflowHandlers: createEventWorkflowHandlers(transport),
  });
}
