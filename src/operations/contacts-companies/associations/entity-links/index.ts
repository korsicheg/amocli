import {
  canonicalOperationId,
  OperationIdSchema,
  operationIdentityFromId,
  type OperationId,
} from '../../../../contracts/operation.js';
import { JsonValueSchema } from '../../../../contracts/request.js';
import {
  ERROR_CODES,
  errorResult,
  successResult,
  type NormalizedError,
  type ResultEnvelope,
} from '../../../../contracts/result.js';
import { executorError } from '../../../../executor/errors.js';
import { collectBodyMutatedFieldPaths } from '../../../../executor/mutated-fields.js';
import type {
  CustomWorkflowHandler,
  ExecutorTransport,
  MutationFieldExtractor,
  MutationFieldExtractors,
} from '../../../../executor/types.js';
import type {
  JsonSchema,
  Registry,
  RegistryOperation,
  RegistryParameter,
  RegistryRequestBody,
  RegistryResponseProjection,
  ValidationResult,
} from '../../../../registry/types.js';
import { validateJsonValue } from '../../../../registry/validator.js';
import type { AccountId } from '../../../../contracts/account.js';
import type { BoundedHttpResponse, TransportRequest } from '../../../../transport/client.js';
import type { RiskClassification } from '../../../../contracts/risk.js';

const MAX_SAFE_ID = Number.MAX_SAFE_INTEGER;
const API_BATCH_MAX_ITEMS = 250;
const RECOMMENDED_BATCH_SIZE = 50;
const MAIN_ENTITY_TYPES = ['leads', 'contacts', 'companies', 'customers'] as const;
const TARGET_ENTITY_TYPES = [...MAIN_ENTITY_TYPES, 'catalog_elements'] as const;

const mainEntityTypeSchema: JsonSchema = {
  type: 'string',
  enum: [...MAIN_ENTITY_TYPES],
};

const targetEntityTypeSchema: JsonSchema = {
  type: 'string',
  enum: [...TARGET_ENTITY_TYPES],
};

export const entityLinksBatchLimits = Object.freeze({
  apiMaxItems: API_BATCH_MAX_ITEMS,
  recommendedDefaultItems: RECOMMENDED_BATCH_SIZE,
});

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
  maximum: API_BATCH_MAX_ITEMS,
};

const nonCatalogEntityTypeSchema: JsonSchema = {
  type: 'string',
  enum: ['leads', 'companies', 'customers'],
};

const catalogLinkMetadataSchema: JsonSchema = objectSchema(
  {
    catalog_id: positiveIdSchema,
    quantity: { type: 'number', minimum: 0 },
    price_id: { anyOf: [positiveIdSchema, { type: 'null' }] },
    updated_by: positiveIdSchema,
  },
  ['catalog_id'],
);

const contactLinkMetadataSchema: JsonSchema = {
  anyOf: [
    { type: 'null' },
    objectSchema({ is_main: { type: 'boolean' }, updated_by: positiveIdSchema }),
  ],
};

const nonContactLinkMetadataSchema: JsonSchema = {
  anyOf: [{ type: 'null' }, objectSchema({ updated_by: positiveIdSchema })],
};

const catalogUnlinkMetadataSchema: JsonSchema = objectSchema(
  { catalog_id: positiveIdSchema, updated_by: positiveIdSchema },
  ['catalog_id'],
);

const nonCatalogUnlinkMetadataSchema: JsonSchema = {
  anyOf: [{ type: 'null' }, objectSchema({ updated_by: positiveIdSchema })],
};

const responseCatalogMetadataSchema: JsonSchema = objectSchema(
  {
    catalog_id: positiveIdSchema,
    quantity: { type: 'number', minimum: 0 },
    price_id: { anyOf: [positiveIdSchema, { type: 'null' }] },
  },
  ['catalog_id'],
);

const responseContactMetadataSchema: JsonSchema = {
  anyOf: [{ type: 'null' }, objectSchema({ main_contact: { type: 'boolean' } })],
};

const responseNonContactMetadataSchema: JsonSchema = { type: 'null' };

