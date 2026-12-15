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
import type { AccountId } from '../../../contracts/account.js';
import { executorError } from '../../../executor/errors.js';
import { collectBodyMutatedFieldPaths } from '../../../executor/mutated-fields.js';
import type {
  CustomWorkflowHandler,
  ExecutorTransport,
  MutationFieldExtractor,
  MutationFieldExtractors,
} from '../../../executor/types.js';
import { normalizeOverlay, type NormalizedOverlay } from '../../../registry/overlay.js';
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
import type { BoundedHttpResponse, TransportRequest } from '../../../transport/client.js';
import {
  CATALOG_ELEMENTS_MAX_TEXT_LENGTH,
  catalogElementIdSchema,
  catalogElementsCreateBodySchema,
  catalogElementsCreateId,
  catalogElementsOverlayProjection,
  catalogElementsUpdateBodySchema,
  catalogElementsUpdateByIdBodySchema,
  catalogElementsUpdateByIdId,
  catalogElementsUpdateId,
  catalogElementsGetByIdId,
  catalogElementsListId,
} from './overlay.js';

export {
  CATALOG_ELEMENTS_BATCH_MAX,
  CATALOG_ELEMENTS_MAX_REQUEST_ID_LENGTH,
  CATALOG_ELEMENTS_MAX_TEXT_LENGTH,
  CATALOG_ELEMENTS_MAX_VALUES,
  CATALOG_ELEMENTS_PATH,
  CatalogElements_create,
  CatalogElements_getById,
  CatalogElements_list,
  CatalogElements_update,
  CatalogElements_updateById,
  catalogElementCustomFieldSchema,
  catalogElementCustomFieldsSchema,
  catalogElementIdSchema,
  catalogElementOperationIds,
  catalogElementsCreateBodySchema,
  catalogElementsCreateId,
  catalogElementsGetByIdId,
  catalogElementsListId,
  catalogElementsOperationIds,
  catalogElementsOverlay,
  catalogElementsOverlayOperationIds,
  catalogElementsOverlayOperations,
  catalogElementsOverlayProjection,
  catalogElementsUpdateBodySchema,
  catalogElementsUpdateByIdBodySchema,
  catalogElementsUpdateByIdId,
  catalogElementsUpdateId,
} from './overlay.js';

export const DEFAULT_CATALOG_ELEMENTS_BATCH_MAX = 50;
export const PROJECT_CATALOG_ELEMENTS_BATCH_MAX = 50;

const MAX_SAFE_ID = Number.MAX_SAFE_INTEGER;
const MAX_INT32 = 2_147_483_647;
const MAX_LIST_LIMIT = 250;
const MAX_RESPONSE_ITEMS = MAX_LIST_LIMIT;
const MAX_LINK_PROPERTIES = 64;
const MAX_QUERY_LENGTH = 256;
const JSON_MEDIA_TYPE = 'application/json';
const HAL_JSON_MEDIA_TYPE = 'application/hal+json';
const GENERATED_REQUEST_ID_PREFIX = 'amocli-t15b-';

export type CatalogElementQueryStyle = 'scalar' | 'deep-object';

export type CatalogElementOperationDefinition = {
  readonly id: OperationId;
  readonly request: {
    readonly parameters: readonly RegistryParameter[];
    readonly body: RegistryRequestBody | null;
    readonly inputSchema: JsonSchema;
    readonly queryStyle: CatalogElementQueryStyle;
  };
  readonly response: RegistryResponseProjection;
};

export type CatalogElementsOperationDefinition = CatalogElementOperationDefinition;
export type CatalogElementResponseValidator = (value: unknown) => ValidationResult;
export type CatalogElementWorkflowHandlers = Readonly<Record<string, CustomWorkflowHandler>>;
export type CatalogElementsWorkflowHandlers = CatalogElementWorkflowHandlers;
export type CatalogElementHandlerOptions = { readonly maxBatchSize?: number };
export type CatalogElementsHandlerOptions = CatalogElementHandlerOptions;

const positiveIdSchema: JsonSchema = catalogElementIdSchema;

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
  maximum: MAX_INT32,
};

const limitSchema: JsonSchema = {
  type: 'integer',
  format: 'int32',
  minimum: 1,
  maximum: MAX_LIST_LIMIT,
};

const querySchema: JsonSchema = {
  anyOf: [
    { type: 'string', minLength: 1, maxLength: MAX_QUERY_LENGTH },
    { type: 'integer', format: 'int64', minimum: 0, maximum: MAX_SAFE_ID },
  ],
};

