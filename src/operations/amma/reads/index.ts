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
import {
  errorCodeFromUnknown,
  executorError,
  transportResultError,
} from '../../../executor/errors.js';
import type { CustomWorkflowHandler, ExecutorTransport } from '../../../executor/types.js';
import { normalizeOverlay, type NormalizedOverlay } from '../../../registry/overlay.js';
import type {
  JsonSchema,
  Registry,
  RegistryOperation,
  RegistryParameter,
  RegistryResponseProjection,
  ValidationResult,
} from '../../../registry/types.js';
import { validateJsonValue } from '../../../registry/validator.js';
import type { BoundedHttpResponse, TransportRequest } from '../../../transport/client.js';
import {
  ammaAgentsGetByIdId,
  ammaAgentsListId,
  ammaAgentsReadOverlayProjection,
} from './overlay.js';

export {
  AMMA_AGENT_BY_ID_PATH,
  AMMA_AGENT_GET_BY_ID_PATH,
  AMMA_AGENTS_GET_BY_ID_PATH,
  AMMA_AGENTS_LIST_PATH,
  AMMA_AGENTS_PATH,
  AmmaAgents_getById,
  AmmaAgents_list,
  ammaAgentGetByIdId,
  ammaAgentGetByIdOperationId,
  ammaAgentListId,
  ammaAgentListOperationId,
  ammaAgentOperationIds,
  ammaAgentOverlay,
  ammaAgentOverlayOperationIds,
  ammaAgentOverlayOperations,
  ammaAgentOverlayProjection,
  ammaAgentReadOperationIds,
  ammaAgentReadOverlay,
  ammaAgentReadOverlayOperationIds,
  ammaAgentReadOverlayOperations,
  ammaAgentReadOverlayProjection,
  ammaAgentsGetByIdId,
  ammaAgentsGetByIdOperationId,
  ammaAgentsListId,
  ammaAgentsListOperationId,
  ammaAgentsOperationIds,
  ammaAgentsOverlay,
  ammaAgentsOverlayOperationIds,
  ammaAgentsOverlayOperations,
  ammaAgentsOverlayProjection,
  ammaAgentsReadOperationIds,
  ammaAgentsReadOperationIdsMap,
  ammaAgentsReadOverlay,
  ammaAgentsReadOverlayOperationIds,
  ammaAgentsReadOverlayOperations,
  ammaAgentsReadOverlayProjection,
} from './overlay.js';

export const AMMA_SERVICE_ORIGIN = 'account-subdomain' as const;
export const AMMA_CREDENTIAL_AUDIENCE = 'crm-service' as const;
export const AMMA_REQUIRED_SCOPE = 'amma' as const;
export const AMMA_AGENTS_DEFAULT_PAGE = 1;
export const AMMA_AGENTS_DEFAULT_LIMIT = 50;
export const AMMA_AGENTS_MAX_PAGE = 2_147_483_647;
export const AMMA_AGENTS_MAX_LIMIT = 50;
export const AMMA_AGENTS_MAX_RESPONSE_ITEMS = AMMA_AGENTS_MAX_LIMIT;
export const AMMA_AGENTS_MAX_TEXT_LENGTH = 10_000;
export const AMMA_AGENTS_MAX_PROPERTIES = 64;
export const AMMA_AGENTS_MAX_OPAQUE_DEPTH = 8;
export const AMMA_AGENTS_MAX_OPAQUE_ITEMS = 64;
export const AMMA_AGENT_MAX_RESPONSE_ITEMS = AMMA_AGENTS_MAX_RESPONSE_ITEMS;
export const AMMA_AGENT_MAX_TEXT_LENGTH = AMMA_AGENTS_MAX_TEXT_LENGTH;

const MAX_SAFE_ID = Number.MAX_SAFE_INTEGER;
const MAX_PAGE = AMMA_AGENTS_MAX_PAGE;
const MAX_LIMIT = AMMA_AGENTS_MAX_LIMIT;
const MAX_RESPONSE_ITEMS = AMMA_AGENTS_MAX_RESPONSE_ITEMS;
const MAX_TEXT_LENGTH = AMMA_AGENTS_MAX_TEXT_LENGTH;
const MAX_PROPERTIES = AMMA_AGENTS_MAX_PROPERTIES;
const MAX_OPAQUE_DEPTH = AMMA_AGENTS_MAX_OPAQUE_DEPTH;
const MAX_OPAQUE_ITEMS = AMMA_AGENTS_MAX_OPAQUE_ITEMS;
const MAX_URL_LENGTH = 2048;
const JSON_MEDIA_TYPE = 'application/json';
const UUID_PATTERN =
  '^[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}$';

