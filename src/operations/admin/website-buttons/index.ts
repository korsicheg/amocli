import {
  OperationIdSchema,
  RetryPolicySchema,
  operationIdentityFromId,
  type AccountId,
  type OperationId,
  type RetryPolicy,
  type RiskClassification,
} from '../../../contracts/index.js';
import { JsonValueSchema } from '../../../contracts/request.js';
import {
  ERROR_CODES,
  errorResult,
  successResult,
  type NormalizedError,
  type ResultEnvelope,
} from '../../../contracts/result.js';
import {
  errorCodeFromUnknown,
  executorError,
  ExecutorValidationError,
  transportResultError,
} from '../../../executor/errors.js';
import type {
  CustomWorkflowHandler,
  ExecutorTransport,
  MutationFieldExtractor,
  MutationFieldExtractors,
} from '../../../executor/types.js';
import {
  normalizeMutatedFieldPaths,
  collectBodyMutatedFieldPaths,
} from '../../../executor/mutated-fields.js';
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
  WEBSITE_BUTTONS_MAX_DOMAIN_LENGTH,
  WEBSITE_BUTTONS_MAX_LINK_PROPERTIES,
  WEBSITE_BUTTONS_MAX_OPAQUE_DEPTH,
  WEBSITE_BUTTONS_MAX_OPAQUE_PROPERTIES,
  WEBSITE_BUTTONS_MAX_RESPONSE_ITEMS,
  WEBSITE_BUTTONS_MAX_SCRIPT_LENGTH,
  WEBSITE_BUTTONS_MAX_TEXT_LENGTH,
  WEBSITE_BUTTONS_MAX_TRUSTED_WEBSITES,
  WEBSITE_BUTTONS_MAX_URL_LENGTH,
  websiteButtonsConnectOnlineChatId,
  websiteButtonsCreateId,
  websiteButtonsGetBySourceIdId,
  websiteButtonsLimitSchema,
  websiteButtonsListId,
  websiteButtonsOperationIds,
  websiteButtonsOverlayProjection,
  websiteButtonsPageSchema,
  websiteButtonsQueryWithSchema,
  websiteButtonsSourceIdSchema,
  websiteButtonsTextSchema,
  websiteButtonsUpdateId,
} from './overlay.js';

export {
  WEBSITE_BUTTONS_BY_SOURCE_ID_PATH,
  WEBSITE_BUTTONS_ONLINE_CHAT_PATH,
  WEBSITE_BUTTONS_PATH,
  WEBSITE_BUTTONS_MAX_LIST_LIMIT,
  WEBSITE_BUTTONS_MAX_PAGE,
  WEBSITE_BUTTONS_MAX_DOMAIN_LENGTH,
  WEBSITE_BUTTONS_MAX_LINK_PROPERTIES,
  WEBSITE_BUTTONS_MAX_OPAQUE_DEPTH,
  WEBSITE_BUTTONS_MAX_OPAQUE_PROPERTIES,
  WEBSITE_BUTTONS_MAX_RESPONSE_ITEMS,
  WEBSITE_BUTTONS_MAX_SCRIPT_LENGTH,
  WEBSITE_BUTTONS_MAX_TEXT_LENGTH,
  WEBSITE_BUTTONS_MAX_TRUSTED_WEBSITES,
  WEBSITE_BUTTONS_MAX_URL_LENGTH,
  WebsiteButtons_connectOnlineChat,
  WebsiteButtons_create,
  WebsiteButtons_getBySourceId,
  WebsiteButtons_list,
  WebsiteButtons_update,
  websiteButtonConnectOnlineChatId,
  websiteButtonCreateId,
  websiteButtonGetBySourceIdId,
  websiteButtonListId,
  websiteButtonOperationIds,
  websiteButtonOverlay,
  websiteButtonOverlayProjection,
  websiteButtonsConnectOnlineChatId,
  websiteButtonsCreateBodySchema,
  websiteButtonsCreateId,
  websiteButtonsCreateRequestBodySchema,
  websiteButtonsGetBySourceIdId,
  websiteButtonsLimitSchema,
  websiteButtonsListId,
  websiteButtonsOperationIds,
  websiteButtonsReadOperationIds,
  websiteButtonsMutationOperationIds,
  websiteButtonReadOperationIds,
  websiteButtonMutationOperationIds,
  websiteButtonsOverlay,
  websiteButtonsOverlayOperations,
  websiteButtonsOverlayProjection,
  websiteButtonsPageSchema,
  websiteButtonsQueryWithSchema,
  websiteButtonsSourceIdSchema,
  websiteButtonsTextSchema,
  websiteButtonsTrustedWebsiteSchema,
  websiteButtonsUpdateBodySchema,
  websiteButtonsUpdateId,
  websiteButtonsUpdateRequestBodySchema,
  websiteButtonsOverlayOperations as websiteButtonOverlayOperations,
} from './overlay.js';