const directionSchema: JsonSchema = { type: 'string', enum: ['asc', 'desc'] };
const elementWithSchema: JsonSchema = { const: 'invoice_link', type: 'string' };
const filterIdSchema: JsonSchema = {
  anyOf: [
    positiveIdSchema,
    {
      type: 'array',
      minItems: 1,
      maxItems: DEFAULT_CATALOG_ELEMENTS_BATCH_MAX,
      uniqueItems: true,
      items: positiveIdSchema,
    },
  ],
};
const elementFilterSchema: JsonSchema = {
  type: 'object',
  properties: { id: filterIdSchema },
  required: [],
  additionalProperties: false,
};
const elementOrderSchema: JsonSchema = {
  type: 'object',
  properties: {
    created_at: directionSchema,
    id: directionSchema,
    updated_at: directionSchema,
  },
  required: [],
  additionalProperties: false,
};

function nullable(schema: JsonSchema): JsonSchema {
  return { anyOf: [schema, { type: 'null' }] };
}

function objectSchema(
  properties: Readonly<Record<string, JsonSchema>>,
  required: readonly string[] = [],
  additionalProperties = false,
): JsonSchema {
  return { type: 'object', properties, required, additionalProperties };
}

function arraySchema(item: JsonSchema, minItems = 0, maxItems = MAX_RESPONSE_ITEMS): JsonSchema {
  return { type: 'array', minItems, maxItems, items: item };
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

function pathParameter(name: string): RegistryParameter {
  return {
    name,
    location: 'path',
    required: true,
    repeated: false,
    nullable: false,
    schema: positiveIdSchema,
  };
}

function jsonRequestBody(schema: JsonSchema): RegistryRequestBody {
  return {
    required: true,
    mediaType: JSON_MEDIA_TYPE,
    schema,
    rawBodyUnwrapped: false,
  };
}

const halLinksSchema: JsonSchema = {
  type: 'object',
  maxProperties: MAX_LINK_PROPERTIES,
  additionalProperties: true,
};

const responseCustomFieldValueSchema: JsonSchema = objectSchema(
  {
    enum_code: { type: 'string', minLength: 1 },
    enum_id: positiveIdSchema,
    value: true,
  },
  ['value'],
  true,
);

const responseCustomFieldSchema: JsonSchema = objectSchema(
  {
    field_code: { type: 'string', minLength: 1 },
    field_id: positiveIdSchema,
    field_name: { type: 'string', minLength: 1 },
    field_type: { type: 'string', minLength: 1 },
    values: arraySchema(responseCustomFieldValueSchema, 1, MAX_RESPONSE_ITEMS),
  },
  ['values'],
  true,
);

const responseCustomFieldsSchema: JsonSchema = arraySchema(
  responseCustomFieldSchema,
  0,
  MAX_RESPONSE_ITEMS,
);

const elementWarningSchema: JsonSchema = objectSchema(
  { message: nullable({ type: 'string', maxLength: MAX_QUERY_LENGTH }) },
  [],
  true,
);

const elementResponseProperties: Readonly<Record<string, JsonSchema>> = {
  _embedded: objectSchema({ warning: nullable(elementWarningSchema) }, [], true),
  _links: halLinksSchema,
  account_id: positiveIdSchema,
  catalog_id: positiveIdSchema,
  created_at: timestampSchema,
  created_by: nonNegativeIdSchema,
  custom_fields_values: nullable(responseCustomFieldsSchema),
  id: positiveIdSchema,
  invoice_link: nullable({ type: 'string', maxLength: CATALOG_ELEMENTS_MAX_TEXT_LENGTH }),
  is_deleted: nullable({ type: 'boolean' }),
  name: { type: 'string', minLength: 1, maxLength: CATALOG_ELEMENTS_MAX_TEXT_LENGTH },
  request_id: { type: 'string', minLength: 1, maxLength: 128 },
  updated_at: timestampSchema,
  updated_by: nonNegativeIdSchema,
};

const elementResponseItemSchema = objectSchema(elementResponseProperties, [], true);

function halElementCollection(required: boolean): RegistryResponseProjection {
  return {
    mediaType: HAL_JSON_MEDIA_TYPE,
    schema: objectSchema(
      {
        _embedded: objectSchema({ elements: arraySchema(elementResponseItemSchema) }, [], true),
        _links: halLinksSchema,
        _page: nullable(pageSchema),
      },
      required ? ['_embedded'] : [],
      true,
    ),
  };
}

const elementEntityResponse: RegistryResponseProjection = {
  mediaType: HAL_JSON_MEDIA_TYPE,
  schema: elementResponseItemSchema,
};

const listParameters: readonly RegistryParameter[] = [
  pathParameter('catalog_id'),
  queryParameter('filter', elementFilterSchema),
  queryParameter('limit', limitSchema),
  queryParameter('order', elementOrderSchema),
  queryParameter('page', pageSchema),
  queryParameter('query', querySchema),
  queryParameter('with', elementWithSchema),
];

const definitions: readonly CatalogElementOperationDefinition[] = [
  {
    id: catalogElementsListId,
    request: {
      parameters: listParameters,
      body: null,
      inputSchema: objectSchema(
        {
          catalog_id: positiveIdSchema,
          filter: elementFilterSchema,
          limit: limitSchema,
          order: elementOrderSchema,
          page: pageSchema,
          query: querySchema,
          with: elementWithSchema,
        },
        ['catalog_id'],
      ),
      queryStyle: 'deep-object',
    },
    response: halElementCollection(false),
  },
  {
    id: catalogElementsGetByIdId,
    request: {
      parameters: [
        pathParameter('catalog_id'),
        pathParameter('id'),
        queryParameter('with', elementWithSchema),
      ],
      body: null,
      inputSchema: objectSchema(
        { catalog_id: positiveIdSchema, id: positiveIdSchema, with: elementWithSchema },
        ['catalog_id', 'id'],
      ),
      queryStyle: 'scalar',
    },
    response: elementEntityResponse,
  },
  {
    id: catalogElementsUpdateId,
    request: {
      parameters: [pathParameter('catalog_id')],
      body: jsonRequestBody(catalogElementsUpdateBodySchema),
      inputSchema: objectSchema(
        { body: catalogElementsUpdateBodySchema, catalog_id: positiveIdSchema },
        ['body', 'catalog_id'],
      ),
      queryStyle: 'scalar',
    },
    response: halElementCollection(true),
  },
  {
    id: catalogElementsUpdateByIdId,
    request: {
      parameters: [pathParameter('catalog_id'), pathParameter('id')],
      body: jsonRequestBody(catalogElementsUpdateByIdBodySchema),
      inputSchema: objectSchema(
        {
          body: catalogElementsUpdateByIdBodySchema,
          catalog_id: positiveIdSchema,
          id: positiveIdSchema,
        },
        ['body', 'catalog_id', 'id'],
      ),
      queryStyle: 'scalar',
    },
    response: halElementCollection(true),
  },
  {
    id: catalogElementsCreateId,
    request: {
      parameters: [pathParameter('catalog_id')],
      body: jsonRequestBody(catalogElementsCreateBodySchema),
      inputSchema: objectSchema(
        { body: catalogElementsCreateBodySchema, catalog_id: positiveIdSchema },
        ['body', 'catalog_id'],
      ),
      queryStyle: 'scalar',
    },
    response: halElementCollection(true),
  },
];

function keyed<T extends { readonly id: string }>(
  items: readonly T[],
): Readonly<Record<string, T>> {
  const result: Record<string, T> = {};
  for (const item of items) result[item.id] = item;
  return Object.freeze(result);
}

export const catalogElementOperationDefinitions = keyed(definitions);
export const catalogElementsOperationDefinitions = catalogElementOperationDefinitions;
export const catalogElementMutationOperationDefinitions = catalogElementOperationDefinitions;
export const catalogElementsMutationOperationDefinitions = catalogElementOperationDefinitions;

export const catalogElementArgumentSchemas = Object.freeze(
  Object.fromEntries(
    definitions.map((definition) => [definition.id, definition.request.inputSchema]),
  ),
) as Readonly<Record<string, JsonSchema>>;
export const catalogElementsArgumentSchemas = catalogElementArgumentSchemas;

export const catalogElementResponseValidators = Object.freeze(
  Object.fromEntries(
    definitions.map((definition) => [
      definition.id,
      (value: unknown) => validateJsonValue(value, definition.response.schema),
    ]),
  ),
) as Readonly<Record<string, CatalogElementResponseValidator>>;
export const catalogElementsResponseValidators = catalogElementResponseValidators;

export const catalogElementMutationFieldExtractors: Readonly<
  Record<string, MutationFieldExtractor>
> = Object.freeze({
  [catalogElementsUpdateId]: collectBodyMutatedFieldPaths,
  [catalogElementsUpdateByIdId]: collectBodyMutatedFieldPaths,
  [catalogElementsCreateId]: collectBodyMutatedFieldPaths,
});
export const catalogElementsMutationFieldExtractors = catalogElementMutationFieldExtractors;
export const mutationFieldExtractors: MutationFieldExtractors =
  catalogElementMutationFieldExtractors;

export function catalogElementOperationDefinition(
  operationId: unknown,
): CatalogElementOperationDefinition {
  const parsed = OperationIdSchema.safeParse(operationId);
  if (!parsed.success) throw new TypeError('catalog element operation ID is invalid');
  const definition = catalogElementOperationDefinitions[parsed.data];
  if (definition === undefined)
    throw new TypeError(`catalog element operation is not defined: ${parsed.data}`);
  return definition;
}

export const catalogElementsOperationDefinition = catalogElementOperationDefinition;

function definitionPath(definition: CatalogElementOperationDefinition): string {
  return operationIdentityFromId(definition.id).path;
}

function overlayBodySchema(overlay: NormalizedOverlay, operationId: OperationId): JsonSchema {
  const schema = overlay.operations[operationId]?.requestBodySchema;
  if (schema === undefined)
    throw new Error(`catalog element overlay request body is missing: ${operationId}`);
  return schema;
}

export function normalizeCatalogElementsOverlay(
  input: unknown = catalogElementsOverlayProjection,
): NormalizedOverlay {
  const normalized = normalizeOverlay(input, 't15b-catalog-elements');
  const actual = Object.keys(normalized.operations).sort();
  const expected = definitions.map((definition) => definition.id).sort();
  if (actual.length !== expected.length || actual.some((id, index) => id !== expected[index])) {
    throw new Error('catalog element overlay must contain exactly the operations');
  }
  for (const definition of definitions) {
    const operation = normalized.operations[definition.id];
    if (operation === undefined)
      throw new Error(`catalog element overlay is missing: ${definition.id}`);
    const mutation = operationIdentityFromId(definition.id).method !== 'GET';
    if (operation.rawBody !== false || mutation !== (operation.requestBodySchema !== undefined)) {
      throw new Error(`catalog element overlay correction is invalid: ${definition.id}`);
    }
  }
  return normalized;
}

export const normalizeCatalogElementOverlay = normalizeCatalogElementsOverlay;

function definitionWithOverlay(
  definition: CatalogElementOperationDefinition,
  overlay: NormalizedOverlay,
): CatalogElementOperationDefinition {
  if (definition.request.body === null) return definition;
  const schema = overlayBodySchema(overlay, definition.id);
  return {
    ...definition,
    request: {
      ...definition.request,
      body: { ...definition.request.body, schema },
      inputSchema: objectSchema(
        {
          body: schema,
          ...Object.fromEntries(
            definition.request.parameters
              .filter((parameter) => parameter.location === 'path')
              .map((parameter) => [parameter.name, parameter.schema]),
          ),
        },
        [
          'body',
          ...definition.request.parameters
            .filter((parameter) => parameter.location === 'path' && parameter.required)
            .map((parameter) => parameter.name),
        ],
      ),
    },
  };
}

export function composeCatalogElementOperation(
  operation: RegistryOperation,
  definition: CatalogElementOperationDefinition,
): RegistryOperation {
  if (operation.metadata.id !== definition.id) {
    throw new Error(`catalog element operation definition does not match ${operation.metadata.id}`);
  }
  const identity = operationIdentityFromId(definition.id);
  if (
    identity.product !== 'amocrm' ||
    identity.service !== 'crm' ||
    identity.path !== definitionPath(definition) ||
    operation.metadata.family !== 'catalogs-products'
  ) {
    throw new Error(`catalog element operation path is not owned by catalogs: ${definition.id}`);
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

export const composeCatalogElementsOperation = composeCatalogElementOperation;

export function composeCatalogElementsRegistry(
  registry: Registry,
  overlayInput: unknown = catalogElementsOverlayProjection,
): Registry {
  const overlay = normalizeCatalogElementsOverlay(overlayInput);
  const operations: Record<string, RegistryOperation> = { ...registry.operations };
  for (const definition of definitions.map((item) => definitionWithOverlay(item, overlay))) {
    const operation = operations[definition.id];
    if (operation === undefined)
      throw new Error(`catalog element operation is missing: ${definition.id}`);
    operations[definition.id] = composeCatalogElementOperation(operation, definition);
  }
  return { ...registry, operations };
}

export const composeCatalogElementRegistry = composeCatalogElementsRegistry;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function assertArguments(
  definition: CatalogElementOperationDefinition,
  argumentsValue: unknown,
  inputSchema = definition.request.inputSchema,
): Record<string, unknown> {
  const validation = validateJsonValue(argumentsValue, inputSchema);
  if (!validation.success || !isRecord(argumentsValue))
    throw new TypeError('catalog element arguments are invalid');
  return argumentsValue;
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

function assertSafeId(value: unknown, name: string): number {
  if (
    typeof value !== 'number' ||
    !Number.isSafeInteger(value) ||
    value < 1 ||
    value > MAX_SAFE_ID
  ) {
    throw new TypeError(`catalog element ${name} must be a positive safe integer`);
  }
  return value;
}

function compilePath(
  definition: CatalogElementOperationDefinition,
  args: Record<string, unknown>,
): string {
  let path = definitionPath(definition);
  for (const parameter of definition.request.parameters) {
    if (parameter.location !== 'path') continue;
    const value = args[parameter.name];
    if (value === undefined)
      throw new TypeError(`catalog element path parameter ${parameter.name} is missing`);
    path = path.replaceAll(
      `{${parameter.name}}`,
      encodeURIComponent(String(assertSafeId(value, parameter.name))),
    );
  }
  if (path.includes('{') || path.includes('}'))
    throw new TypeError('catalog element path is unresolved');
  return path;
}

function serializeBody(value: unknown): string {
  let serialized: string | undefined;
  try {
    serialized = JSON.stringify(value);
  } catch {
    throw new TypeError('catalog element request body cannot be serialized');
  }
  if (serialized === undefined)
    throw new TypeError('catalog element request body cannot be serialized');
  return serialized;
}

export type CatalogElementRequestIdCorrelation = {
  readonly requestId: string;
  readonly provided: boolean;
};

export type CatalogElementResponseCorrelation = {
  readonly responseShape: 'collection';
  readonly count?: number;
  readonly catalogId?: number;
  readonly entityIds?: readonly number[];
  readonly requestIds?: readonly (CatalogElementRequestIdCorrelation | string | undefined)[];
};

function assertUnique(values: readonly (string | number)[], label: string): void {
  if (new Set(values).size !== values.length) throw new TypeError(`${label} must be unique`);
}

function correlateCreateArguments(
  argumentsValue: unknown,
  inputSchema: JsonSchema,
): {
  readonly arguments: Record<string, unknown>;
  readonly requestIds: readonly CatalogElementRequestIdCorrelation[];
} {
  const args = assertArguments(
    catalogElementOperationDefinitions[catalogElementsCreateId]!,
    argumentsValue,
    inputSchema,
  );
  const body = args['body'];
  if (!Array.isArray(body)) throw new TypeError('catalog element create body is invalid');
  const seen = new Set<string>();
  const requestIds: CatalogElementRequestIdCorrelation[] = [];
  const correlatedBody = body.map((item, index) => {
    if (!isRecord(item)) throw new TypeError('catalog element create item is invalid');
    const provided = item['request_id'] !== undefined;
    const requestId = provided ? item['request_id'] : `${GENERATED_REQUEST_ID_PREFIX}${index + 1}`;
    if (typeof requestId !== 'string' || requestId.length === 0 || requestId.length > 128) {
      throw new TypeError('catalog element request_id is invalid');
    }
    if (seen.has(requestId))
      throw new TypeError('catalog element request_id values must be unique');
    seen.add(requestId);
    requestIds.push({ requestId, provided });
    return provided ? item : { ...item, request_id: requestId };
  });
  return { arguments: { ...args, body: correlatedBody }, requestIds };
}

function assertBatchBody(body: readonly unknown[]): void {
  const ids: number[] = [];
  const requestIds: string[] = [];
  for (const item of body) {
    if (!isRecord(item)) throw new TypeError('catalog element update item is invalid');
    ids.push(assertSafeId(item['id'], 'id'));
    if (item['request_id'] !== undefined) {
      if (typeof item['request_id'] !== 'string' || item['request_id'].length === 0) {
        throw new TypeError('catalog element request_id is invalid');
      }
      requestIds.push(item['request_id']);
    }
  }
  assertUnique(ids, 'catalog element IDs');
  assertUnique(requestIds, 'catalog element request_id values');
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

function requestCorrelation(
  operationId: OperationId,
  argumentsValue: unknown,
): CatalogElementResponseCorrelation | undefined {
  if (!isRecord(argumentsValue)) return undefined;
  const catalogId =
    typeof argumentsValue['catalog_id'] === 'number'
      ? assertSafeId(argumentsValue['catalog_id'], 'catalog_id')
      : undefined;
  const identity = operationIdentityFromId(operationId);
  const body = argumentsValue['body'];
  if (identity.method === 'POST' && Array.isArray(body)) {
    return {
      responseShape: 'collection',
      count: body.length,
      ...(catalogId === undefined ? {} : { catalogId }),
      requestIds: body.map((item) =>
        isRecord(item) && typeof item['request_id'] === 'string'
          ? { requestId: item['request_id'], provided: true }
          : undefined,
      ),
    };
  }
  if (identity.method !== 'PATCH') return undefined;
  if (Array.isArray(body)) {
    const entityIds = body.map((item) =>
      isRecord(item) ? assertSafeId(item['id'], 'id') : assertSafeId(undefined, 'id'),
    );
    const requestIds = body.map((item) =>
      isRecord(item) && typeof item['request_id'] === 'string'
        ? { requestId: item['request_id'], provided: true }
        : undefined,
    );
    return {
      responseShape: 'collection',
      count: body.length,
      ...(catalogId === undefined ? {} : { catalogId }),
      entityIds,
      ...(requestIds.every((item) => item !== undefined) ? { requestIds } : {}),
    };
  }
  if (identity.path.endsWith('/{id}') && typeof argumentsValue['id'] === 'number') {
    const requestId =
      isRecord(body) && typeof body['request_id'] === 'string'
        ? [{ requestId: body['request_id'], provided: true }]
        : undefined;
    return {
      responseShape: 'collection',
      count: 1,
      ...(catalogId === undefined ? {} : { catalogId }),
      entityIds: [assertSafeId(argumentsValue['id'], 'id')],
      ...(requestId === undefined ? {} : { requestIds: requestId }),
    };
  }
  return undefined;
}

export function compileCatalogElementRequest(
  operationId: unknown,
  argumentsValue: unknown,
  accountId: AccountId,
  signal: AbortSignal,
  composedOperation?: RegistryOperation,
): TransportRequest {
  const definition = catalogElementOperationDefinition(operationId);
  const inputSchema = composedOperation?.request.inputSchema ?? definition.request.inputSchema;
  const requestBody = composedOperation?.request.body ?? definition.request.body;
  const identity = operationIdentityFromId(definition.id);
  if (identity.method === 'ANY')
    throw new TypeError('catalog element operation method is not callable');
  const method = identity.method;
  const validatedArguments = assertArguments(definition, argumentsValue, inputSchema);
  const args =
    method === 'POST'
      ? correlateCreateArguments(validatedArguments, inputSchema).arguments
      : validatedArguments;
  if (method === 'PATCH' && Array.isArray(args['body'])) assertBatchBody(args['body']);
  const query = new URLSearchParams();
  for (const parameter of definition.request.parameters) {
    if (parameter.location !== 'query') continue;
    const value = args[parameter.name];
    if (value === undefined) continue;
    if (parameter.name === 'filter' || parameter.name === 'order') {
      appendDeepQuery(query, parameter.name, value);
    } else {
      query.append(parameter.name, scalarQueryValue(value, parameter.name));
    }
  }
  const request: TransportRequest = {
    accountId,
    method,
    path: compilePath(definition, args),
    effect:
      composedOperation?.metadata.risk.effect ??
      (method === 'POST' ? 'create-or-action' : method === 'PATCH' ? 'update' : 'read'),
    operationId: definition.id,
    signal,
    headers:
      requestBody === null
        ? { accept: definition.response.mediaType }
        : { accept: definition.response.mediaType, 'content-type': requestBody.mediaType },
    ...(query.size === 0 ? {} : { query }),
    ...(method === 'GET' ? { retryPolicy: readRetryPolicy } : {}),
  };
  if (requestBody !== null) return { ...request, body: serializeBody(args['body']) };
  return request;
}

export const compileCatalogElementsRequest = compileCatalogElementRequest;

function mediaTypeMatches(actual: string | null, expected: string): boolean {
  if (actual === null) return false;
  return actual.split(';', 1)[0]?.trim().toLowerCase() === expected.toLowerCase();
}

function responseError(response: BoundedHttpResponse): NormalizedError | undefined {
  if (response.status >= 200 && response.status < 300) return undefined;
  if (response.status === 400 || response.status === 422)
    return executorError(
      ERROR_CODES.VALIDATION_ERROR,
      'never',
      response.status,
      'upstream-validation',
    );
  if (response.status === 401 || response.status === 403)
    return executorError(
      ERROR_CODES.AUTHENTICATION_ERROR,
      'never',
      response.status,
      'upstream-authentication',
    );
  if (response.status === 402)
    return executorError(
      ERROR_CODES.FEATURE_UNAVAILABLE,
      'never',
      response.status,
      'upstream-feature-unavailable',
    );
  if (response.status === 408)
    return executorError(
      ERROR_CODES.TIMEOUT,
      'after-reconciliation',
      response.status,
      'upstream-timeout',
    );
  if (response.status === 429)
    return executorError(ERROR_CODES.THROTTLED, 'never', response.status, 'upstream-throttled');
  return executorError(ERROR_CODES.UPSTREAM_FAILURE, 'never', response.status, 'upstream-status');
}

function invalidResponseResult(
  operationId: OperationId,
  response: BoundedHttpResponse,
  reason: string,
): ResultEnvelope {
  const mutation = operationIdentityFromId(operationId).method !== 'GET';
  return errorResult(
    operationId,
    executorError(
      mutation ? ERROR_CODES.UNKNOWN_OUTCOME : ERROR_CODES.UPSTREAM_FAILURE,
      mutation ? 'after-reconciliation' : 'never',
      response.status,
      reason,
    ),
  );
}

function responseElements(value: unknown): readonly Record<string, unknown>[] {
  if (!isRecord(value)) return [];
  const embedded = value['_embedded'];
  if (!isRecord(embedded) || !Array.isArray(embedded['elements'])) return [];
  return embedded['elements'].filter(isRecord);
}

function submittedRequestId(
  value: CatalogElementRequestIdCorrelation | string | undefined,
  position: number,
): CatalogElementRequestIdCorrelation {
  if (typeof value === 'string') return { requestId: value, provided: true };
  if (value === undefined)
    return { requestId: `${GENERATED_REQUEST_ID_PREFIX}${position + 1}`, provided: false };
  if (
    typeof value.requestId !== 'string' ||
    value.requestId.length === 0 ||
    typeof value.provided !== 'boolean'
  ) {
    throw new TypeError('catalog element request ID correlation is invalid');
  }
  return value;
}

function assertResponseCorrelation(
  value: unknown,
  correlation: CatalogElementResponseCorrelation | undefined,
  requireRequestIds: boolean,
): void {
  if (correlation === undefined) return;
  const items = responseElements(value);
  const responseIds = items.map((item) => assertSafeId(item['id'], 'response id'));
  const responseRequestIds = items
    .map((item) => item['request_id'])
    .filter((item): item is string => typeof item === 'string');
  const responseCatalogIds = items
    .map((item) => item['catalog_id'])
    .filter((item): item is number => typeof item === 'number');
  assertUnique(responseIds, 'catalog element response IDs');
  assertUnique(responseRequestIds, 'catalog element response request IDs');
  if (correlation.count !== undefined && items.length !== correlation.count)
    throw new TypeError('catalog element response count does not match submitted batch');
  if (correlation.catalogId !== undefined && responseCatalogIds.length > 0) {
    if (
      responseCatalogIds.length !== items.length ||
      responseCatalogIds.some((id) => id !== correlation.catalogId)
    ) {
      throw new TypeError('catalog element response catalog IDs do not match the target catalog');
    }
  }
  if (correlation.entityIds !== undefined) {
    if (
      responseIds.length !== items.length ||
      responseIds.length !== correlation.entityIds.length ||
      responseIds.some((id, index) => id !== correlation.entityIds?.[index])
    ) {
      throw new TypeError('catalog element response IDs do not match submitted order');
    }
  }
  if (correlation.requestIds !== undefined) {
    const expected = Array.from({ length: items.length }, (_, position) =>
      submittedRequestId(correlation.requestIds?.[position], position),
    );
    items.forEach((item, position) => {
      const actual = item['request_id'];
      const expectedId = expected[position];
      if (typeof actual !== 'string' || expectedId === undefined)
        throw new TypeError('catalog element response request ID is missing');
      if (actual === expectedId.requestId || (!expectedId.provided && actual === String(position)))
        return;
      throw new TypeError('catalog element response request IDs do not match submitted order');
    });
  } else if (requireRequestIds && items.some((item) => typeof item['request_id'] !== 'string')) {
    throw new TypeError('catalog element response request ID is missing');
  }
}

export function parseCatalogElementResponse(
  operationId: unknown,
  response: BoundedHttpResponse,
  correlation?: CatalogElementResponseCorrelation,
): ResultEnvelope {
  const definition = catalogElementOperationDefinition(operationId);
  const identity = operationIdentityFromId(definition.id);
  const error = responseError(response);
  if (error !== undefined) return errorResult(definition.id, error);
  if (response.body.byteLength === 0) {
    return identity.method === 'GET'
      ? successResult(definition.id)
      : invalidResponseResult(definition.id, response, 'response-schema-invalid');
  }
  if (!mediaTypeMatches(response.headers.get('content-type'), definition.response.mediaType)) {
    return invalidResponseResult(definition.id, response, 'response-media-type-invalid');
  }
  let value: unknown;
  try {
    value = response.json();
  } catch {
    return invalidResponseResult(definition.id, response, 'response-json-invalid');
  }
  const validation = catalogElementResponseValidators[definition.id]?.(value);
  if (validation === undefined || !validation.success) {
    return invalidResponseResult(definition.id, response, 'response-schema-invalid');
  }
  try {
    assertResponseCorrelation(value, correlation, identity.method === 'POST');
  } catch {
    return invalidResponseResult(definition.id, response, 'response-correlation-invalid');
  }
  const parsed = JsonValueSchema.safeParse(value);
  if (!parsed.success)
    return invalidResponseResult(definition.id, response, 'response-value-invalid');
  return successResult(definition.id, parsed.data);
}

export const parseCatalogElementsResponse = parseCatalogElementResponse;

function validatedMaxBatchSize(options: CatalogElementHandlerOptions | undefined): number {
  const value = options?.maxBatchSize ?? DEFAULT_CATALOG_ELEMENTS_BATCH_MAX;
  if (!Number.isSafeInteger(value) || value < 1 || value > PROJECT_CATALOG_ELEMENTS_BATCH_MAX) {
    throw new TypeError(
      `catalog element batch max must be between 1 and ${PROJECT_CATALOG_ELEMENTS_BATCH_MAX}`,
    );
  }
  return value;
}

export function createCatalogElementWorkflowHandlers(
  transport: ExecutorTransport,
  options?: CatalogElementHandlerOptions,
  composedRegistry?: Registry,
): CatalogElementWorkflowHandlers {
  const maximum = validatedMaxBatchSize(options);
  const handlers: Record<string, CustomWorkflowHandler> = {};
  for (const definition of definitions) {
    handlers[definition.id] = async ({
      arguments: argumentsValue,
      accountId,
      signal,
      observer,
    }) => {
      const identity = operationIdentityFromId(definition.id);
      const composedOperation = composedRegistry?.operations[definition.id];
      let effectiveArguments = argumentsValue;
      let correlation: CatalogElementResponseCorrelation | undefined;
      if (identity.method === 'POST') {
        const correlated = correlateCreateArguments(
          argumentsValue,
          composedOperation?.request.inputSchema ?? definition.request.inputSchema,
        );
        if (
          !Array.isArray(correlated.arguments['body']) ||
          correlated.arguments['body'].length > maximum
        ) {
          throw new TypeError(`catalog element batch contains more than ${maximum} items`);
        }
        effectiveArguments = correlated.arguments;
        const catalogId =
          typeof correlated.arguments['catalog_id'] === 'number'
            ? assertSafeId(correlated.arguments['catalog_id'], 'catalog_id')
            : undefined;
        correlation = {
          responseShape: 'collection',
          count: correlated.requestIds.length,
          ...(catalogId === undefined ? {} : { catalogId }),
          requestIds: correlated.requestIds,
        };
      } else {
        const validated = assertArguments(
          definition,
          argumentsValue,
          composedOperation?.request.inputSchema ?? definition.request.inputSchema,
        );
        if (Array.isArray(validated['body'])) {
          if (validated['body'].length > maximum)
            throw new TypeError(`catalog element batch contains more than ${maximum} items`);
          assertBatchBody(validated['body']);
        }
        correlation = requestCorrelation(definition.id, validated);
      }
      const request = compileCatalogElementRequest(
        definition.id,
        effectiveArguments,
        accountId,
        signal,
        composedOperation,
      );
      let dispatched = false;
      const transportObserver = {
        onDispatch: () => {
          if (dispatched) return;
          dispatched = true;
          observer.onDispatch();
        },
      };
      try {
        const response = await transport.request(request, transportObserver);
        return {
          result: parseCatalogElementResponse(definition.id, response, correlation),
          dispatched,
        };
      } catch (error) {
        if (!dispatched || identity.method === 'GET') throw error;
        return {
          result: errorResult(
            definition.id,
            executorError(
              ERROR_CODES.UNKNOWN_OUTCOME,
              'after-reconciliation',
              undefined,
              'mutation-dispatch-failure',
            ),
          ),
          dispatched: true,
        };
      }
    };
  }
  return Object.freeze(handlers);
}

export const createCatalogElementsWorkflowHandlers = createCatalogElementWorkflowHandlers;

export type CatalogElementComposition = {
  readonly registry: Registry;
  readonly customWorkflowHandlers: CatalogElementWorkflowHandlers;
  readonly mutationFieldExtractors: MutationFieldExtractors;
};
export type CatalogElementsComposition = CatalogElementComposition;

export function composeCatalogElements(
  registry: Registry,
  transport: ExecutorTransport,
  options?: CatalogElementHandlerOptions,
  overlayInput: unknown = catalogElementsOverlayProjection,
): CatalogElementComposition {
  const composedRegistry = composeCatalogElementsRegistry(registry, overlayInput);
  return Object.freeze({
    registry: composedRegistry,
    customWorkflowHandlers: createCatalogElementWorkflowHandlers(
      transport,
      options,
      composedRegistry,
    ),
    mutationFieldExtractors: catalogElementMutationFieldExtractors,
  });
}

export const composeCatalogElement = composeCatalogElements;
