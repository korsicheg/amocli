import {
  canonicalOperationId,
  OperationIdSchema,
  operationIdentityFromId,
  type OperationId,
} from '../../contracts/operation.js';
import { JsonValueSchema } from '../../contracts/request.js';
import {
  ERROR_CODES,
  errorResult,
  successResult,
  type NormalizedError,
  type ResultEnvelope,
} from '../../contracts/result.js';
import { executorError } from '../../executor/errors.js';
import type { CustomWorkflowHandler, ExecutorTransport } from '../../executor/types.js';
import type {
  JsonSchema,
  Registry,
  RegistryOperation,
  RegistryParameter,
  RegistryResponseProjection,
  ValidationResult,
} from '../../registry/types.js';
import { validateJsonValue } from '../../registry/validator.js';
import type { AccountId } from '../../contracts/account.js';
import type { BoundedHttpResponse, TransportRequest } from '../../transport/client.js';

const MAX_SAFE_ID = Number.MAX_SAFE_INTEGER;

export type CoreReadQueryStyle = 'scalar' | 'deep-object';

export type CoreReadOperationDefinition = {
  readonly id: OperationId;
  readonly request: {
    readonly parameters: readonly RegistryParameter[];
    readonly inputSchema: JsonSchema;
    readonly queryStyle: CoreReadQueryStyle;
  };
  readonly response: RegistryResponseProjection;
};

export type CoreReadResponseValidator = (value: unknown) => ValidationResult;
export type CoreReadWorkflowHandlers = Readonly<Record<string, CustomWorkflowHandler>>;

const positiveIdSchema: JsonSchema = {
  type: 'integer',
  format: 'int64',
  minimum: 1,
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
  maximum: 250,
};

const scalarQuerySchema: JsonSchema = { type: 'string', minLength: 1 };
const queryObjectSchema: JsonSchema = { type: 'object', additionalProperties: true };
const queryTextOrIdSchema: JsonSchema = {
  anyOf: [
    { type: 'string', minLength: 1 },
    { type: 'integer', format: 'int64', minimum: 0, maximum: MAX_SAFE_ID },
  ],
};

const nullableStringSchema: JsonSchema = {
  anyOf: [{ type: 'string' }, { type: 'null' }],
};

const nullableIntegerSchema: JsonSchema = {
  anyOf: [{ type: 'integer' }, { type: 'null' }],
};

const nullableBooleanSchema: JsonSchema = {
  anyOf: [{ type: 'boolean' }, { type: 'null' }],
};

const permissiveObjectSchema: JsonSchema = {
  type: 'object',
  additionalProperties: true,
};

const halLinksSchema: JsonSchema = {
  type: 'object',
  additionalProperties: true,
};

const halEmbeddedSchema: JsonSchema = {
  type: 'object',
  additionalProperties: true,
};

const entityProperties: Readonly<Record<string, JsonSchema>> = {
  _embedded: halEmbeddedSchema,
  _links: halLinksSchema,
  account_id: nullableIntegerSchema,
  closest_task_at: nullableIntegerSchema,
  created_at: nullableIntegerSchema,
  created_by: nullableIntegerSchema,
  custom_fields_values: { anyOf: [permissiveObjectSchema, { type: 'array' }, { type: 'null' }] },
  first_name: nullableStringSchema,
  group_id: nullableIntegerSchema,
  id: nullableIntegerSchema,
  is_archive: nullableBooleanSchema,
  is_deleted: nullableBooleanSchema,
  is_main: nullableBooleanSchema,
  is_unsorted: nullableBooleanSchema,
  last_name: nullableStringSchema,
  name: nullableStringSchema,
  pipeline_id: nullableIntegerSchema,
  responsible_user_id: nullableIntegerSchema,
  sort: nullableIntegerSchema,
  status_id: nullableIntegerSchema,
  updated_at: nullableIntegerSchema,
  updated_by: nullableIntegerSchema,
};