const MAX_SAFE_ID = Number.MAX_SAFE_INTEGER;
const MAX_INT32 = 2_147_483_647;
const JSON_MEDIA_TYPE = 'application/json';

export type WebsiteButtonsOperationDefinition = {
  readonly id: OperationId;
  readonly request: {
    readonly parameters: readonly RegistryParameter[];
    readonly body: RegistryRequestBody | null;
    readonly inputSchema: JsonSchema;
  };
  readonly response: RegistryResponseProjection;
  readonly risk: RiskClassification;
};
export type WebsiteButtonOperationDefinition = WebsiteButtonsOperationDefinition;
export type WebsiteButtonsResponseValidator = (value: unknown) => ValidationResult;
export type WebsiteButtonResponseValidator = WebsiteButtonsResponseValidator;
export type WebsiteButtonsWorkflowHandlers = Readonly<Record<string, CustomWorkflowHandler>>;
export type WebsiteButtonWorkflowHandlers = WebsiteButtonsWorkflowHandlers;
export type WebsiteButtonsHandlerOptions = Record<never, never>;
export type WebsiteButtonHandlerOptions = WebsiteButtonsHandlerOptions;

const positiveIdSchema: JsonSchema = websiteButtonsSourceIdSchema;
const nullablePipelineIdSchema: JsonSchema = {
  anyOf: [positiveIdSchema, { type: 'null' }],
};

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

function arraySchema(item: JsonSchema, minItems: number, maxItems: number): JsonSchema {
  return { type: 'array', minItems, maxItems, items: item };
}

function nullable(schema: JsonSchema): JsonSchema {
  return { anyOf: [schema, { type: 'null' }] };
}

