import {
  canonicalOperationId,
  OperationIdSchema,
  operationIdentityFromId,
  RetryPolicySchema,
  type OperationId,
  type RetryPolicy,
} from '../../../../contracts/index.js';
import type { AccountId } from '../../../../contracts/account.js';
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
import { normalizeOverlay, type NormalizedOverlay } from '../../../../registry/overlay.js';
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
import type { BoundedHttpResponse, TransportRequest } from '../../../../transport/client.js';
import type { RiskClassification } from '../../../../contracts/risk.js';
import { contactChatOverlayProjection } from './overlay.js';

const MAX_SAFE_ID = Number.MAX_SAFE_INTEGER;
const API_MAX_ITEMS = 250;
const RECOMMENDED_BATCH_SIZE = 50;
const MAX_REQUEST_ID_LENGTH = 128;
const JSON_MEDIA_TYPE = 'application/json';
const CONTACT_CHATS_PATH = '/api/v4/contacts/chats';
const CHAT_UUID_PATTERN =
  '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';

export const CONTACT_CHATS_API_MAX_ITEMS = API_MAX_ITEMS;
export const CONTACT_CHATS_BATCH_MAX = RECOMMENDED_BATCH_SIZE;
export const DEFAULT_CONTACT_CHATS_BATCH_MAX = CONTACT_CHATS_BATCH_MAX;
export const PROJECT_CONTACT_CHATS_BATCH_MAX = CONTACT_CHATS_BATCH_MAX;
export const contactChatsBatchLimits = Object.freeze({
  apiMaxItems: API_MAX_ITEMS,
  recommendedDefaultItems: RECOMMENDED_BATCH_SIZE,
});

export const contactChatsListId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'GET',
  path: CONTACT_CHATS_PATH,
});
export const contactChatsLinkId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'POST',
  path: CONTACT_CHATS_PATH,
});
export const contactChatListId = contactChatsListId;
export const contactChatLinkId = contactChatsLinkId;
export const contactChatsGetId = contactChatsListId;
export const contactChatsCreateId = contactChatsLinkId;
export const contactChatsListOperationId = contactChatsListId;
export const contactChatsLinkOperationId = contactChatsLinkId;

export const contactChatsOperationIds = Object.freeze({
  ContactChats_list: contactChatsListId,
  ContactChats_link: contactChatsLinkId,
});
export const contactChatOperationIds = contactChatsOperationIds;

export const contactChatsMutationFieldExtractors: Readonly<Record<string, MutationFieldExtractor>> =
  Object.freeze({
    [contactChatsLinkId]: collectBodyMutatedFieldPaths,
  });
export const contactChatMutationFieldExtractors = contactChatsMutationFieldExtractors;
export const mutationFieldExtractors: MutationFieldExtractors = contactChatsMutationFieldExtractors;

export const contactChatsAvailability = Object.freeze({
  ContactChats_list: 'documented',
  ContactChats_link: 'documented',
} as const);
export const contactChatAvailability = contactChatsAvailability;

export type ContactChatOperationDefinition = {
  readonly id: OperationId;
  readonly request: {
    readonly parameters: readonly RegistryParameter[];
    readonly body: RegistryRequestBody | null;
    readonly inputSchema: JsonSchema;
  };
  readonly response: RegistryResponseProjection;
  readonly risk: RiskClassification;
};
export type ContactChatsOperationDefinition = ContactChatOperationDefinition;
export type ContactChatResponseValidator = (value: unknown) => ValidationResult;
export type ContactChatsResponseValidator = ContactChatResponseValidator;
export type ContactChatWorkflowHandlers = Readonly<Record<string, CustomWorkflowHandler>>;
export type ContactChatsWorkflowHandlers = ContactChatWorkflowHandlers;
export type ContactChatHandlerOptions = { readonly maxBatchSize?: number };
export type ContactChatsHandlerOptions = ContactChatHandlerOptions;

const positiveIdSchema: JsonSchema = {
  type: 'integer',
  format: 'int64',
  minimum: 1,
  maximum: MAX_SAFE_ID,
};

const chatIdentifierSchema: JsonSchema = {
  type: 'string',
  minLength: 36,
  maxLength: 36,
  pattern: CHAT_UUID_PATTERN,
};

const requestIdSchema: JsonSchema = {
  type: 'string',
  minLength: 1,
  maxLength: MAX_REQUEST_ID_LENGTH,
};