type AssociationMetadataSchemas = {
  readonly catalog: JsonSchema;
  readonly contacts: JsonSchema;
  readonly nonContacts: JsonSchema;
};

const requestLinkMetadataSchemas: AssociationMetadataSchemas = {
  catalog: catalogLinkMetadataSchema,
  contacts: contactLinkMetadataSchema,
  nonContacts: nonContactLinkMetadataSchema,
};

const requestUnlinkMetadataSchemas: AssociationMetadataSchemas = {
  catalog: catalogUnlinkMetadataSchema,
  contacts: nonCatalogUnlinkMetadataSchema,
  nonContacts: nonCatalogUnlinkMetadataSchema,
};

const responseMetadataSchemas: AssociationMetadataSchemas = {
  catalog: responseCatalogMetadataSchema,
  contacts: responseContactMetadataSchema,
  nonContacts: responseNonContactMetadataSchema,
};

function associationItemSchema(
  sourceProperties: Readonly<Record<string, JsonSchema>>,
  sourceRequired: readonly string[],
  additionalProperties: boolean,
  metadataSchemas: AssociationMetadataSchemas,
  requireNonCatalogMetadata = false,
): JsonSchema {
  const baseProperties: Readonly<Record<string, JsonSchema>> = {
    ...sourceProperties,
    to_entity_id: positiveIdSchema,
  };
  const baseRequired = [...sourceRequired, 'to_entity_id', 'to_entity_type'];
  const nonCatalogRequired = requireNonCatalogMetadata
    ? [...baseRequired, 'metadata']
    : baseRequired;
  return {
    oneOf: [
      {
        type: 'object',
        properties: {
          ...baseProperties,
          to_entity_type: { const: 'catalog_elements' },
          metadata: metadataSchemas.catalog,
        },
        required: [...baseRequired, 'metadata'],
        additionalProperties,
      },
      {
        type: 'object',
        properties: {
          ...baseProperties,
          to_entity_type: { const: 'contacts' },
          metadata: metadataSchemas.contacts,
        },
        required: nonCatalogRequired,
        additionalProperties,
      },
      {
        type: 'object',
        properties: {
          ...baseProperties,
          to_entity_type: nonCatalogEntityTypeSchema,
          metadata: metadataSchemas.nonContacts,
        },
        required: nonCatalogRequired,
        additionalProperties,
      },
    ],
  };
}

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

function bodySchema(item: JsonSchema): JsonSchema {
  return {
    type: 'array',
    minItems: 1,
    maxItems: API_BATCH_MAX_ITEMS,
    items: item,
  };
}