function jsonBody(schema: JsonSchema): RegistryRequestBody {
  return {
    required: true,
    mediaType: JSON_MEDIA_TYPE,
    schema,
    rawBodyUnwrapped: false,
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

function opaqueValueDefinition(depth: number): JsonSchema {
  const scalar: JsonSchema = {
    anyOf: [
      { type: 'string', maxLength: WEBSITE_BUTTONS_MAX_TEXT_LENGTH },
      { type: 'number' },
      { type: 'boolean' },
      { type: 'null' },
    ],
  };
  if (depth === 0) return scalar;
  const reference: JsonSchema = { $ref: `#/$defs/websiteButtonsOpaqueValue${depth - 1}` };
  return {
    anyOf: [
      scalar,
      {
        type: 'array',
        maxItems: WEBSITE_BUTTONS_MAX_OPAQUE_PROPERTIES,
        items: reference,
      },
      {
        type: 'object',
        maxProperties: WEBSITE_BUTTONS_MAX_OPAQUE_PROPERTIES,
        propertyNames: { type: 'string', maxLength: WEBSITE_BUTTONS_MAX_TEXT_LENGTH },
        additionalProperties: reference,
      },
    ],
  };
}

export const websiteButtonsOpaqueValueDefinitions: Readonly<Record<string, JsonSchema>> =
  Object.freeze(
    Object.fromEntries(
      Array.from({ length: WEBSITE_BUTTONS_MAX_OPAQUE_DEPTH + 1 }, (_, depth) => [
        `websiteButtonsOpaqueValue${depth}`,
        opaqueValueDefinition(depth),
      ]),
    ),
  );
export const websiteButtonsOpaqueValueSchema: JsonSchema = {
  $ref: `#/$defs/websiteButtonsOpaqueValue${WEBSITE_BUTTONS_MAX_OPAQUE_DEPTH}`,
};

function withOpaqueDefinitions(schema: JsonSchema): JsonSchema {
  if (typeof schema === 'boolean')
    throw new TypeError('website button response schema must be an object');
  return { $defs: websiteButtonsOpaqueValueDefinitions, ...schema };
}

const websiteButtonsLinksSchema: JsonSchema = {
  type: 'object',
  maxProperties: WEBSITE_BUTTONS_MAX_LINK_PROPERTIES,
  additionalProperties: websiteButtonsOpaqueValueSchema,
};

const websiteButtonResponseSchemaDefinition = objectSchema(
  {
    account_id: positiveIdSchema,
    source_id: positiveIdSchema,
    button_id: positiveIdSchema,
    is_duplication_control_enabled: { type: 'boolean' },
    name: websiteButtonsTextSchema,
    creation_status: websiteButtonsTextSchema,
    pipeline_id: nullablePipelineIdSchema,
    script: nullable({ type: 'string', maxLength: WEBSITE_BUTTONS_MAX_SCRIPT_LENGTH }),
  },
  ['account_id', 'source_id', 'button_id'],
  websiteButtonsOpaqueValueSchema,
  WEBSITE_BUTTONS_MAX_OPAQUE_PROPERTIES,
);

export const websiteButtonsResponseSchema = withOpaqueDefinitions(
  websiteButtonResponseSchemaDefinition,
);
export const websiteButtonResponseSchema = websiteButtonsResponseSchema;

const websiteButtonsEmbeddedSchema = objectSchema(
  {
    website_buttons: arraySchema(
      websiteButtonsResponseSchema,
      0,
      WEBSITE_BUTTONS_MAX_RESPONSE_ITEMS,
    ),
  },
  ['website_buttons'],
  websiteButtonsOpaqueValueSchema,
  WEBSITE_BUTTONS_MAX_OPAQUE_PROPERTIES,
);

export const websiteButtonsListResponseSchema = withOpaqueDefinitions(
  objectSchema(
    {
      _embedded: websiteButtonsEmbeddedSchema,
      _links: websiteButtonsLinksSchema,
      _page: { type: 'integer', format: 'int32', minimum: 1, maximum: MAX_INT32 },
    },
    ['_embedded'],
    websiteButtonsOpaqueValueSchema,
    WEBSITE_BUTTONS_MAX_OPAQUE_PROPERTIES,
  ),
);

const websiteButtonsCreateResponseSchemaDefinition = objectSchema(
  {
    source_id: positiveIdSchema,
    trusted_websites: arraySchema(
      { type: 'string', maxLength: WEBSITE_BUTTONS_MAX_URL_LENGTH },
      0,
      WEBSITE_BUTTONS_MAX_TRUSTED_WEBSITES,
    ),
  },
  ['source_id'],
  websiteButtonsOpaqueValueSchema,
  WEBSITE_BUTTONS_MAX_OPAQUE_PROPERTIES,
);
export const websiteButtonsCreateResponseSchemaBounded = withOpaqueDefinitions(
  websiteButtonsCreateResponseSchemaDefinition,
);
export const websiteButtonsCreateResponseSchema = websiteButtonsCreateResponseSchemaBounded;

export const websiteButtonsEmptyResponseSchema = withOpaqueDefinitions(
  objectSchema(
    {
      _embedded: websiteButtonsOpaqueValueSchema,
      _links: websiteButtonsLinksSchema,
    },
    [],
    websiteButtonsOpaqueValueSchema,
    WEBSITE_BUTTONS_MAX_OPAQUE_PROPERTIES,
  ),
);
export const websiteButtonEmptyResponseSchema = websiteButtonsEmptyResponseSchema;

const listResponse: RegistryResponseProjection = {
  mediaType: JSON_MEDIA_TYPE,
  schema: websiteButtonsListResponseSchema,
};
const buttonResponse: RegistryResponseProjection = {
  mediaType: JSON_MEDIA_TYPE,
  schema: websiteButtonsResponseSchema,
};
const createResponse: RegistryResponseProjection = {
  mediaType: JSON_MEDIA_TYPE,
  schema: websiteButtonsCreateResponseSchemaBounded,
};
const emptyResponse: RegistryResponseProjection = {
  mediaType: JSON_MEDIA_TYPE,
  schema: websiteButtonsEmptyResponseSchema,
};

const readRisk: RiskClassification = Object.freeze({
  effect: 'read',
  level: 'low',
  reversible: true,
  blastRadius: 'single',
  externalEffect: 'none',
  confirmation: 'never',
});
const createRisk: RiskClassification = Object.freeze({
  effect: 'create-or-action',
  level: 'high',
  reversible: true,
  blastRadius: 'account',
  externalEffect: 'account-configuration-change',
  confirmation: 'required',
});
const updateRisk: RiskClassification = Object.freeze({
  effect: 'update',
  level: 'high',
  reversible: true,
  blastRadius: 'account',
  externalEffect: 'account-configuration-change',
  confirmation: 'required',
});

export const websiteButtonsReadRisk = readRisk;
export const websiteButtonsCreateRisk = createRisk;
export const websiteButtonsUpdateRisk = updateRisk;
export const websiteButtonsConnectOnlineChatRisk = createRisk;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function definitionsForOverlay(
  overlay: NormalizedOverlay,
): readonly WebsiteButtonsOperationDefinition[] {
  const expected = Object.values(websiteButtonsOperationIds).slice().sort();
  const actual = Object.keys(overlay.operations).sort();
  if (actual.length !== expected.length || actual.some((id, index) => id !== expected[index])) {
    throw new Error('website-buttons overlay must contain exactly the operations');
  }
  for (const operationId of expected) {
    if (overlay.operations[operationId]?.rawBody !== false) {
      throw new Error(`website-buttons overlay RAW_BODY projection is invalid: ${operationId}`);
    }
  }
  const createBody = overlay.operations[websiteButtonsCreateId]?.requestBodySchema;
  const updateBody = overlay.operations[websiteButtonsUpdateId]?.requestBodySchema;
  if (createBody === undefined || updateBody === undefined) {
    throw new Error('website-buttons mutation body projections are incomplete');
  }
  for (const operationId of [
    websiteButtonsListId,
    websiteButtonsGetBySourceIdId,
    websiteButtonsConnectOnlineChatId,
  ]) {
    if (overlay.operations[operationId]?.requestBodySchema !== undefined) {
      throw new Error(`website-buttons bodyless operation has a request body: ${operationId}`);
    }
  }
  return [
    {
      id: websiteButtonsListId,
      request: {
        parameters: [
          queryParameter('with', websiteButtonsQueryWithSchema),
          queryParameter('page', websiteButtonsPageSchema),
          queryParameter('limit', websiteButtonsLimitSchema),
        ],
        body: null,
        inputSchema: objectSchema({
          with: websiteButtonsQueryWithSchema,
          page: websiteButtonsPageSchema,
          limit: websiteButtonsLimitSchema,
        }),
      },
      response: listResponse,
      risk: readRisk,
    },
    {
      id: websiteButtonsGetBySourceIdId,
      request: {
        parameters: [
          pathParameter('source_id'),
          queryParameter('with', websiteButtonsQueryWithSchema),
        ],
        body: null,
        inputSchema: objectSchema(
          { source_id: positiveIdSchema, with: websiteButtonsQueryWithSchema },
          ['source_id'],
        ),
      },
      response: buttonResponse,
      risk: readRisk,
    },
    {
      id: websiteButtonsCreateId,
      request: {
        parameters: [],
        body: jsonBody(createBody),
        inputSchema: objectSchema({ body: createBody }, ['body'], false, 1),
      },
      response: createResponse,
      risk: createRisk,
    },
    {
      id: websiteButtonsUpdateId,
      request: {
        parameters: [pathParameter('source_id')],
        body: jsonBody(updateBody),
        inputSchema: objectSchema(
          { source_id: positiveIdSchema, body: updateBody },
          ['source_id', 'body'],
          false,
          2,
        ),
      },
      response: buttonResponse,
      risk: updateRisk,
    },
    {
      id: websiteButtonsConnectOnlineChatId,
      request: {
        parameters: [pathParameter('source_id')],
        body: null,
        inputSchema: objectSchema({ source_id: positiveIdSchema }, ['source_id'], false, 1),
      },
      response: emptyResponse,
      risk: createRisk,
    },
  ];
}

export function normalizeWebsiteButtonsOverlay(
  input: unknown = websiteButtonsOverlayProjection,
): NormalizedOverlay {
  const normalized = normalizeOverlay(input, 't18g-website-buttons');
  definitionsForOverlay(normalized);
  return normalized;
}
export const normalizeWebsiteButtonOverlay = normalizeWebsiteButtonsOverlay;

const defaultOverlay = normalizeWebsiteButtonsOverlay();
const definitions = definitionsForOverlay(defaultOverlay);

function keyed<T extends { readonly id: string }>(
  items: readonly T[],
): Readonly<Record<string, T>> {
  const result: Record<string, T> = {};
  for (const item of items) result[item.id] = item;
  return Object.freeze(result);
}

export const websiteButtonsOperationDefinitions = keyed(definitions);
export const websiteButtonOperationDefinitions = websiteButtonsOperationDefinitions;
export const websiteButtonsReadOperationDefinitions = keyed(
  definitions.filter((definition) => operationIdentityFromId(definition.id).method === 'GET'),
);
export const websiteButtonsMutationOperationDefinitions = keyed(
  definitions.filter((definition) => operationIdentityFromId(definition.id).method !== 'GET'),
);
export const websiteButtonReadOperationDefinitions = websiteButtonsReadOperationDefinitions;
export const websiteButtonMutationOperationDefinitions = websiteButtonsMutationOperationDefinitions;

export const websiteButtonsArgumentSchemas = Object.freeze(
  Object.fromEntries(
    definitions.map((definition) => [definition.id, definition.request.inputSchema]),
  ),
) as Readonly<Record<string, JsonSchema>>;
export const websiteButtonArgumentSchemas = websiteButtonsArgumentSchemas;

export const websiteButtonsResponseValidators = Object.freeze(
  Object.fromEntries(
    definitions.map((definition) => [
      definition.id,
      (value: unknown) => validateJsonValue(value, definition.response.schema),
    ]),
  ),
) as Readonly<Record<string, WebsiteButtonsResponseValidator>>;
export const websiteButtonResponseValidators = websiteButtonsResponseValidators;

export function websiteButtonsOperationDefinition(
  operationId: unknown,
): WebsiteButtonsOperationDefinition {
  const parsed = OperationIdSchema.safeParse(operationId);
  if (!parsed.success) throw new TypeError('website-buttons operation ID is invalid');
  const definition = websiteButtonsOperationDefinitions[parsed.data];
  if (definition === undefined) {
    throw new TypeError(`website-buttons operation is not defined: ${parsed.data}`);
  }
  return definition;
}
export const websiteButtonOperationDefinition = websiteButtonsOperationDefinition;

function sameRisk(left: RiskClassification, right: RiskClassification): boolean {
  return (
    left.effect === right.effect &&
    left.level === right.level &&
    left.reversible === right.reversible &&
    left.blastRadius === right.blastRadius &&
    left.externalEffect === right.externalEffect &&
    left.confirmation === right.confirmation
  );
}

export function composeWebsiteButtonsOperation(
  operation: RegistryOperation,
  definition: WebsiteButtonsOperationDefinition,
): RegistryOperation {
  if (operation.metadata.id !== definition.id) {
    throw new Error(`website-buttons operation definition does not match ${definition.id}`);
  }
  const identity = operationIdentityFromId(definition.id);
  if (
    !operation.dispatchable ||
    identity.product !== 'amocrm' ||
    identity.service !== 'crm' ||
    operation.metadata.product !== 'amocrm' ||
    operation.metadata.service !== 'crm' ||
    operation.metadata.family !== 'sources' ||
    operation.metadata.method !== identity.method ||
    operation.metadata.path !== identity.path ||
    operation.metadata.scope !== 'included' ||
    operation.metadata.availability !== 'documented' ||
    !sameRisk(operation.metadata.risk, definition.risk)
  ) {
    throw new Error(`website-buttons operation risk or path is not owned: ${definition.id}`);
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
export const composeWebsiteButtonOperation = composeWebsiteButtonsOperation;

export function composeWebsiteButtonsRegistry(
  registry: Registry,
  overlayInput: unknown = websiteButtonsOverlayProjection,
): Registry {
  const overlay = normalizeWebsiteButtonsOverlay(overlayInput);
  const operations: Record<string, RegistryOperation> = { ...registry.operations };
  for (const definition of definitionsForOverlay(overlay)) {
    const operation = operations[definition.id];
    if (operation === undefined) {
      throw new Error(`website-buttons operation is missing: ${definition.id}`);
    }
    operations[definition.id] = composeWebsiteButtonsOperation(operation, definition);
  }
  return { ...registry, operations };
}
export const composeWebsiteButtonRegistry = composeWebsiteButtonsRegistry;

function assertArguments(value: unknown, schema: JsonSchema): Record<string, unknown> {
  if (!validateJsonValue(value, schema).success || !isRecord(value)) {
    throw new ExecutorValidationError('website-buttons arguments are invalid');
  }
  return value;
}

function assertSafeId(value: unknown, name: string): number {
  if (
    typeof value !== 'number' ||
    !Number.isSafeInteger(value) ||
    value < 1 ||
    value > MAX_SAFE_ID
  ) {
    throw new ExecutorValidationError(`website-buttons ${name} must be a positive safe integer`);
  }
  return value;
}

function scalarQueryValue(value: unknown, name: string): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  throw new ExecutorValidationError(`website-buttons query parameter ${name} is invalid`);
}

function compilePath(
  definition: WebsiteButtonsOperationDefinition,
  args: Record<string, unknown>,
): string {
  let path = operationIdentityFromId(definition.id).path;
  for (const parameter of definition.request.parameters) {
    if (parameter.location !== 'path') continue;
    if (!Object.hasOwn(args, parameter.name) || args[parameter.name] === undefined) {
      throw new ExecutorValidationError(
        `website-buttons path parameter ${parameter.name} is missing`,
      );
    }
    path = path.replaceAll(
      `{${parameter.name}}`,
      encodeURIComponent(String(assertSafeId(args[parameter.name], parameter.name))),
    );
  }
  if (path.includes('{') || path.includes('}')) {
    throw new ExecutorValidationError('website-buttons operation path is unresolved');
  }
  return path;
}

const WEBSITE_BUTTONS_DOMAIN_LABEL_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/u;

function assertTrustedWebsiteDomain(value: unknown): asserts value is string {
  if (
    typeof value !== 'string' ||
    value.length < 3 ||
    value.length > WEBSITE_BUTTONS_MAX_DOMAIN_LENGTH
  ) {
    throw new ExecutorValidationError('trusted website domain is invalid');
  }
  const domain = value.endsWith('.') ? value.slice(0, -1) : value;
  const labels = domain.split('.');
  if (
    labels.length < 2 ||
    domain.length > WEBSITE_BUTTONS_MAX_DOMAIN_LENGTH ||
    labels.some(
      (label) =>
        label.length === 0 ||
        label.length > 63 ||
        !WEBSITE_BUTTONS_DOMAIN_LABEL_PATTERN.test(label),
    ) ||
    !/[A-Za-z]/u.test(labels[labels.length - 1] ?? '')
  ) {
    throw new ExecutorValidationError('trusted website must be a bare domain');
  }
}

function assertTrustedWebsitesBody(operationId: OperationId, body: unknown): void {
  if (!isRecord(body)) return;
  const trusted = body['trusted_websites'];
  if (operationId === websiteButtonsCreateId) {
    if (trusted !== undefined) {
      if (!Array.isArray(trusted)) throw new ExecutorValidationError('trusted_websites is invalid');
      for (const value of trusted) assertTrustedWebsiteDomain(value);
    }
    return;
  }
  if (operationId !== websiteButtonsUpdateId || !isRecord(trusted)) return;
  const additions = trusted['add'];
  if (!Array.isArray(additions))
    throw new ExecutorValidationError('trusted_websites.add is invalid');
  for (const value of additions) assertTrustedWebsiteDomain(value);
}

function serializeBody(value: unknown): string {
  try {
    const serialized = JSON.stringify(value);
    if (serialized === undefined) throw new Error('undefined');
    return serialized;
  } catch {
    throw new ExecutorValidationError('website-buttons request body cannot be serialized');
  }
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
export const websiteButtonsReadRetryPolicy = readRetryPolicy;
export const websiteButtonReadRetryPolicy = readRetryPolicy;

export function compileWebsiteButtonsRequest(
  operationId: unknown,
  argumentsValue: unknown,
  accountId: AccountId,
  signal: AbortSignal,
  composedOperation?: RegistryOperation,
): TransportRequest {
  const definition = websiteButtonsOperationDefinition(operationId);
  const inputSchema = composedOperation?.request.inputSchema ?? definition.request.inputSchema;
  const args = assertArguments(argumentsValue, inputSchema);
  const requestBody = composedOperation?.request.body ?? definition.request.body;
  let body: string | undefined;
  if (requestBody !== null) {
    if (!Object.hasOwn(args, 'body') || args['body'] === undefined) {
      throw new ExecutorValidationError('website-buttons request body is missing');
    }
    assertTrustedWebsitesBody(definition.id, args['body']);
    body = serializeBody(args['body']);
  }
  const query = new URLSearchParams();
  for (const parameter of definition.request.parameters) {
    if (parameter.location !== 'query') continue;
    const value = args[parameter.name];
    if (value !== undefined) query.append(parameter.name, scalarQueryValue(value, parameter.name));
  }
  const response = composedOperation?.response ?? definition.response;
  const identity = operationIdentityFromId(definition.id);
  if (identity.method === 'ANY') {
    throw new ExecutorValidationError('website-buttons operation is not callable');
  }
  return {
    accountId,
    method: identity.method,
    path: compilePath(definition, args),
    effect: composedOperation?.metadata.risk.effect ?? definition.risk.effect,
    operationId: definition.id,
    headers: {
      accept: response.mediaType,
      ...(body === undefined ? {} : { 'content-type': requestBody?.mediaType ?? JSON_MEDIA_TYPE }),
    },
    ...(body === undefined ? {} : { body }),
    ...(query.size === 0 ? {} : { query }),
    ...(identity.method === 'GET' ? { retryPolicy: readRetryPolicy } : {}),
    signal,
  };
}
export const compileWebsiteButtonRequest = compileWebsiteButtonsRequest;

function jsonMediaType(mediaType: string | null | undefined): boolean {
  if (mediaType === null || mediaType === undefined) return false;
  return mediaType.toLowerCase().split(';', 1)[0]?.trim() === JSON_MEDIA_TYPE;
}

function responseError(response: BoundedHttpResponse, read: boolean): NormalizedError | undefined {
  if (response.status === 200) return undefined;
  if (response.status === 400 || response.status === 422) {
    return executorError(
      ERROR_CODES.VALIDATION_ERROR,
      'never',
      response.status,
      'upstream-validation',
    );
  }
  if (response.status === 401 || response.status === 403) {
    return executorError(
      ERROR_CODES.AUTHENTICATION_ERROR,
      'never',
      response.status,
      response.status === 403 ? 'upstream-rights' : 'upstream-authentication',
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
      read ? ERROR_CODES.TIMEOUT : ERROR_CODES.UNKNOWN_OUTCOME,
      read ? 'safe' : 'after-reconciliation',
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
  if (read && response.status >= 200 && response.status < 300) {
    return executorError(
      ERROR_CODES.UPSTREAM_FAILURE,
      'never',
      response.status,
      'response-status-invalid',
    );
  }
  if (!read && response.status >= 200 && response.status < 300) {
    return executorError(
      ERROR_CODES.UNKNOWN_OUTCOME,
      'after-reconciliation',
      response.status,
      'response-status-invalid',
    );
  }
  if (!read && (response.status >= 300 || (response.status >= 500 && response.status <= 599))) {
    return executorError(
      ERROR_CODES.UNKNOWN_OUTCOME,
      'after-reconciliation',
      response.status,
      'upstream-ambiguous-status',
    );
  }
  return executorError(ERROR_CODES.UPSTREAM_FAILURE, 'never', response.status, 'upstream-status');
}

function invalidResponse(
  operationId: OperationId,
  response: BoundedHttpResponse,
  read: boolean,
  reason: string,
): ResultEnvelope {
  return errorResult(
    operationId,
    executorError(
      read ? ERROR_CODES.UPSTREAM_FAILURE : ERROR_CODES.UNKNOWN_OUTCOME,
      read ? 'never' : 'after-reconciliation',
      response.status,
      reason,
    ),
  );
}

export type WebsiteButtonsResponseContext = {
  readonly expectedAccountId?: AccountId;
  readonly expectedSourceId?: number;
};

function responseItems(value: unknown): readonly Record<string, unknown>[] {
  if (!isRecord(value)) return [];
  const embedded = value['_embedded'];
  if (!isRecord(embedded) || !Array.isArray(embedded['website_buttons'])) return [];
  return embedded['website_buttons'].filter(isRecord);
}

function assertBoundAccount(
  value: Record<string, unknown>,
  expectedAccountId: AccountId | undefined,
): void {
  if (expectedAccountId === undefined) return;
  if (String(value['account_id']) !== expectedAccountId) {
    throw new Error('website button account binding does not match the configured account');
  }
}

function assertBoundSource(
  value: Record<string, unknown>,
  expectedSourceId: number | undefined,
): void {
  if (expectedSourceId === undefined) return;
  if (value['source_id'] !== expectedSourceId) {
    throw new Error('website button source binding does not match the requested source');
  }
}

function assertResponseCorrelation(
  definition: WebsiteButtonsOperationDefinition,
  value: unknown,
  context: WebsiteButtonsResponseContext,
): void {
  const method = operationIdentityFromId(definition.id).method;
  if (definition.id === websiteButtonsListId) {
    for (const item of responseItems(value)) assertBoundAccount(item, context.expectedAccountId);
    return;
  }
  if (definition.id === websiteButtonsGetBySourceIdId || definition.id === websiteButtonsUpdateId) {
    if (!isRecord(value)) throw new Error('website button response is not an object');
    assertBoundAccount(value, context.expectedAccountId);
    assertBoundSource(value, context.expectedSourceId);
    return;
  }
  if (definition.id === websiteButtonsCreateId) {
    if (!isRecord(value) || typeof value['source_id'] !== 'number') {
      throw new Error('website button create response identity is missing');
    }
    return;
  }
  if (method === 'POST' && definition.id === websiteButtonsConnectOnlineChatId) return;
  throw new Error('website button response correlation is unsupported');
}

export function parseWebsiteButtonsResponse(
  operationId: unknown,
  response: BoundedHttpResponse,
  context: WebsiteButtonsResponseContext = {},
): ResultEnvelope {
  const definition = websiteButtonsOperationDefinition(operationId);
  const read = operationIdentityFromId(definition.id).method === 'GET';
  const error = responseError(response, read);
  if (error !== undefined) return errorResult(definition.id, error);
  if (response.body.byteLength === 0)
    return invalidResponse(
      definition.id,
      response,
      read,
      read ? 'empty-read-response' : 'empty-mutation-response',
    );
  if (!jsonMediaType(response.headers.get('content-type'))) {
    return invalidResponse(definition.id, response, read, 'response-media-type-invalid');
  }
  let value: unknown;
  try {
    value = response.json();
  } catch {
    return invalidResponse(definition.id, response, read, 'response-json-invalid');
  }
  const validator = websiteButtonsResponseValidators[definition.id];
  if (validator === undefined || !validator(value).success) {
    return invalidResponse(definition.id, response, read, 'response-schema-invalid');
  }
  try {
    assertResponseCorrelation(definition, value, context);
  } catch {
    return invalidResponse(definition.id, response, read, 'response-correlation-invalid');
  }
  const parsed = JsonValueSchema.safeParse(value);
  if (!parsed.success)
    return invalidResponse(definition.id, response, read, 'response-value-invalid');
  return successResult(definition.id, parsed.data);
}
export const parseWebsiteButtonResponse = parseWebsiteButtonsResponse;

function readTransportFailure(error: unknown): NormalizedError {
  const rawStatus =
    error instanceof Error ? (error as Error & { status?: unknown }).status : undefined;
  const status =
    typeof rawStatus === 'number' && rawStatus >= 0 && rawStatus <= 599 ? rawStatus : undefined;
  const code = errorCodeFromUnknown(error);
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

function transportMutationFailure(error: unknown): NormalizedError {
  const rawStatus =
    error instanceof Error ? (error as Error & { status?: unknown }).status : undefined;
  const status =
    typeof rawStatus === 'number' && rawStatus >= 0 && rawStatus <= 599 ? rawStatus : undefined;
  return executorError(
    ERROR_CODES.UNKNOWN_OUTCOME,
    'after-reconciliation',
    status,
    status === 408
      ? 'upstream-timeout'
      : status !== undefined && status >= 500
        ? 'upstream-ambiguous-status'
        : 'mutation-dispatch-failure',
  );
}

export function extractWebsiteButtonsMutationFieldPaths(
  argumentsValue: unknown,
  operation: RegistryOperation,
): readonly string[] {
  const operationId = operation.metadata.id;
  if (operationId === websiteButtonsConnectOnlineChatId) {
    return normalizeMutatedFieldPaths(['/action']);
  }
  if (operationId === websiteButtonsCreateId || operationId === websiteButtonsUpdateId) {
    return normalizeMutatedFieldPaths(collectBodyMutatedFieldPaths(argumentsValue));
  }
  throw new ExecutorValidationError(`website-buttons operation is not a mutation: ${operationId}`);
}

export const websiteButtonsMutationFieldExtractors: Readonly<
  Record<string, MutationFieldExtractor>
> = Object.freeze({
  [websiteButtonsCreateId]: extractWebsiteButtonsMutationFieldPaths,
  [websiteButtonsUpdateId]: extractWebsiteButtonsMutationFieldPaths,
  [websiteButtonsConnectOnlineChatId]: extractWebsiteButtonsMutationFieldPaths,
});
export const websiteButtonMutationFieldExtractors = websiteButtonsMutationFieldExtractors;
export const mutationFieldExtractors: MutationFieldExtractors =
  websiteButtonsMutationFieldExtractors;

export function createWebsiteButtonsWorkflowHandlers(
  transport: ExecutorTransport,
  _options?: WebsiteButtonsHandlerOptions,
  composedRegistry?: Registry,
): WebsiteButtonsWorkflowHandlers {
  const handlers: Record<string, CustomWorkflowHandler> = {};
  for (const baseDefinition of definitions) {
    handlers[baseDefinition.id] = async ({
      arguments: argumentsValue,
      accountId,
      signal,
      observer,
    }) => {
      const composedOperation = composedRegistry?.operations[baseDefinition.id];
      const request = compileWebsiteButtonsRequest(
        baseDefinition.id,
        argumentsValue,
        accountId,
        signal,
        composedOperation,
      );
      const read = operationIdentityFromId(baseDefinition.id).method === 'GET';
      let dispatched = false;
      const transportObserver = {
        onDispatch: () => {
          if (dispatched) return;
          dispatched = true;
          observer.onDispatch();
        },
      };
      try {
        const upstream = await transport.request(request, transportObserver);
        if (!dispatched) {
          dispatched = true;
          observer.onDispatch();
        }
        const args = isRecord(argumentsValue) ? argumentsValue : {};
        const expectedSourceId =
          baseDefinition.id === websiteButtonsGetBySourceIdId ||
          baseDefinition.id === websiteButtonsUpdateId
            ? typeof args['source_id'] === 'number'
              ? args['source_id']
              : undefined
            : undefined;
        return {
          result: parseWebsiteButtonsResponse(baseDefinition.id, upstream, {
            expectedAccountId: accountId,
            ...(expectedSourceId === undefined ? {} : { expectedSourceId }),
          }),
          dispatched: true,
        };
      } catch (error) {
        if (read) {
          return {
            result: errorResult(baseDefinition.id, readTransportFailure(error)),
            dispatched,
          };
        }
        if (!dispatched) throw error;
        return {
          result: errorResult(baseDefinition.id, transportMutationFailure(error)),
          dispatched: true,
        };
      }
    };
  }
  return Object.freeze(handlers);
}
export const createWebsiteButtonWorkflowHandlers = createWebsiteButtonsWorkflowHandlers;

export type WebsiteButtonsComposition = {
  readonly registry: Registry;
  readonly customWorkflowHandlers: WebsiteButtonsWorkflowHandlers;
  readonly mutationFieldExtractors: MutationFieldExtractors;
};
export type WebsiteButtonComposition = WebsiteButtonsComposition;

export function composeWebsiteButtons(
  registry: Registry,
  transport: ExecutorTransport,
  options?: WebsiteButtonsHandlerOptions,
  overlayInput: unknown = websiteButtonsOverlayProjection,
): WebsiteButtonsComposition {
  const composedRegistry = composeWebsiteButtonsRegistry(registry, overlayInput);
  return Object.freeze({
    registry: composedRegistry,
    customWorkflowHandlers: createWebsiteButtonsWorkflowHandlers(
      transport,
      options,
      composedRegistry,
    ),
    mutationFieldExtractors: websiteButtonsMutationFieldExtractors,
  });
}
export const composeWebsiteButton = composeWebsiteButtons;
export const composeWebsiteButtonsOperations = composeWebsiteButtons;