export type AmmaAgentsReadQueryStyle = 'scalar';
export type AmmaAgentReadQueryStyle = AmmaAgentsReadQueryStyle;

export type AmmaAgentsReadOperationDefinition = {
  readonly id: OperationId;
  readonly request: {
    readonly parameters: readonly RegistryParameter[];
    readonly body: null;
    readonly inputSchema: JsonSchema;
    readonly queryStyle: AmmaAgentsReadQueryStyle;
  };
  readonly response: RegistryResponseProjection;
};
export type AmmaAgentReadOperationDefinition = AmmaAgentsReadOperationDefinition;
export type AmmaAgentsOperationDefinition = AmmaAgentsReadOperationDefinition;
export type AmmaAgentOperationDefinition = AmmaAgentsReadOperationDefinition;
export type AmmaAgentResponseValidator = (value: unknown) => ValidationResult;
export type AmmaAgentsReadResponseValidator = AmmaAgentResponseValidator;
export type AmmaAgentsResponseValidator = AmmaAgentResponseValidator;
export type AmmaAgentsReadWorkflowHandlers = Readonly<Record<string, CustomWorkflowHandler>>;
export type AmmaAgentReadWorkflowHandlers = AmmaAgentsReadWorkflowHandlers;
export type AmmaAgentsWorkflowHandlers = AmmaAgentsReadWorkflowHandlers;
export type AmmaAgentsReadHandlerOptions = Record<never, never>;
export type AmmaAgentReadHandlerOptions = AmmaAgentsReadHandlerOptions;
export type AmmaAgentsHandlerOptions = AmmaAgentsReadHandlerOptions;

function nullable(schema: JsonSchema): JsonSchema {
  return { anyOf: [schema, { type: 'null' }] };
}

function objectSchema(
  properties: Readonly<Record<string, JsonSchema>>,
  required: readonly string[] = [],
  additionalProperties: JsonSchema = false,
  maxProperties?: number,
): JsonSchema {
  return {
    type: 'object',
    properties,
    required,
    additionalProperties,
    ...(maxProperties === undefined ? {} : { maxProperties }),
  };
}

function arraySchema(item: JsonSchema, maxItems: number, minItems = 0): JsonSchema {
  return { type: 'array', minItems, maxItems, items: item };
}

function boundedJsonValueSchema(depth: number): JsonSchema {
  const scalar: JsonSchema = {
    anyOf: [
      { type: 'string', maxLength: MAX_TEXT_LENGTH },
      { type: 'number' },
      { type: 'boolean' },
      { type: 'null' },
    ],
  };
  if (depth === 0) return scalar;
  const nested = boundedJsonValueSchema(depth - 1);
  return {
    anyOf: [
      scalar,
      { type: 'array', maxItems: MAX_OPAQUE_ITEMS, items: nested },
      {
        type: 'object',
        maxProperties: MAX_PROPERTIES,
        propertyNames: { type: 'string', maxLength: MAX_TEXT_LENGTH },
        additionalProperties: nested,
      },
    ],
  };
}

const opaqueJsonValueSchema = boundedJsonValueSchema(MAX_OPAQUE_DEPTH);
const uuidSchema: JsonSchema = {
  type: 'string',
  minLength: 36,
  maxLength: 36,
  pattern: UUID_PATTERN,
};
const nameSchema: JsonSchema = { type: 'string', maxLength: 255 };
const descriptionSchema: JsonSchema = { type: 'string', maxLength: 1024 };
const avatarSchema: JsonSchema = { type: 'string', maxLength: MAX_URL_LENGTH };
const mcpUrlSchema: JsonSchema = {
  type: 'string',
  maxLength: MAX_URL_LENGTH,
  pattern: '^https://[^\\s]+$',
};
const systemPromptSchema: JsonSchema = { type: 'string', maxLength: 10_000 };
const aiInstructionsSchema: JsonSchema = { type: 'string', maxLength: 1024 };
const modelSizeSchema: JsonSchema = { type: 'string', enum: ['S', 'M', 'L'] };
const transportSchema: JsonSchema = { type: 'string', enum: ['streamable-http', 'sse'] };
const timestampSchema: JsonSchema = {
  type: 'integer',
  minimum: 0,
  maximum: MAX_SAFE_ID,
};
const nonNegativeIdSchema: JsonSchema = {
  type: 'integer',
  minimum: 0,
  maximum: MAX_SAFE_ID,
};