const entityResponseSchema: JsonSchema = {
  type: 'object',
  properties: entityProperties,
  additionalProperties: true,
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

function readInputSchema(
  properties: Readonly<Record<string, JsonSchema>>,
  required: readonly string[] = [],
): JsonSchema {
  return objectSchema(properties, required);
}

function queryParameter(name: string, schema: JsonSchema): RegistryParameter {
  return {
    name,
    location: 'query',
    required: false,
    repeated: false,
    nullable: false,
    schema,
  };
}

function pathParameter(name: string, schema: JsonSchema): RegistryParameter {
  return {
    name,
    location: 'path',
    required: true,
    repeated: false,
    nullable: false,
    schema,
  };
}

function halEntityResponse(
  properties: Readonly<Record<string, JsonSchema>> = entityProperties,
): RegistryResponseProjection {
  return {
    mediaType: 'application/json',
    schema: {
      type: 'object',
      properties,
      additionalProperties: true,
    },
  };
}

function halCollectionResponse(
  collection: string,
  itemSchema: JsonSchema = entityResponseSchema,
): RegistryResponseProjection {
  return {
    mediaType: 'application/json',
    schema: {
      type: 'object',
      properties: {
        _embedded: {
          type: 'object',
          properties: {
            [collection]: {
              type: 'array',
              items: itemSchema,
            },
          },
          additionalProperties: true,
        },
        _links: halLinksSchema,
        _page: { anyOf: [{ type: 'integer' }, { type: 'null' }] },
      },
      additionalProperties: true,
    },
  };
}

const leadResponseProperties: Readonly<Record<string, JsonSchema>> = {
  ...entityProperties,
  closed_at: nullableIntegerSchema,
  labor_cost: nullableIntegerSchema,
  loss_reason_id: nullableIntegerSchema,
  price: nullableIntegerSchema,
  score: nullableIntegerSchema,
  source_id: nullableIntegerSchema,
};

const contactResponseProperties: Readonly<Record<string, JsonSchema>> = {
  ...entityProperties,
};

const companyResponseProperties: Readonly<Record<string, JsonSchema>> = {
  ...entityProperties,
};

const pipelineResponseProperties: Readonly<Record<string, JsonSchema>> = {
  _embedded: halEmbeddedSchema,
  _links: halLinksSchema,
  account_id: nullableIntegerSchema,
  id: nullableIntegerSchema,
  is_archive: nullableBooleanSchema,
  is_main: nullableBooleanSchema,
  is_unsorted_on: nullableBooleanSchema,
  name: nullableStringSchema,
  sort: nullableIntegerSchema,
};

const statusResponseProperties: Readonly<Record<string, JsonSchema>> = {
  _links: halLinksSchema,
  account_id: nullableIntegerSchema,
  color: nullableStringSchema,
  descriptions: { anyOf: [{ type: 'array' }, { type: 'null' }] },
  id: nullableIntegerSchema,
  is_editable: nullableBooleanSchema,
  name: nullableStringSchema,
  pipeline_id: nullableIntegerSchema,
  sort: nullableIntegerSchema,
  type: nullableIntegerSchema,
};

const leadListProperties = {
  filter: queryObjectSchema,
  limit: limitSchema,
  order: queryObjectSchema,
  page: pageSchema,
  query: queryTextOrIdSchema,
  with: scalarQuerySchema,
};

const listParameters = [
  queryParameter('filter', queryObjectSchema),
  queryParameter('limit', limitSchema),
  queryParameter('order', queryObjectSchema),
  queryParameter('page', pageSchema),
  queryParameter('query', queryTextOrIdSchema),
  queryParameter('with', scalarQuerySchema),
] as const;

const readDefinitions: readonly CoreReadOperationDefinition[] = [
  {
    id: canonicalOperationId({
      product: 'amocrm',
      service: 'crm',
      method: 'GET',
      path: '/api/v4/account',
    }),
    request: {
      parameters: [queryParameter('with', scalarQuerySchema)],
      inputSchema: readInputSchema({ with: scalarQuerySchema }),
      queryStyle: 'scalar',
    },
    response: halEntityResponse({
      _embedded: halEmbeddedSchema,
      _links: halLinksSchema,
      amojo_id: nullableStringSchema,
      country: nullableStringSchema,
      created_at: nullableIntegerSchema,
      created_by: nullableIntegerSchema,
      currency: nullableStringSchema,
      currency_symbol: nullableStringSchema,
      current_user_id: nullableIntegerSchema,
      id: nullableIntegerSchema,
      name: nullableStringSchema,
      subdomain: nullableStringSchema,
      updated_at: nullableIntegerSchema,
      updated_by: nullableIntegerSchema,
      uuid: nullableStringSchema,
    }),
  },
  {
    id: canonicalOperationId({
      product: 'amocrm',
      service: 'crm',
      method: 'GET',
      path: '/api/v4/leads',
    }),
    request: {
      parameters: listParameters,
      inputSchema: readInputSchema(leadListProperties),
      queryStyle: 'deep-object',
    },
    response: halCollectionResponse('leads', {
      type: 'object',
      properties: leadResponseProperties,
      additionalProperties: true,
    }),
  },
  {
    id: canonicalOperationId({
      product: 'amocrm',
      service: 'crm',
      method: 'GET',
      path: '/api/v4/leads/{id}',
    }),
    request: {
      parameters: [
        pathParameter('id', positiveIdSchema),
        queryParameter('with', scalarQuerySchema),
      ],
      inputSchema: readInputSchema({ id: positiveIdSchema, with: scalarQuerySchema }, ['id']),
      queryStyle: 'scalar',
    },
    response: halEntityResponse(leadResponseProperties),
  },
  {
    id: canonicalOperationId({
      product: 'amocrm',
      service: 'crm',
      method: 'GET',
      path: '/api/v4/contacts',
    }),
    request: {
      parameters: listParameters,
      inputSchema: readInputSchema(leadListProperties),
      queryStyle: 'deep-object',
    },
    response: halCollectionResponse('contacts', {
      type: 'object',
      properties: contactResponseProperties,
      additionalProperties: true,
    }),
  },
  {
    id: canonicalOperationId({
      product: 'amocrm',
      service: 'crm',
      method: 'GET',
      path: '/api/v4/contacts/{id}',
    }),
    request: {
      parameters: [
        pathParameter('id', positiveIdSchema),
        queryParameter('with', scalarQuerySchema),
      ],
      inputSchema: readInputSchema({ id: positiveIdSchema, with: scalarQuerySchema }, ['id']),
      queryStyle: 'scalar',
    },
    response: halEntityResponse(contactResponseProperties),
  },
  {
    id: canonicalOperationId({
      product: 'amocrm',
      service: 'crm',
      method: 'GET',
      path: '/api/v4/companies',
    }),
    request: {
      parameters: listParameters,
      inputSchema: readInputSchema(leadListProperties),
      queryStyle: 'deep-object',
    },
    response: halCollectionResponse('companies', {
      type: 'object',
      properties: companyResponseProperties,
      additionalProperties: true,
    }),
  },
  {
    id: canonicalOperationId({
      product: 'amocrm',
      service: 'crm',
      method: 'GET',
      path: '/api/v4/companies/{id}',
    }),
    request: {
      parameters: [
        pathParameter('id', positiveIdSchema),
        queryParameter('with', scalarQuerySchema),
      ],
      inputSchema: readInputSchema({ id: positiveIdSchema, with: scalarQuerySchema }, ['id']),
      queryStyle: 'scalar',
    },
    response: halEntityResponse(companyResponseProperties),
  },
  {
    id: canonicalOperationId({
      product: 'amocrm',
      service: 'crm',
      method: 'GET',
      path: '/api/v4/leads/pipelines',
    }),
    request: {
      parameters: [],
      inputSchema: readInputSchema({}),
      queryStyle: 'scalar',
    },
    response: halCollectionResponse('pipelines', {
      type: 'object',
      properties: pipelineResponseProperties,
      additionalProperties: true,
    }),
  },
  {
    id: canonicalOperationId({
      product: 'amocrm',
      service: 'crm',
      method: 'GET',
      path: '/api/v4/leads/pipelines/{id}',
    }),
    request: {
      parameters: [pathParameter('id', positiveIdSchema)],
      inputSchema: readInputSchema({ id: positiveIdSchema }, ['id']),
      queryStyle: 'scalar',
    },
    response: halEntityResponse(pipelineResponseProperties),
  },
  {
    id: canonicalOperationId({
      product: 'amocrm',
      service: 'crm',
      method: 'GET',
      path: '/api/v4/leads/pipelines/{pipeline_id}/statuses',
    }),
    request: {
      parameters: [
        pathParameter('pipeline_id', positiveIdSchema),
        queryParameter('with', scalarQuerySchema),
      ],
      inputSchema: readInputSchema({ pipeline_id: positiveIdSchema, with: scalarQuerySchema }, [
        'pipeline_id',
      ]),
      queryStyle: 'scalar',
    },
    response: halCollectionResponse('statuses', {
      type: 'object',
      properties: statusResponseProperties,
      additionalProperties: true,
    }),
  },
  {
    id: canonicalOperationId({
      product: 'amocrm',
      service: 'crm',
      method: 'GET',
      path: '/api/v4/leads/pipelines/{pipeline_id}/statuses/{id}',
    }),
    request: {
      parameters: [
        pathParameter('id', positiveIdSchema),
        pathParameter('pipeline_id', positiveIdSchema),
        queryParameter('with', scalarQuerySchema),
      ],
      inputSchema: readInputSchema(
        { id: positiveIdSchema, pipeline_id: positiveIdSchema, with: scalarQuerySchema },
        ['id', 'pipeline_id'],
      ),
      queryStyle: 'scalar',
    },
    response: halEntityResponse(statusResponseProperties),
  },
];

function keyed<T extends { readonly id: string }>(
  items: readonly T[],
): Readonly<Record<string, T>> {
  const result: Record<string, T> = {};
  for (const item of items) result[item.id] = item;
  return Object.freeze(result);
}

export const coreReadOperationDefinitions = keyed(readDefinitions);

const argumentSchemas: Record<string, JsonSchema> = {};
const responseValidators: Record<string, CoreReadResponseValidator> = {};

for (const definition of readDefinitions) {
  argumentSchemas[definition.id] = definition.request.inputSchema;
  responseValidators[definition.id] = (value) =>
    validateJsonValue(value, definition.response.schema);
}

export const coreReadArgumentSchemas = Object.freeze(argumentSchemas);
export const coreReadResponseValidators = Object.freeze(responseValidators);

export function coreReadOperationDefinition(operationId: unknown): CoreReadOperationDefinition {
  const parsed = OperationIdSchema.safeParse(operationId);
  if (!parsed.success) throw new TypeError('core-read operation ID is invalid');
  const definition = coreReadOperationDefinitions[parsed.data];
  if (definition === undefined)
    throw new TypeError(`core-read operation is not defined: ${parsed.data}`);
  return definition;
}

export function composeCoreReadOperation(
  operation: RegistryOperation,
  definition: CoreReadOperationDefinition,
): RegistryOperation {
  if (operation.metadata.id !== definition.id) {
    throw new Error(`core-read operation definition does not match ${operation.metadata.id}`);
  }
  if (operation.metadata.method !== 'GET' || operation.metadata.risk.effect !== 'read') {
    throw new Error(`core-read operation is not a read: ${definition.id}`);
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
      inputSchema: definition.request.inputSchema,
    },
    response: definition.response,
  };
}