function inputSchema(
  properties: Readonly<Record<string, JsonSchema>>,
  required: readonly string[],
): JsonSchema {
  return objectSchema(properties, required);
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

const filterEntityIdsSchema: JsonSchema = {
  type: 'array',
  minItems: 1,
  maxItems: API_BATCH_MAX_ITEMS,
  items: positiveIdSchema,
};

function constrainedFilterSchema(
  properties: Readonly<Record<string, JsonSchema>>,
  required: readonly string[] = [],
): JsonSchema {
  return {
    type: 'object',
    properties,
    required,
    additionalProperties: false,
    dependentRequired: {
      to_entity_id: ['to_entity_type'],
      to_entity_type: ['to_entity_id'],
    },
  };
}

const scopedFilterSchema: JsonSchema = constrainedFilterSchema({
  to_entity_id: positiveIdSchema,
  to_entity_type: targetEntityTypeSchema,
  to_catalog_id: positiveIdSchema,
});

const bulkFilterSchema: JsonSchema = constrainedFilterSchema(
  {
    entity_id: filterEntityIdsSchema,
    to_entity_id: positiveIdSchema,
    to_entity_type: targetEntityTypeSchema,
    to_catalog_id: positiveIdSchema,
  },
  ['entity_id'],
);

const scopedResponseLinkSchema: JsonSchema = associationItemSchema(
  {},
  [],
  true,
  responseMetadataSchemas,
  true,
);

const bulkResponseLinkSchema: JsonSchema = associationItemSchema(
  {
    entity_id: positiveIdSchema,
    entity_type: mainEntityTypeSchema,
  },
  ['entity_id', 'entity_type'],
  true,
  responseMetadataSchemas,
  true,
);

const halHrefSchema: JsonSchema = objectSchema({ href: { type: 'string', minLength: 1 } }, [
  'href',
]);

const halLinksSchema: JsonSchema = {
  type: 'object',
  properties: {
    self: halHrefSchema,
    next: { anyOf: [halHrefSchema, { type: 'null' }] },
  },
  additionalProperties: true,
};

const totalItemsSchema: JsonSchema = {
  type: 'integer',
  minimum: 0,
  maximum: MAX_SAFE_ID,
};

function linksResponse(itemSchema: JsonSchema): RegistryResponseProjection {
  return {
    mediaType: 'application/json',
    schema: {
      type: 'object',
      properties: {
        _embedded: {
          type: 'object',
          properties: {
            links: {
              type: 'array',
              items: itemSchema,
            },
          },
          additionalProperties: true,
        },
        _links: halLinksSchema,
        _page: pageSchema,
        _total_items: totalItemsSchema,
      },
      additionalProperties: true,
    },
  };
}

const scopedLinksResponse = linksResponse(scopedResponseLinkSchema);
const bulkLinksResponse = linksResponse(bulkResponseLinkSchema);
const linkMutationResponse = bulkLinksResponse;

const mutationResponse: RegistryResponseProjection = {
  mediaType: 'application/json',
  schema: {
    type: 'object',
    properties: {
      _embedded: {
        type: 'object',
        additionalProperties: true,
      },
      _links: halLinksSchema,
    },
    additionalProperties: true,
  },
};

const readRisk: RiskClassification = {
  effect: 'read',
  level: 'medium',
  reversible: true,
  blastRadius: 'single',
  externalEffect: 'none',
  confirmation: 'never',
};

const bulkLinkRisk: RiskClassification = {
  effect: 'link-or-replace',
  level: 'medium',
  reversible: true,
  blastRadius: 'batch-or-account',
  externalEffect: 'association-change',
  confirmation: 'conditional',
};

const scopedLinkRisk: RiskClassification = {
  ...bulkLinkRisk,
  blastRadius: 'single',
};

const bulkUnlinkRisk: RiskClassification = {
  effect: 'delete-or-unlink',
  level: 'medium',
  reversible: true,
  blastRadius: 'batch-or-account',
  externalEffect: 'association-change',
  confirmation: 'conditional',
};

const scopedUnlinkRisk: RiskClassification = {
  ...bulkUnlinkRisk,
  blastRadius: 'single',
};

const scopedLinkBody: RegistryRequestBody = {
  required: true,
  mediaType: 'application/json',
  rawBodyUnwrapped: false,
  schema: bodySchema(associationItemSchema({}, [], false, requestLinkMetadataSchemas)),
};

const scopedUnlinkBody: RegistryRequestBody = {
  required: true,
  mediaType: 'application/json',
  rawBodyUnwrapped: false,
  schema: bodySchema(associationItemSchema({}, [], false, requestUnlinkMetadataSchemas)),
};

const bulkLinkBody: RegistryRequestBody = {
  required: true,
  mediaType: 'application/json',
  rawBodyUnwrapped: false,
  schema: bodySchema(
    associationItemSchema(
      { entity_id: positiveIdSchema },
      ['entity_id'],
      false,
      requestLinkMetadataSchemas,
    ),
  ),
};

const bulkUnlinkBody: RegistryRequestBody = {
  required: true,
  mediaType: 'application/json',
  rawBodyUnwrapped: false,
  schema: bodySchema(
    associationItemSchema(
      { entity_id: positiveIdSchema },
      ['entity_id'],
      false,
      requestUnlinkMetadataSchemas,
    ),
  ),
};

const readByEntityId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'GET',
  path: '/api/v4/{entity_type}/{entity_id}/links',
});

const readBulkId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'GET',
  path: '/api/v4/{entity_type}/links',
});

const scopedLinkId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'POST',
  path: '/api/v4/{entity_type}/{entity_id}/link',
});