export const ammaAgentUuidSchema = uuidSchema;
export const ammaAgentsUuidSchema = uuidSchema;
export const ammaAgentIdSchema = uuidSchema;
export const ammaAgentsIdSchema = uuidSchema;
export const ammaAgentNameSchema = nameSchema;
export const ammaAgentDescriptionSchema = descriptionSchema;
export const ammaAgentAvatarSchema = avatarSchema;
export const ammaAgentModelSizeSchema = modelSizeSchema;
export const ammaAgentMcpTransportSchema = transportSchema;

const ammaAgentMcpSchema: JsonSchema = objectSchema(
  {
    url: nullable(mcpUrlSchema),
    transport: nullable(transportSchema),
    has_headers: nullable({ type: 'boolean' }),
  },
  [],
  false,
  3,
);
export const ammaAgentMcpResponseSchema = ammaAgentMcpSchema;

const halLinkSchema: JsonSchema = objectSchema(
  { href: nullable({ type: 'string', maxLength: MAX_URL_LENGTH }) },
  ['href'],
  opaqueJsonValueSchema,
  MAX_PROPERTIES,
);
const halLinksSchema: JsonSchema = {
  type: 'object',
  maxProperties: MAX_PROPERTIES,
  propertyNames: { type: 'string', maxLength: MAX_TEXT_LENGTH },
  additionalProperties: halLinkSchema,
};

export const ammaAgentTimestampSchema = timestampSchema;
export const ammaAgentCreatedBySchema = nonNegativeIdSchema;

const ammaAgentListItemResponseProperties: Readonly<Record<string, JsonSchema>> = {
  _links: nullable(halLinksSchema),
  avatar: nullable(avatarSchema),
  client_uuid: nullable(uuidSchema),
  created_at: nullable(timestampSchema),
  description: nullable(descriptionSchema),
  id: ammaAgentIdSchema,
  is_active: nullable({ type: 'boolean' }),
  mcp: nullable(ammaAgentMcpSchema),
  model_size: nullable(modelSizeSchema),
  name: nullable(nameSchema),
  updated_at: nullable(timestampSchema),
};

const ammaAgentDetailResponseProperties: Readonly<Record<string, JsonSchema>> = {
  ...ammaAgentListItemResponseProperties,
  ai_instructions: nullable(aiInstructionsSchema),
  created_by: nullable(ammaAgentCreatedBySchema),
  system_prompt: nullable(systemPromptSchema),
};

export const ammaAgentListItemResponseSchema: JsonSchema = objectSchema(
  ammaAgentListItemResponseProperties,
  ['id'],
  false,
  12,
);
export const ammaAgentResponseSchema: JsonSchema = objectSchema(
  ammaAgentDetailResponseProperties,
  ['id'],
  false,
  15,
);
export const ammaAgentItemResponseSchema = ammaAgentResponseSchema;
export const ammaAgentsResponseSchema = ammaAgentResponseSchema;
export const ammaAgentDetailResponseSchema = ammaAgentResponseSchema;

const ammaAgentsEmbeddedResponseSchema: JsonSchema = objectSchema(
  { agents: arraySchema(ammaAgentListItemResponseSchema, MAX_RESPONSE_ITEMS) },
  ['agents'],
  false,
  1,
);
const ammaAgentsListResponseSchemaInternal: JsonSchema = objectSchema(
  {
    _embedded: ammaAgentsEmbeddedResponseSchema,
    _links: nullable(halLinksSchema),
    _page: nullable({ type: 'integer', minimum: 1, maximum: MAX_PAGE }),
    _page_count: nullable({ type: 'integer', minimum: 0, maximum: MAX_PAGE }),
    _total_items: nullable({ type: 'integer', minimum: 0, maximum: MAX_SAFE_ID }),
  },
  ['_embedded'],
  false,
  5,
);
export const ammaAgentsListResponseSchema = ammaAgentsListResponseSchemaInternal;
export const ammaAgentListResponseSchema = ammaAgentsListResponseSchemaInternal;
export const ammaAgentsCollectionResponseSchema = ammaAgentsListResponseSchemaInternal;