const chatLinkItemSchema: JsonSchema = {
  type: 'object',
  properties: {
    chat_id: chatIdentifierSchema,
    contact_id: positiveIdSchema,
    request_id: requestIdSchema,
  },
  required: ['chat_id', 'contact_id'],
  additionalProperties: false,
};

const chatLinkBodySchema: JsonSchema = {
  type: 'array',
  minItems: 1,
  maxItems: API_MAX_ITEMS,
  items: chatLinkItemSchema,
};

const chatLinksResponseSchema: JsonSchema = {
  type: 'object',
  properties: {
    _embedded: {
      type: 'object',
      properties: {
        chats: {
          type: 'array',
          minItems: 0,
          maxItems: API_MAX_ITEMS,
          items: chatLinkItemSchema,
        },
      },
      required: ['chats'],
      additionalProperties: true,
    },
    _links: { type: 'object', additionalProperties: true },
  },
  required: ['_embedded'],
  additionalProperties: true,
};

const chatFilterSchema: JsonSchema = {
  type: 'object',
  properties: {
    contact_id: positiveIdSchema,
    chat_id: chatIdentifierSchema,
  },
  required: [],
  additionalProperties: false,
};

const readParameters: readonly RegistryParameter[] = [
  {
    name: 'contact_id',
    location: 'query',
    required: false,
    repeated: false,
    nullable: false,
    schema: positiveIdSchema,
  },
  {
    name: 'chat_id',
    location: 'query',
    required: false,
    repeated: false,
    nullable: false,
    schema: chatIdentifierSchema,
  },
];

const readInputSchema: JsonSchema = {
  ...chatFilterSchema,
  properties: {
    contact_id: positiveIdSchema,
    chat_id: chatIdentifierSchema,
  },
};

const linkBody: RegistryRequestBody = {
  required: true,
  mediaType: JSON_MEDIA_TYPE,
  schema: chatLinkBodySchema,
  rawBodyUnwrapped: false,
};

const readRisk: RiskClassification = {
  effect: 'read',
  level: 'medium',
  reversible: true,
  blastRadius: 'single',
  externalEffect: 'none',
  confirmation: 'never',
};

const linkRisk: RiskClassification = {
  effect: 'create-or-action',
  level: 'medium',
  reversible: true,
  blastRadius: 'batch-or-account',
  externalEffect: 'association-change',
  confirmation: 'conditional',
};

const definitions: readonly ContactChatOperationDefinition[] = [
  {
    id: contactChatsListId,
    request: {
      parameters: readParameters,
      body: null,
      inputSchema: readInputSchema,
    },
    response: { mediaType: JSON_MEDIA_TYPE, schema: chatLinksResponseSchema },
    risk: readRisk,
  },
  {
    id: contactChatsLinkId,
    request: {
      parameters: [],
      body: linkBody,
      inputSchema: {
        type: 'object',
        properties: { body: chatLinkBodySchema },
        required: ['body'],
        additionalProperties: false,
      },
    },
    response: { mediaType: JSON_MEDIA_TYPE, schema: chatLinksResponseSchema },
    risk: linkRisk,
  },
];

function keyed<T extends { readonly id: string }>(
  items: readonly T[],
): Readonly<Record<string, T>> {
  const result: Record<string, T> = {};
  for (const item of items) result[item.id] = item;
  return Object.freeze(result);
}

export const contactChatsOperationDefinitions = keyed(definitions);
export const contactChatOperationDefinitions = contactChatsOperationDefinitions;
export const contactChatsDefinitions = contactChatsOperationDefinitions;
export const contactChatDefinitions = contactChatsOperationDefinitions;
export const contactChatsAssociationOperationDefinitions = contactChatsOperationDefinitions;

export const contactChatsArgumentSchemas = Object.freeze(
  Object.fromEntries(
    definitions.map((definition) => [definition.id, definition.request.inputSchema]),
  ),
) as Readonly<Record<string, JsonSchema>>;
export const contactChatArgumentSchemas = contactChatsArgumentSchemas;

export const contactChatsResponseValidators = Object.freeze(
  Object.fromEntries(
    definitions.map((definition) => [
      definition.id,
      (value: unknown) => validateJsonValue(value, definition.response.schema),
    ]),
  ),
) as Readonly<Record<string, ContactChatResponseValidator>>;
export const contactChatResponseValidators = contactChatsResponseValidators;