const scopedUnlinkId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'POST',
  path: '/api/v4/{entity_type}/{entity_id}/unlink',
});

const bulkLinkId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'POST',
  path: '/api/v4/{entity_type}/link',
});

const bulkUnlinkId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'POST',
  path: '/api/v4/{entity_type}/unlink',
});

export const entityLinksMutationFieldExtractors: Readonly<Record<string, MutationFieldExtractor>> =
  Object.freeze({
    [scopedLinkId]: collectBodyMutatedFieldPaths,
    [scopedUnlinkId]: collectBodyMutatedFieldPaths,
    [bulkLinkId]: collectBodyMutatedFieldPaths,
    [bulkUnlinkId]: collectBodyMutatedFieldPaths,
  });
export const mutationFieldExtractors: MutationFieldExtractors = entityLinksMutationFieldExtractors;

export type EntityLinksOperationDefinition = {
  readonly id: OperationId;
  readonly request: {
    readonly parameters: readonly RegistryParameter[];
    readonly body: RegistryRequestBody | null;
    readonly inputSchema: JsonSchema;
  };
  readonly response: RegistryResponseProjection;
  readonly risk: RiskClassification;
};

const definitions: readonly EntityLinksOperationDefinition[] = [
  {
    id: readByEntityId,
    request: {
      parameters: [
        pathParameter('entity_id', positiveIdSchema),
        pathParameter('entity_type', mainEntityTypeSchema),
        queryParameter('filter', scopedFilterSchema),
        queryParameter('limit', limitSchema),
        queryParameter('page', pageSchema),
      ],
      body: null,
      inputSchema: inputSchema(
        {
          entity_id: positiveIdSchema,
          entity_type: mainEntityTypeSchema,
          filter: scopedFilterSchema,
          limit: limitSchema,
          page: pageSchema,
        },
        ['entity_id', 'entity_type'],
      ),
    },
    response: scopedLinksResponse,
    risk: readRisk,
  },
  {
    id: readBulkId,
    request: {
      parameters: [
        pathParameter('entity_type', mainEntityTypeSchema),
        queryParameter('filter', bulkFilterSchema),
        queryParameter('limit', limitSchema),
        queryParameter('page', pageSchema),
      ],
      body: null,
      inputSchema: inputSchema(
        {
          entity_type: mainEntityTypeSchema,
          filter: bulkFilterSchema,
          limit: limitSchema,
          page: pageSchema,
        },
        ['entity_type', 'filter'],
      ),
    },
    response: bulkLinksResponse,
    risk: readRisk,
  },
  {
    id: scopedLinkId,
    request: {
      parameters: [
        pathParameter('entity_id', positiveIdSchema),
        pathParameter('entity_type', mainEntityTypeSchema),
      ],
      body: scopedLinkBody,
      inputSchema: inputSchema(
        {
          body: scopedLinkBody.schema,
          entity_id: positiveIdSchema,
          entity_type: mainEntityTypeSchema,
        },
        ['body', 'entity_id', 'entity_type'],
      ),
    },
    response: linkMutationResponse,
    risk: scopedLinkRisk,
  },
  {
    id: scopedUnlinkId,
    request: {
      parameters: [
        pathParameter('entity_id', positiveIdSchema),
        pathParameter('entity_type', mainEntityTypeSchema),
      ],
      body: scopedUnlinkBody,
      inputSchema: inputSchema(
        {
          body: scopedUnlinkBody.schema,
          entity_id: positiveIdSchema,
          entity_type: mainEntityTypeSchema,
        },
        ['body', 'entity_id', 'entity_type'],
      ),
    },
    response: mutationResponse,
    risk: scopedUnlinkRisk,
  },
  {
    id: bulkLinkId,
    request: {
      parameters: [pathParameter('entity_type', mainEntityTypeSchema)],
      body: bulkLinkBody,
      inputSchema: inputSchema({ body: bulkLinkBody.schema, entity_type: mainEntityTypeSchema }, [
        'body',
        'entity_type',
      ]),
    },
    response: linkMutationResponse,
    risk: bulkLinkRisk,
  },
  {
    id: bulkUnlinkId,
    request: {
      parameters: [pathParameter('entity_type', mainEntityTypeSchema)],
      body: bulkUnlinkBody,
      inputSchema: inputSchema({ body: bulkUnlinkBody.schema, entity_type: mainEntityTypeSchema }, [
        'body',
        'entity_type',
      ]),
    },
    response: mutationResponse,
    risk: bulkUnlinkRisk,
  },
];