const ammaAgentEntityResponse: RegistryResponseProjection = {
  mediaType: JSON_MEDIA_TYPE,
  schema: ammaAgentResponseSchema,
};
const ammaAgentsListResponse: RegistryResponseProjection = {
  mediaType: JSON_MEDIA_TYPE,
  schema: ammaAgentsListResponseSchemaInternal,
};

const readRisk = Object.freeze({
  effect: 'read' as const,
  level: 'low' as const,
  reversible: true as const,
  blastRadius: 'single' as const,
  externalEffect: 'none' as const,
  confirmation: 'never' as const,
});

export const ammaAgentsReadRisk = readRisk;
export const ammaAgentReadRisk = readRisk;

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

export const ammaAgentsPageSchema: JsonSchema = {
  type: 'integer',
  minimum: 1,
  maximum: MAX_PAGE,
  default: AMMA_AGENTS_DEFAULT_PAGE,
};
export const ammaAgentsLimitSchema: JsonSchema = {
  type: 'integer',
  minimum: 1,
  maximum: MAX_LIMIT,
  default: AMMA_AGENTS_DEFAULT_LIMIT,
};

const listParameters = [
  queryParameter('page', ammaAgentsPageSchema),
  queryParameter('limit', ammaAgentsLimitSchema),
] as const;

const definitions: readonly AmmaAgentsReadOperationDefinition[] = [
  {
    id: ammaAgentsListId,
    request: {
      parameters: listParameters,
      body: null,
      inputSchema: objectSchema({ page: ammaAgentsPageSchema, limit: ammaAgentsLimitSchema }),
      queryStyle: 'scalar',
    },
    response: ammaAgentsListResponse,
  },
  {
    id: ammaAgentsGetByIdId,
    request: {
      parameters: [pathParameter('id', ammaAgentIdSchema)],
      body: null,
      inputSchema: objectSchema({ id: ammaAgentIdSchema }, ['id']),
      queryStyle: 'scalar',
    },
    response: ammaAgentEntityResponse,
  },
];

function keyed<T extends { readonly id: string }>(
  items: readonly T[],
): Readonly<Record<string, T>> {
  const result: Record<string, T> = {};
  for (const item of items) result[item.id] = item;
  return Object.freeze(result);
}

export const ammaAgentsReadOperationDefinitions = keyed(definitions);
export const ammaAgentReadOperationDefinitions = ammaAgentsReadOperationDefinitions;
export const ammaAgentsOperationDefinitions = ammaAgentsReadOperationDefinitions;
export const ammaAgentOperationDefinitions = ammaAgentsReadOperationDefinitions;

export const ammaAgentsReadArgumentSchemas = Object.freeze(
  Object.fromEntries(
    definitions.map((definition) => [definition.id, definition.request.inputSchema]),
  ),
) as Readonly<Record<string, JsonSchema>>;
export const ammaAgentReadArgumentSchemas = ammaAgentsReadArgumentSchemas;
export const ammaAgentsArgumentSchemas = ammaAgentsReadArgumentSchemas;
export const ammaAgentArgumentSchemas = ammaAgentsReadArgumentSchemas;

export const ammaAgentsReadResponseValidators = Object.freeze(
  Object.fromEntries(
    definitions.map((definition) => [
      definition.id,
      (value: unknown) => validateJsonValue(value, definition.response.schema),
    ]),
  ),
) as Readonly<Record<string, AmmaAgentResponseValidator>>;
export const ammaAgentReadResponseValidators = ammaAgentsReadResponseValidators;
export const ammaAgentsResponseValidators = ammaAgentsReadResponseValidators;
export const ammaAgentResponseValidators = ammaAgentsReadResponseValidators;