export function contactChatsOperationDefinition(
  operationId: unknown,
): ContactChatOperationDefinition {
  const parsed = OperationIdSchema.safeParse(operationId);
  if (!parsed.success) throw new TypeError('contact-chats operation ID is invalid');
  const definition = contactChatsOperationDefinitions[parsed.data];
  if (definition === undefined) {
    throw new TypeError(`contact-chats operation is not defined: ${parsed.data}`);
  }
  return definition;
}
export const contactChatOperationDefinition = contactChatsOperationDefinition;

function overlayBodySchema(overlay: NormalizedOverlay, operationId: OperationId): JsonSchema {
  const schema = overlay.operations[operationId]?.requestBodySchema;
  if (schema === undefined)
    throw new Error(`contact-chats overlay body is missing: ${operationId}`);
  return schema;
}

export function normalizeContactChatsOverlay(
  input: unknown = contactChatOverlayProjection,
): NormalizedOverlay {
  const normalized = normalizeOverlay(input, 't12d-contact-chats');
  const actual = Object.keys(normalized.operations).sort();
  const expected = definitions.map((definition) => definition.id).sort();
  if (actual.length !== expected.length || actual.some((id, index) => id !== expected[index])) {
    throw new Error('contact-chats overlay must contain exactly the operations');
  }
  for (const definition of definitions) {
    const correction = normalized.operations[definition.id];
    if (correction?.rawBody !== false) {
      throw new Error(`contact-chats overlay RAW_BODY correction is missing: ${definition.id}`);
    }
    if (definition.request.body === null) {
      if (correction.requestBodySchema !== undefined) {
        throw new Error(
          `contact-chats read overlay must not define a request body: ${definition.id}`,
        );
      }
    } else if (correction.requestBodySchema === undefined) {
      throw new Error(`contact-chats overlay request body is missing: ${definition.id}`);
    }
  }
  return normalized;
}

const defaultContactChatsOverlay = normalizeContactChatsOverlay();

function definitionWithOverlay(
  definition: ContactChatOperationDefinition,
  overlay: NormalizedOverlay,
): ContactChatOperationDefinition {
  if (definition.request.body === null) return definition;
  const schema = overlayBodySchema(overlay, definition.id);
  return {
    ...definition,
    request: {
      ...definition.request,
      body: { ...definition.request.body, schema },
      inputSchema: {
        type: 'object',
        properties: { body: schema },
        required: ['body'],
        additionalProperties: false,
      },
    },
  };
}