function keyed<T extends { readonly id: string }>(
  items: readonly T[],
): Readonly<Record<string, T>> {
  const result: Record<string, T> = {};
  for (const item of items) result[item.id] = item;
  return Object.freeze(result);
}

export const entityLinksOperationDefinitions = keyed(definitions);

const argumentSchemas: Record<string, JsonSchema> = {};
const responseValidators: Record<string, (value: unknown) => ValidationResult> = {};

for (const definition of definitions) {
  argumentSchemas[definition.id] = definition.request.inputSchema;
  responseValidators[definition.id] = (value) =>
    validateJsonValue(value, definition.response.schema);
}

export const entityLinksArgumentSchemas = Object.freeze(argumentSchemas);
export const entityLinksResponseValidators = Object.freeze(responseValidators);

export function entityLinksOperationDefinition(
  operationId: unknown,
): EntityLinksOperationDefinition {
  const parsed = OperationIdSchema.safeParse(operationId);
  if (!parsed.success) throw new TypeError('entity-links operation ID is invalid');
  const definition = entityLinksOperationDefinitions[parsed.data];
  if (definition === undefined) {
    throw new TypeError(`entity-links operation is not defined: ${parsed.data}`);
  }
  return definition;
}

export function composeEntityLinksOperation(
  operation: RegistryOperation,
  definition: EntityLinksOperationDefinition,
): RegistryOperation {
  if (operation.metadata.id !== definition.id) {
    throw new Error(`entity-links operation definition does not match ${operation.metadata.id}`);
  }
  const identity = operationIdentityFromId(definition.id);
  if (
    operation.metadata.method !== identity.method ||
    operation.metadata.family !== 'entity-links'
  ) {
    throw new Error(`entity-links operation has incompatible metadata: ${definition.id}`);
  }
  return {
    ...operation,
    metadata: {
      ...operation.metadata,
      implementation: 'custom-workflow',
      verification: 'wire-tested',
      risk: definition.risk,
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

export function composeEntityLinksRegistry(registry: Registry): Registry {
  const operations: Record<string, RegistryOperation> = { ...registry.operations };
  for (const definition of definitions) {
    const operation = operations[definition.id];
    if (operation === undefined) {
      throw new Error(`entity-links operation is missing: ${definition.id}`);
    }
    operations[definition.id] = composeEntityLinksOperation(operation, definition);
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
    for (const item of value) appendDeepQuery(search, `${name}[]`, item);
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

function assertEntityType(value: unknown, name: string): (typeof MAIN_ENTITY_TYPES)[number] {
  if (typeof value !== 'string' || !(MAIN_ENTITY_TYPES as readonly string[]).includes(value)) {
    throw new TypeError(`${name} must be an evidenced main entity type`);
  }
  return value as (typeof MAIN_ENTITY_TYPES)[number];
}

function assertPositiveId(value: unknown, name: string): number {
  if (
    typeof value !== 'number' ||
    !Number.isSafeInteger(value) ||
    value < 1 ||
    value > MAX_SAFE_ID
  ) {
    throw new TypeError(`${name} must be a positive safe integer`);
  }
  return value;
}

function compilePath(
  definition: EntityLinksOperationDefinition,
  argumentsValue: Record<string, unknown>,
): string {
  let path = operationIdentityFromId(definition.id).path;
  for (const parameter of definition.request.parameters) {
    if (parameter.location !== 'path') continue;
    const value = argumentsValue[parameter.name];
    if (value === undefined) throw new TypeError(`path parameter ${parameter.name} is missing`);
    const checked =
      parameter.name === 'entity_type'
        ? assertEntityType(value, parameter.name)
        : assertPositiveId(value, parameter.name);
    path = path.replaceAll(`{${parameter.name}}`, encodeURIComponent(String(checked)));
  }
  if (path.includes('{') || path.includes('}'))
    throw new TypeError('entity-links path is unresolved');
  return path;
}

export function compileEntityLinksRequest(
  operationId: unknown,
  argumentsValue: unknown,
  accountId: AccountId,
  signal: AbortSignal,
): TransportRequest {
  const definition = entityLinksOperationDefinition(operationId);
  const validation = validateJsonValue(argumentsValue, definition.request.inputSchema);
  if (!validation.success || !isRecord(argumentsValue)) {
    throw new TypeError('entity-links arguments are invalid');
  }
  const query = new URLSearchParams();
  for (const parameter of definition.request.parameters) {
    if (parameter.location !== 'query') continue;
    const value = argumentsValue[parameter.name];
    if (value === undefined) continue;
    appendDeepQuery(query, parameter.name, value);
  }
  const body =
    definition.request.body === null ? undefined : JSON.stringify(argumentsValue['body']);
  const method = operationIdentityFromId(definition.id).method;
  if (method === 'ANY') throw new TypeError('entity-links operation method is not callable');
  return {
    accountId,
    method,
    path: compilePath(definition, argumentsValue),
    effect: definition.risk.effect,
    operationId: definition.id,
    signal,
    headers: {
      accept: definition.response.mediaType,
      ...(body === undefined
        ? {}
        : { 'content-type': definition.request.body?.mediaType ?? 'application/json' }),
    },
    ...(query.size === 0 ? {} : { query }),
    ...(body === undefined ? {} : { body }),
  };
}

function jsonMediaType(mediaType: string | null | undefined): boolean {
  if (mediaType === null || mediaType === undefined) return false;
  const value = mediaType.toLowerCase().split(';', 1)[0] ?? '';
  return value === 'application/json' || value.endsWith('+json');
}

function responseError(response: BoundedHttpResponse, read: boolean): NormalizedError | undefined {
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
    return executorError(
      ERROR_CODES.TIMEOUT,
      read ? 'safe' : 'never',
      response.status,
      'upstream-timeout',
    );
  }
  if (response.status === 429) {
    return executorError(
      ERROR_CODES.THROTTLED,
      read ? 'safe' : 'never',
      response.status,
      'upstream-throttled',
    );
  }
  return executorError(ERROR_CODES.UPSTREAM_FAILURE, 'never', response.status, 'upstream-status');
}

export function parseEntityLinksResponse(
  operationId: unknown,
  response: BoundedHttpResponse,
): ResultEnvelope {
  const definition = entityLinksOperationDefinition(operationId);
  const error = responseError(response, definition.risk.effect === 'read');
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
  const validation = entityLinksResponseValidators[definition.id]?.(value);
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

export type EntityLinksWorkflowHandlers = Readonly<Record<string, CustomWorkflowHandler>>;

export function createEntityLinksWorkflowHandlers(
  transport: ExecutorTransport,
): EntityLinksWorkflowHandlers {
  const handlers: Record<string, CustomWorkflowHandler> = {};
  for (const definition of definitions) {
    handlers[definition.id] = async ({
      arguments: argumentsValue,
      accountId,
      signal,
      observer,
    }) => {
      const request = compileEntityLinksRequest(definition.id, argumentsValue, accountId, signal);
      const response = await transport.request(request, observer);
      return {
        result: parseEntityLinksResponse(definition.id, response),
        dispatched: true,
      };
    };
  }
  return Object.freeze(handlers);
}

export type EntityLinksComposition = {
  readonly registry: Registry;
  readonly customWorkflowHandlers: EntityLinksWorkflowHandlers;
  readonly mutationFieldExtractors: MutationFieldExtractors;
};

export function composeEntityLinks(
  registry: Registry,
  transport: ExecutorTransport,
): EntityLinksComposition {
  return Object.freeze({
    registry: composeEntityLinksRegistry(registry),
    customWorkflowHandlers: createEntityLinksWorkflowHandlers(transport),
    mutationFieldExtractors: entityLinksMutationFieldExtractors,
  });
}