export function ammaAgentsReadOperationDefinition(
  operationId: unknown,
): AmmaAgentsReadOperationDefinition {
  const parsed = OperationIdSchema.safeParse(operationId);
  if (!parsed.success) throw new TypeError('Amma agent operation ID is invalid');
  const definition = ammaAgentsReadOperationDefinitions[parsed.data];
  if (definition === undefined) {
    throw new TypeError(`Amma agent operation is not defined: ${parsed.data}`);
  }
  return definition;
}
export const ammaAgentReadOperationDefinition = ammaAgentsReadOperationDefinition;
export const ammaAgentsOperationDefinition = ammaAgentsReadOperationDefinition;
export const ammaAgentOperationDefinition = ammaAgentsReadOperationDefinition;

function definitionPath(definition: AmmaAgentsReadOperationDefinition): string {
  return operationIdentityFromId(definition.id).path;
}

function hasRequiredAmmaScope(operation: RegistryOperation): boolean {
  const scopes = operation.metadata.auth.requiredScopes;
  return (
    Array.isArray(scopes) &&
    scopes.length === 1 &&
    scopes[0] === AMMA_REQUIRED_SCOPE &&
    operation.metadata.auth.scopeStatus === 'documented' &&
    operation.metadata.auth.mechanism === 'long-lived-token'
  );
}

export function composeAmmaAgentsReadOperation(
  operation: RegistryOperation,
  definition: AmmaAgentsReadOperationDefinition,
): RegistryOperation {
  if (operation.metadata.id !== definition.id) {
    throw new Error(`Amma agent operation definition does not match ${operation.metadata.id}`);
  }
  const identity = operationIdentityFromId(definition.id);
  const risk = operation.metadata.risk;
  if (
    !operation.dispatchable ||
    identity.product !== 'amocrm' ||
    identity.service !== 'amma' ||
    identity.method !== 'GET' ||
    operation.metadata.product !== 'amocrm' ||
    operation.metadata.service !== 'amma' ||
    operation.metadata.family !== 'ai-agents' ||
    operation.metadata.method !== 'GET' ||
    operation.metadata.path !== definitionPath(definition) ||
    operation.metadata.scope !== 'included' ||
    operation.metadata.availability !== 'feature-gated' ||
    operation.metadata.auth.serviceOrigin !== AMMA_SERVICE_ORIGIN ||
    operation.metadata.auth.credentialAudience !== AMMA_CREDENTIAL_AUDIENCE ||
    operation.routing.serviceOrigin !== AMMA_SERVICE_ORIGIN ||
    operation.routing.credentialAudience !== AMMA_CREDENTIAL_AUDIENCE ||
    !hasRequiredAmmaScope(operation) ||
    risk.effect !== readRisk.effect ||
    risk.level !== readRisk.level ||
    risk.reversible !== readRisk.reversible ||
    risk.blastRadius !== readRisk.blastRadius ||
    risk.externalEffect !== readRisk.externalEffect ||
    risk.confirmation !== readRisk.confirmation
  ) {
    throw new Error(`Amma agent operation is not an owned feature-gated read: ${definition.id}`);
  }
  return {
    ...operation,
    metadata: {
      ...operation.metadata,
      implementation: 'custom-workflow',
      verification: 'wire-tested',
      risk: readRisk,
    },
    request: {
      ...operation.request,
      parameters: definition.request.parameters,
      body: null,
      inputSchema: definition.request.inputSchema,
    },
    response: definition.response,
  };
}
export const composeAmmaAgentReadOperation = composeAmmaAgentsReadOperation;
export const composeAmmaAgentsOperation = composeAmmaAgentsReadOperation;

export function normalizeAmmaAgentsReadOverlay(
  input: unknown = ammaAgentsReadOverlayProjection,
): NormalizedOverlay {
  const normalized = normalizeOverlay(input, 't23a-amma-agent-reads');
  const actual = Object.keys(normalized.operations).sort();
  const expected = definitions.map((definition) => definition.id).sort();
  if (actual.length !== expected.length || actual.some((id, index) => id !== expected[index])) {
    throw new Error('Amma agent read overlay must contain exactly the operations');
  }
  for (const definition of definitions) {
    const correction = normalized.operations[definition.id];
    if (correction?.rawBody !== false || correction.requestBodySchema !== undefined) {
      throw new Error(`Amma agent read overlay projection is invalid: ${definition.id}`);
    }
  }
  return normalized;
}
export const normalizeAmmaAgentReadOverlay = normalizeAmmaAgentsReadOverlay;
export const normalizeAmmaAgentsOverlay = normalizeAmmaAgentsReadOverlay;
export const normalizeAmmaAgentOverlay = normalizeAmmaAgentsReadOverlay;