export function composeCoreReadRegistry(registry: Registry): Registry {
  const operations: Record<string, RegistryOperation> = { ...registry.operations };
  for (const definition of readDefinitions) {
    const operation = operations[definition.id];
    if (operation === undefined)
      throw new Error(`core-read operation is missing: ${definition.id}`);
    operations[definition.id] = composeCoreReadOperation(operation, definition);
  }
  return { ...registry, operations };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function scalarQueryValue(value: unknown, name: string): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value === 'boolean') return String(value);
  throw new TypeError(`query parameter ${name} must be scalar`);
}

function appendDeepQuery(search: URLSearchParams, name: string, value: unknown): void {
  if (Array.isArray(value)) {
    for (const item of value) appendDeepQuery(search, name, item);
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

function assertPathId(value: unknown, name: string): number {
  if (
    typeof value !== 'number' ||
    !Number.isSafeInteger(value) ||
    value < 1 ||
    value > MAX_SAFE_ID
  ) {
    throw new TypeError(`path parameter ${name} must be a positive safe integer`);
  }
  return value;
}

function compilePath(
  definition: CoreReadOperationDefinition,
  argumentsValue: Record<string, unknown>,
): string {
  let path = operationIdentityFromId(definition.id).path;
  for (const parameter of definition.request.parameters) {
    if (parameter.location !== 'path') continue;
    const value = argumentsValue[parameter.name];
    if (value === undefined) throw new TypeError(`path parameter ${parameter.name} is missing`);
    const encoded = encodeURIComponent(String(assertPathId(value, parameter.name)));
    path = path.replaceAll(`{${parameter.name}}`, encoded);
  }
  if (path.includes('{') || path.includes('}')) throw new TypeError('core-read path is unresolved');
  return path;
}

export function compileCoreReadRequest(
  operationId: unknown,
  argumentsValue: unknown,
  accountId: AccountId,
  signal: AbortSignal,
): TransportRequest {
  const definition = coreReadOperationDefinition(operationId);
  const validation = validateJsonValue(argumentsValue, definition.request.inputSchema);
  if (!validation.success || !isRecord(argumentsValue)) {
    throw new TypeError('core-read arguments are invalid');
  }
  const query = new URLSearchParams();
  for (const parameter of definition.request.parameters) {
    if (parameter.location !== 'query') continue;
    const value = argumentsValue[parameter.name];
    if (value === undefined) continue;
    if (parameter.name === 'filter' || parameter.name === 'order') {
      appendDeepQuery(query, parameter.name, value);
    } else if (Array.isArray(value)) {
      for (const item of value)
        query.append(parameter.name, scalarQueryValue(item, parameter.name));
    } else {
      query.append(parameter.name, scalarQueryValue(value, parameter.name));
    }
  }
  return {
    accountId,
    method: 'GET',
    path: compilePath(definition, argumentsValue),
    effect: 'read',
    operationId: definition.id,
    signal,
    headers: { accept: definition.response.mediaType },
    ...(query.size === 0 ? {} : { query }),
  };
}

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

export function parseCoreReadResponse(
  operationId: unknown,
  response: BoundedHttpResponse,
): ResultEnvelope {
  const definition = coreReadOperationDefinition(operationId);
  const error = responseError(response);
  if (error !== undefined) return errorResult(definition.id, error);
  if (response.body.byteLength === 0) return successResult(definition.id);
  if (
    !jsonMediaType(response.headers.get('content-type')) &&
    !jsonMediaType(definition.response.mediaType)
  ) {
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
  const validation = coreReadResponseValidators[definition.id]?.(value);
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

export function createCoreReadWorkflowHandlers(
  transport: ExecutorTransport,
): CoreReadWorkflowHandlers {
  const handlers: Record<string, CustomWorkflowHandler> = {};
  for (const definition of readDefinitions) {
    handlers[definition.id] = async ({
      arguments: argumentsValue,
      accountId,
      signal,
      observer,
    }) => {
      const request = compileCoreReadRequest(definition.id, argumentsValue, accountId, signal);
      const response = await transport.request(request, observer);
      return { result: parseCoreReadResponse(definition.id, response), dispatched: true };
    };
  }
  return Object.freeze(handlers);
}

export type CoreReadComposition = {
  readonly registry: Registry;
  readonly customWorkflowHandlers: CoreReadWorkflowHandlers;
};

export function composeCoreRead(
  registry: Registry,
  transport: ExecutorTransport,
): CoreReadComposition {
  return Object.freeze({
    registry: composeCoreReadRegistry(registry),
    customWorkflowHandlers: createCoreReadWorkflowHandlers(transport),
  });
}