export function composeContactChatsOperation(
  operation: RegistryOperation,
  definition: ContactChatOperationDefinition,
): RegistryOperation {
  if (operation.metadata.id !== definition.id) {
    throw new Error(`contact-chats operation definition does not match ${operation.metadata.id}`);
  }
  const identity = operationIdentityFromId(definition.id);
  if (
    operation.metadata.family !== 'entity-links' ||
    identity.product !== 'amocrm' ||
    identity.service !== 'crm' ||
    identity.method !== operation.metadata.method ||
    identity.path !== operation.metadata.path
  ) {
    throw new Error(`contact-chats operation has incompatible metadata: ${definition.id}`);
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

export function composeContactChatsRegistry(
  registry: Registry,
  overlayInput: unknown = contactChatOverlayProjection,
): Registry {
  const overlay = normalizeContactChatsOverlay(overlayInput);
  const operations: Record<string, RegistryOperation> = { ...registry.operations };
  for (const definition of definitions.map((item) => definitionWithOverlay(item, overlay))) {
    const operation = operations[definition.id];
    if (operation === undefined)
      throw new Error(`contact-chats operation is missing: ${definition.id}`);
    operations[definition.id] = composeContactChatsOperation(operation, definition);
  }
  return { ...registry, operations };
}
export const composeContactChatRegistry = composeContactChatsRegistry;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function assertArguments(value: unknown): Record<string, unknown> {
  if (!isRecord(value)) throw new TypeError('contact-chats arguments are invalid');
  return value;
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

function assertChatIdentifier(value: unknown, name: string): string {
  if (typeof value !== 'string' || !new RegExp(CHAT_UUID_PATTERN, 'u').test(value)) {
    throw new TypeError(`${name} must be a UUID chat identifier`);
  }
  return value;
}

function appendQuery(query: URLSearchParams, name: string, value: unknown): void {
  if (name === 'contact_id') {
    query.append(name, String(assertPositiveId(value, name)));
    return;
  }
  if (name === 'chat_id') {
    query.append(name, assertChatIdentifier(value, name));
    return;
  }
  throw new TypeError(`contact-chats query parameter is not supported: ${name}`);
}

function serializeBody(value: unknown): string {
  let serialized: string | undefined;
  try {
    serialized = JSON.stringify(value);
  } catch {
    throw new TypeError('contact-chats request body cannot be serialized');
  }
  if (serialized === undefined)
    throw new TypeError('contact-chats request body cannot be serialized');
  return serialized;
}

export type ContactChatPair = {
  readonly contactId: number;
  readonly chatId: string;
};

export type ContactChatResponseCorrelation = {
  readonly count?: number;
  readonly pairs?: readonly ContactChatPair[];
  readonly contactIds?: readonly number[];
  readonly chatIds?: readonly string[];
  readonly requestIds?: readonly (string | undefined)[];
};

function contactChatPairs(body: unknown): ContactChatPair[] {
  if (!Array.isArray(body)) throw new TypeError('contact-chats request body is invalid');
  return body.map((item) => {
    if (!isRecord(item)) throw new TypeError('contact-chats request item is invalid');
    return {
      contactId: assertPositiveId(item['contact_id'], 'contact_id'),
      chatId: assertChatIdentifier(item['chat_id'], 'chat_id'),
    };
  });
}

function requestCorrelation(argumentsValue: unknown): ContactChatResponseCorrelation {
  const args = assertArguments(argumentsValue);
  const body = args['body'];
  const pairs = contactChatPairs(body);
  const requestIds: string[] = [];
  const seen = new Set<string>();
  if (!Array.isArray(body)) throw new TypeError('contact-chats request body is invalid');
  for (const item of body) {
    if (!isRecord(item) || item['request_id'] === undefined) continue;
    const requestId = item['request_id'];
    if (
      typeof requestId !== 'string' ||
      requestId.length === 0 ||
      requestId.length > MAX_REQUEST_ID_LENGTH
    ) {
      throw new TypeError('contact-chats request_id is invalid');
    }
    if (seen.has(requestId)) throw new TypeError('contact-chats request_id values must be unique');
    seen.add(requestId);
    requestIds.push(requestId);
  }
  return { count: pairs.length, pairs, requestIds };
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

export function compileContactChatsRequest(
  operationId: unknown,
  argumentsValue: unknown,
  accountId: AccountId,
  signal: AbortSignal,
  composedOperation?: RegistryOperation,
): TransportRequest {
  const definition = contactChatsOperationDefinition(operationId);
  const inputSchema = composedOperation?.request.inputSchema ?? definition.request.inputSchema;
  const validation = validateJsonValue(argumentsValue, inputSchema);
  if (!validation.success) throw new TypeError('contact-chats arguments are invalid');
  const args = assertArguments(argumentsValue);
  const identity = operationIdentityFromId(definition.id);
  if (identity.method === 'GET') {
    const query = new URLSearchParams();
    for (const parameter of definition.request.parameters) {
      if (parameter.location !== 'query') continue;
      const value = args[parameter.name];
      if (value !== undefined) appendQuery(query, parameter.name, value);
    }
    return {
      accountId,
      method: 'GET',
      path: CONTACT_CHATS_PATH,
      effect: 'read',
      operationId: definition.id,
      headers: { accept: composedOperation?.response?.mediaType ?? definition.response.mediaType },
      signal,
      retryPolicy: readRetryPolicy,
      ...(query.size === 0 ? {} : { query }),
    };
  }
  if (identity.method !== 'POST')
    throw new TypeError('contact-chats operation method is not callable');
  const requestBody = composedOperation?.request.body ?? definition.request.body;
  if (requestBody === null || !Object.hasOwn(args, 'body') || args['body'] === undefined) {
    throw new TypeError('contact-chats request body is missing');
  }
  requestCorrelation(argumentsValue);
  return {
    accountId,
    method: 'POST',
    path: CONTACT_CHATS_PATH,
    effect: composedOperation?.metadata.risk.effect ?? linkRisk.effect,
    operationId: definition.id,
    headers: {
      accept: composedOperation?.response?.mediaType ?? definition.response.mediaType,
      'content-type': requestBody.mediaType,
    },
    body: serializeBody(args['body']),
    signal,
  };
}
export const compileContactChatRequest = compileContactChatsRequest;

function jsonMediaType(mediaType: string | null | undefined): boolean {
  if (mediaType === null || mediaType === undefined) return false;
  const value = mediaType.toLowerCase().split(';', 1)[0] ?? '';
  return value === 'application/json' || value.endsWith('+json');
}

function responseError(
  response: BoundedHttpResponse,
  mutation: boolean,
): NormalizedError | undefined {
  if (response.status >= 200 && response.status < 300) return undefined;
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
      mutation ? 'after-reconciliation' : 'safe',
      response.status,
      'upstream-timeout',
    );
  }
  if (response.status === 429) {
    return executorError(
      ERROR_CODES.THROTTLED,
      mutation ? 'never' : 'safe',
      response.status,
      'upstream-throttled',
    );
  }
  return executorError(ERROR_CODES.UPSTREAM_FAILURE, 'never', response.status, 'upstream-status');
}

function responseChats(value: unknown): readonly Record<string, unknown>[] {
  if (!isRecord(value)) return [];
  const embedded = value['_embedded'];
  if (!isRecord(embedded) || !Array.isArray(embedded['chats'])) return [];
  return embedded['chats'].filter(isRecord);
}

function pairKey(pair: ContactChatPair): string {
  return `${pair.contactId}\u0000${pair.chatId}`;
}

function assertResponseCorrelation(
  value: unknown,
  correlation: ContactChatResponseCorrelation | undefined,
): void {
  if (correlation === undefined) return;
  const items = responseChats(value);
  const expectedCount =
    correlation.count ??
    correlation.pairs?.length ??
    (correlation.contactIds !== undefined ? correlation.contactIds.length : undefined);
  if (expectedCount !== undefined && items.length !== expectedCount) {
    throw new Error('contact-chats response item count does not match the submitted batch');
  }
  const expected = new Map<string, number>();
  if (correlation.pairs !== undefined) {
    for (const pair of correlation.pairs) {
      const key = pairKey(pair);
      expected.set(key, (expected.get(key) ?? 0) + 1);
    }
  } else if (correlation.contactIds !== undefined || correlation.chatIds !== undefined) {
    if (
      correlation.contactIds === undefined ||
      correlation.chatIds === undefined ||
      correlation.contactIds.length !== correlation.chatIds.length
    ) {
      throw new Error('contact-chats target correlation is incomplete');
    }
    correlation.contactIds.forEach((contactId, index) => {
      const chatId = correlation.chatIds?.[index];
      if (chatId === undefined) throw new Error('contact-chats target correlation is incomplete');
      const key = pairKey({
        contactId: assertPositiveId(contactId, 'submitted contact_id'),
        chatId: assertChatIdentifier(chatId, 'submitted chat_id'),
      });
      expected.set(key, (expected.get(key) ?? 0) + 1);
    });
  }
  const actual = new Map<string, number>();
  const responseRequestIds: string[] = [];
  for (const item of items) {
    const contactId = assertPositiveId(item['contact_id'], 'response contact_id');
    const chatId = assertChatIdentifier(item['chat_id'], 'response chat_id');
    const key = pairKey({ contactId, chatId });
    actual.set(key, (actual.get(key) ?? 0) + 1);
    if (typeof item['request_id'] === 'string') responseRequestIds.push(item['request_id']);
  }
  if (
    expected.size > 0 &&
    (expected.size !== actual.size ||
      [...expected].some(([key, count]) => actual.get(key) !== count))
  ) {
    throw new Error('contact-chats response targets do not match the submitted batch');
  }
  if (new Set(responseRequestIds).size !== responseRequestIds.length) {
    throw new Error('contact-chats response request IDs are not unique');
  }
  const submittedRequestIds = (correlation.requestIds ?? []).filter(
    (requestId): requestId is string => typeof requestId === 'string',
  );
  if (submittedRequestIds.length > 0 && responseRequestIds.length > 0) {
    const submitted = new Set(submittedRequestIds);
    if (
      responseRequestIds.length !== submittedRequestIds.length ||
      responseRequestIds.some((requestId) => !submitted.has(requestId))
    ) {
      throw new Error('contact-chats response request IDs do not match the submitted batch');
    }
  }
}

function malformedResponse(
  definition: ContactChatOperationDefinition,
  response: BoundedHttpResponse,
  reason: string,
): ResultEnvelope {
  const mutation = definition.id === contactChatsLinkId;
  return errorResult(
    definition.id,
    executorError(
      mutation ? ERROR_CODES.UNKNOWN_OUTCOME : ERROR_CODES.UPSTREAM_FAILURE,
      mutation ? 'after-reconciliation' : 'never',
      response.status,
      reason,
    ),
  );
}

export function parseContactChatsResponse(
  operationId: unknown,
  response: BoundedHttpResponse,
  correlation?: ContactChatResponseCorrelation,
): ResultEnvelope {
  const definition = contactChatsOperationDefinition(operationId);
  const mutation = definition.id === contactChatsLinkId;
  const error = responseError(response, mutation);
  if (error !== undefined) return errorResult(definition.id, error);
  if (response.body.byteLength === 0) {
    return malformedResponse(
      definition,
      response,
      mutation ? 'empty-mutation-response' : 'response-schema-invalid',
    );
  }
  if (!jsonMediaType(response.headers.get('content-type'))) {
    return malformedResponse(definition, response, 'response-media-type-invalid');
  }
  let value: unknown;
  try {
    value = response.json();
  } catch {
    return malformedResponse(definition, response, 'response-json-invalid');
  }
  const validator = contactChatsResponseValidators[definition.id];
  if (validator === undefined || !validator(value).success) {
    return malformedResponse(definition, response, 'response-schema-invalid');
  }
  try {
    assertResponseCorrelation(value, correlation);
  } catch {
    return malformedResponse(definition, response, 'response-correlation-invalid');
  }
  const parsed = JsonValueSchema.safeParse(value);
  if (!parsed.success) return malformedResponse(definition, response, 'response-value-invalid');
  return successResult(definition.id, parsed.data);
}
export const parseContactChatResponse = parseContactChatsResponse;

function validatedMaxBatchSize(options: ContactChatHandlerOptions | undefined): number {
  const value = options?.maxBatchSize ?? DEFAULT_CONTACT_CHATS_BATCH_MAX;
  if (!Number.isSafeInteger(value) || value < 1 || value > PROJECT_CONTACT_CHATS_BATCH_MAX) {
    throw new TypeError(
      `contact-chats batch max must be between 1 and ${PROJECT_CONTACT_CHATS_BATCH_MAX}`,
    );
  }
  return value;
}

export function createContactChatsWorkflowHandlers(
  transport: ExecutorTransport,
  options?: ContactChatHandlerOptions,
  composedRegistry?: Registry,
): ContactChatWorkflowHandlers {
  const maximum = validatedMaxBatchSize(options);
  const handlers: Record<string, CustomWorkflowHandler> = {};
  for (const definition of definitions) {
    handlers[definition.id] = async ({
      arguments: argumentsValue,
      accountId,
      signal,
      observer,
    }) => {
      const composedOperation = composedRegistry?.operations[definition.id];
      const identity = operationIdentityFromId(definition.id);
      let correlation: ContactChatResponseCorrelation | undefined;
      if (identity.method === 'POST') {
        const args = assertArguments(argumentsValue);
        const body = args['body'];
        if (!Array.isArray(body) || body.length > maximum) {
          throw new TypeError(`contact-chats batch contains more than ${maximum} items`);
        }
        correlation = requestCorrelation(argumentsValue);
      }
      const request = compileContactChatsRequest(
        definition.id,
        argumentsValue,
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
        if (!dispatched) {
          dispatched = true;
          observer.onDispatch();
        }
        return {
          result: parseContactChatsResponse(definition.id, response, correlation),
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
export const createContactChatWorkflowHandlers = createContactChatsWorkflowHandlers;
export const createContactChatsHandlers = createContactChatsWorkflowHandlers;

export type ContactChatsComposition = {
  readonly registry: Registry;
  readonly customWorkflowHandlers: ContactChatWorkflowHandlers;
  readonly mutationFieldExtractors: MutationFieldExtractors;
};
export type ContactChatComposition = ContactChatsComposition;

export function composeContactChats(
  registry: Registry,
  transport: ExecutorTransport,
  options?: ContactChatHandlerOptions,
  overlayInput: unknown = contactChatOverlayProjection,
): ContactChatsComposition {
  const composedRegistry = composeContactChatsRegistry(registry, overlayInput);
  return Object.freeze({
    registry: composedRegistry,
    customWorkflowHandlers: createContactChatsWorkflowHandlers(
      transport,
      options,
      composedRegistry,
    ),
    mutationFieldExtractors: contactChatsMutationFieldExtractors,
  });
}
export const composeContactChat = composeContactChats;
export const composeContactChatsOperations = composeContactChats;

export const contactChatOverlay = defaultContactChatsOverlay;
export const contactChatsOverlay = contactChatOverlay;