export function composeAmmaAgentsReadRegistry(
  registry: Registry,
  overlayInput: unknown = ammaAgentsReadOverlayProjection,
): Registry {
  normalizeAmmaAgentsReadOverlay(overlayInput);
  const operations: Record<string, RegistryOperation> = { ...registry.operations };
  for (const definition of definitions) {
    const operation = operations[definition.id];
    if (operation === undefined)
      throw new Error(`Amma agent operation is missing: ${definition.id}`);
    operations[definition.id] = composeAmmaAgentsReadOperation(operation, definition);
  }
  return { ...registry, operations };
}
export const composeAmmaAgentReadRegistry = composeAmmaAgentsReadRegistry;
export const composeAmmaAgentsRegistry = composeAmmaAgentsReadRegistry;
export const composeAmmaAgentRegistry = composeAmmaAgentsReadRegistry;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function assertArguments(value: unknown, schema: JsonSchema): Record<string, unknown> {
  if (!validateJsonValue(value, schema).success || !isRecord(value)) {
    throw new TypeError('Amma agent read arguments are invalid');
  }
  return value;
}

function assertPage(value: unknown): number {
  if (
    typeof value !== 'number' ||
    !Number.isSafeInteger(value) ||
    value < AMMA_AGENTS_DEFAULT_PAGE ||
    value > MAX_PAGE
  ) {
    throw new TypeError('Amma agent page must be a positive safe integer');
  }
  return value;
}

function assertLimit(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1 || value > MAX_LIMIT) {
    throw new TypeError('Amma agent limit must be an integer from 1 to 50');
  }
  return value;
}

function assertUuid(value: unknown, name: string): string {
  if (
    typeof value !== 'string' ||
    value.length !== 36 ||
    !new RegExp(UUID_PATTERN, 'u').test(value)
  ) {
    throw new TypeError(`Amma agent ${name} must be a UUID string`);
  }
  return value;
}

function compilePath(
  definition: AmmaAgentsReadOperationDefinition,
  args: Record<string, unknown>,
): string {
  let path = definitionPath(definition);
  for (const parameter of definition.request.parameters) {
    if (parameter.location !== 'path') continue;
    if (!Object.hasOwn(args, parameter.name) || args[parameter.name] === undefined) {
      throw new TypeError(`Amma agent path parameter ${parameter.name} is missing`);
    }
    path = path.replaceAll(
      `{${parameter.name}}`,
      encodeURIComponent(assertUuid(args[parameter.name], parameter.name)),
    );
  }
  if (path.includes('{') || path.includes('}')) {
    throw new TypeError('Amma agent operation path is unresolved');
  }
  return path;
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

export const ammaAgentsReadRetryPolicy = readRetryPolicy;
export const ammaAgentReadRetryPolicy = readRetryPolicy;
export const ammaAgentsRetryPolicy = readRetryPolicy;

export function compileAmmaAgentsReadRequest(
  operationId: unknown,
  argumentsValue: unknown,
  accountId: AccountId,
  signal: AbortSignal,
  composedOperation?: RegistryOperation,
): TransportRequest {
  const definition = ammaAgentsReadOperationDefinition(operationId);
  const inputSchema = composedOperation?.request.inputSchema ?? definition.request.inputSchema;
  const args = assertArguments(argumentsValue, inputSchema);
  const query = new URLSearchParams();
  if (definition.id === ammaAgentsListId) {
    query.append('page', String(assertPage(args['page'] ?? AMMA_AGENTS_DEFAULT_PAGE)));
    query.append('limit', String(assertLimit(args['limit'] ?? AMMA_AGENTS_DEFAULT_LIMIT)));
  }
  return {
    accountId,
    method: 'GET',
    path: compilePath(definition, args),
    effect: composedOperation?.metadata.risk.effect ?? 'read',
    operationId: definition.id,
    headers: {
      accept: composedOperation?.response?.mediaType ?? definition.response.mediaType,
    },
    ...(query.size === 0 ? {} : { query }),
    retryPolicy: readRetryPolicy,
    signal,
  };
}
export const compileAmmaAgentReadRequest = compileAmmaAgentsReadRequest;
export const compileAmmaAgentsRequest = compileAmmaAgentsReadRequest;
export const compileAmmaAgentRequest = compileAmmaAgentsReadRequest;

function jsonMediaType(mediaType: string | null | undefined): boolean {
  if (mediaType === null || mediaType === undefined) return false;
  return mediaType.toLowerCase().split(';', 1)[0]?.trim() === JSON_MEDIA_TYPE;
}

function responseError(
  definition: AmmaAgentsReadOperationDefinition,
  response: BoundedHttpResponse,
): NormalizedError | undefined {
  if (response.status === 200) return undefined;
  if (definition.id === ammaAgentsListId && response.status === 204) return undefined;
  if (response.status >= 200 && response.status < 300) {
    return executorError(
      ERROR_CODES.UPSTREAM_FAILURE,
      'never',
      response.status,
      'response-status-invalid',
    );
  }
  if (response.status === 400 || response.status === 422) {
    return executorError(
      ERROR_CODES.VALIDATION_ERROR,
      'never',
      response.status,
      'upstream-validation',
    );
  }
  if (response.status === 401) {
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
  if (response.status === 403) {
    return executorError(
      ERROR_CODES.FEATURE_UNAVAILABLE,
      'never',
      response.status,
      'upstream-amma-scope-missing',
    );
  }
  if (response.status === 404 && definition.id === ammaAgentsGetByIdId) {
    return executorError(
      ERROR_CODES.UPSTREAM_FAILURE,
      'never',
      response.status,
      'upstream-not-found',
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

function readTransportFailure(
  error: unknown,
  definition: AmmaAgentsReadOperationDefinition,
): NormalizedError {
  const rawStatus =
    error instanceof Error ? (error as Error & { status?: unknown }).status : undefined;
  const status =
    typeof rawStatus === 'number' && rawStatus >= 0 && rawStatus <= 599 ? rawStatus : undefined;
  if (status === 402) {
    return transportResultError(
      ERROR_CODES.FEATURE_UNAVAILABLE,
      false,
      status,
      'upstream-feature-unavailable',
    );
  }
  if (status === 403) {
    return transportResultError(
      ERROR_CODES.FEATURE_UNAVAILABLE,
      false,
      status,
      'upstream-amma-scope-missing',
    );
  }
  if (status === 404) {
    return transportResultError(
      ERROR_CODES.UPSTREAM_FAILURE,
      false,
      status,
      definition.id === ammaAgentsGetByIdId ? 'upstream-not-found' : 'upstream-status',
    );
  }
  const code = errorCodeFromUnknown(error);
  if (code === ERROR_CODES.UNKNOWN_OUTCOME) {
    return transportResultError(
      ERROR_CODES.UPSTREAM_FAILURE,
      false,
      status,
      'read-transport-failure',
    );
  }
  if (code !== undefined)
    return transportResultError(code, false, status, 'read-transport-failure');
  if (error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError')) {
    return transportResultError(ERROR_CODES.TIMEOUT, false, status, 'read-transport-timeout');
  }
  return transportResultError(
    ERROR_CODES.UPSTREAM_FAILURE,
    false,
    status,
    'read-transport-failure',
  );
}

function transportBindingError(transport: ExecutorTransport): NormalizedError | undefined {
  const policy = transport.hostPolicy;
  if (policy === undefined) return undefined;
  if (
    policy.serviceOrigin !== AMMA_SERVICE_ORIGIN ||
    policy.credentialAudience !== AMMA_CREDENTIAL_AUDIENCE
  ) {
    return executorError(
      ERROR_CODES.VALIDATION_ERROR,
      'never',
      undefined,
      'amma-transport-binding-invalid',
    );
  }
  return undefined;
}

export function parseAmmaAgentsReadResponse(
  operationId: unknown,
  response: BoundedHttpResponse,
  expectedId?: string,
): ResultEnvelope {
  const definition = ammaAgentsReadOperationDefinition(operationId);
  const error = responseError(definition, response);
  if (error !== undefined) return errorResult(definition.id, error);
  if (definition.id === ammaAgentsListId && response.status === 204) {
    if (response.body.byteLength !== 0) {
      return errorResult(
        definition.id,
        executorError(
          ERROR_CODES.UPSTREAM_FAILURE,
          'never',
          response.status,
          'response-body-nonempty',
        ),
      );
    }
    return successResult(definition.id);
  }
  if (response.body.byteLength === 0) {
    return errorResult(
      definition.id,
      executorError(ERROR_CODES.UPSTREAM_FAILURE, 'never', response.status, 'response-body-empty'),
    );
  }
  if (!jsonMediaType(response.headers.get('content-type'))) {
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
  const validator = ammaAgentsReadResponseValidators[definition.id];
  if (validator === undefined || !validator(value).success) {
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
  if (
    definition.id === ammaAgentsGetByIdId &&
    expectedId !== undefined &&
    (!isRecord(value) ||
      typeof value['id'] !== 'string' ||
      value['id'].toLowerCase() !== expectedId.toLowerCase())
  ) {
    return errorResult(
      definition.id,
      executorError(
        ERROR_CODES.UPSTREAM_FAILURE,
        'never',
        response.status,
        'response-correlation-invalid',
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
export const parseAmmaAgentReadResponse = parseAmmaAgentsReadResponse;
export const parseAmmaAgentsResponse = parseAmmaAgentsReadResponse;
export const parseAmmaAgentResponse = parseAmmaAgentsReadResponse;

export function createAmmaAgentsReadWorkflowHandlers(
  transport: ExecutorTransport,
  _options?: AmmaAgentsReadHandlerOptions,
  composedRegistry?: Registry,
): AmmaAgentsReadWorkflowHandlers {
  const handlers: Record<string, CustomWorkflowHandler> = {};
  for (const definition of definitions) {
    handlers[definition.id] = async ({
      arguments: argumentsValue,
      accountId,
      signal,
      observer,
    }) => {
      const composedOperation = composedRegistry?.operations[definition.id];
      const bindingError = transportBindingError(transport);
      if (bindingError !== undefined) {
        return { result: errorResult(definition.id, bindingError), dispatched: false };
      }
      const request = compileAmmaAgentsReadRequest(
        definition.id,
        argumentsValue,
        accountId,
        signal,
        composedOperation,
      );
      const requestedId =
        definition.id === ammaAgentsGetByIdId && isRecord(argumentsValue)
          ? assertUuid(argumentsValue['id'], 'requested id')
          : undefined;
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
        if (!dispatched) {
          dispatched = true;
          observer.onDispatch();
        }
        return {
          result: parseAmmaAgentsReadResponse(definition.id, response, requestedId),
          dispatched: true,
        };
      } catch (error) {
        return {
          result: errorResult(definition.id, readTransportFailure(error, definition)),
          dispatched,
        };
      }
    };
  }
  return Object.freeze(handlers);
}
export const createAmmaAgentReadWorkflowHandlers = createAmmaAgentsReadWorkflowHandlers;
export const createAmmaAgentsWorkflowHandlers = createAmmaAgentsReadWorkflowHandlers;
export const createAmmaAgentWorkflowHandlers = createAmmaAgentsReadWorkflowHandlers;

export type AmmaAgentsReadComposition = {
  readonly registry: Registry;
  readonly customWorkflowHandlers: AmmaAgentsReadWorkflowHandlers;
};
export type AmmaAgentReadComposition = AmmaAgentsReadComposition;
export type AmmaAgentsComposition = AmmaAgentsReadComposition;

export function composeAmmaAgentsRead(
  registry: Registry,
  transport: ExecutorTransport,
  options?: AmmaAgentsReadHandlerOptions,
  overlayInput: unknown = ammaAgentsReadOverlayProjection,
): AmmaAgentsReadComposition {
  const composedRegistry = composeAmmaAgentsReadRegistry(registry, overlayInput);
  return Object.freeze({
    registry: composedRegistry,
    customWorkflowHandlers: createAmmaAgentsReadWorkflowHandlers(
      transport,
      options,
      composedRegistry,
    ),
  });
}
export const composeAmmaAgentRead = composeAmmaAgentsRead;
export const composeAmmaAgents = composeAmmaAgentsRead;
export const composeAmmaAgent = composeAmmaAgentsRead;
