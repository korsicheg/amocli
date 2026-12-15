import {
  OperationIdSchema,
  operationIdentityFromId,
  type OperationId,
} from '../../../contracts/operation.js';
import { RetryPolicySchema } from '../../../contracts/transport.js';
import type { AccountId } from '../../../contracts/account.js';
import { JsonValueSchema } from '../../../contracts/request.js';
import {
  ERROR_CODES,
  errorResult,
  successResult,
  type NormalizedError,
  type ResultEnvelope,
} from '../../../contracts/result.js';
import { executorError, ExecutorValidationError } from '../../../executor/errors.js';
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
import type { RiskClassification } from '../../../contracts/risk.js';
import {
  WEBHOOK_EVENT_KEYS,
  WEBHOOK_MAX_DESTINATION_LENGTH,
  WEBHOOK_MAX_EVENTS,
  WEBHOOK_MAX_SORT,
  WEBHOOK_MIN_SORT,
  webhookEventKeys,
  webhookEvents,
  webhookOverlayProjection,
  webhookOverlayOperations,
  webhookOperationIds,
  webhooksDestinationSchema,
  webhooksListFilterSchema,
  webhooksListId,
  webhooksOperationIds,
  webhooksOverlayProjection,
  webhooksSettingsSchema,
  webhooksSubscribeId,
  webhooksSubscribeBodySchema,
  webhookUnsubscribeBodySchema,
  webhooksUnsubscribeBodySchema,
  webhooksUnsubscribeId,
  webhookListId,
  webhookSubscribeId,
  webhookUnsubscribeId,
  Webhooks_list,
  Webhooks_subscribe,
  Webhooks_unsubscribe,
} from './overlay.js';

export {
  WEBHOOK_EVENT_KEYS,
  WEBHOOK_MAX_DESTINATION_LENGTH,
  WEBHOOK_MAX_EVENTS,
  WEBHOOK_MAX_SORT,
  WEBHOOK_MIN_SORT,
  webhookEventKeys,
  webhookEvents,
  webhookOverlayProjection,
  webhookOverlayOperations,
  webhookOperationIds,
  webhooksDestinationSchema,
  webhooksListFilterSchema,
  webhooksListId,
  webhooksOperationIds,
  webhooksOverlayProjection,
  webhooksSettingsSchema,
  webhooksSubscribeId,
  webhooksSubscribeBodySchema,
  webhookUnsubscribeBodySchema,
  webhooksUnsubscribeBodySchema,
  webhooksUnsubscribeId,
  webhookListId,
  webhookSubscribeId,
  webhookUnsubscribeId,
  Webhooks_list,
  Webhooks_subscribe,
  Webhooks_unsubscribe,
};
export type { WebhookEvent } from './overlay.js';

const MAX_SAFE_ID = Number.MAX_SAFE_INTEGER;
const MAX_WEBHOOKS = 100;
const JSON_MEDIA_TYPE = 'application/json';
const WEBHOOKS_PATH = '/api/v4/webhooks';

const READ_RETRY_POLICY = Object.freeze(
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

const timestampSchema = nonNegativeIdSchema;
const totalItemsSchema: JsonSchema = {
  type: 'integer',
  format: 'int32',
  minimum: 0,
  maximum: 2_147_483_647,
};
const sortSchema: JsonSchema = {
  type: 'integer',
  format: 'int32',
  minimum: WEBHOOK_MIN_SORT,
  maximum: WEBHOOK_MAX_SORT,
};

function objectSchema(
  properties: Readonly<Record<string, JsonSchema>>,
  required: readonly string[] = [],
  additionalProperties = false,
): JsonSchema {
  return { type: 'object', properties, required, additionalProperties };
}

function jsonBody(schema: JsonSchema): RegistryRequestBody {
  return {
    required: true,
    mediaType: JSON_MEDIA_TYPE,
    schema,
    rawBodyUnwrapped: false,
  };
}

const linksSchema: JsonSchema = { type: 'object', additionalProperties: true };
const webhookProperties: Readonly<Record<string, JsonSchema>> = {
  id: positiveIdSchema,
  destination: webhooksDestinationSchema,
  created_at: timestampSchema,
  updated_at: timestampSchema,
  account_id: positiveIdSchema,
  created_by: nonNegativeIdSchema,
  sort: sortSchema,
  disabled: { type: 'boolean' },
  settings: webhooksSettingsSchema,
};
const webhookItemResponseSchema = objectSchema(webhookProperties, [], true);
const webhookSubscribeResponseSchema = objectSchema(
  webhookProperties,
  ['destination', 'settings'],
  true,
);
const webhookListResponseSchema = objectSchema(
  {
    _total_items: totalItemsSchema,
    _links: linksSchema,
    _embedded: objectSchema(
      {
        webhooks: {
          type: 'array',
          minItems: 0,
          maxItems: MAX_WEBHOOKS,
          items: webhookItemResponseSchema,
        },
      },
      [],
      true,
    ),
  },
  [],
  true,
);
const webhookEmptyResponseSchema = objectSchema(
  { _links: linksSchema, _embedded: objectSchema({}, [], true) },
  [],
  true,
);

export type WebhookOperationDefinition = {
  readonly id: OperationId;
  readonly request: {
    readonly parameters: readonly RegistryParameter[];
    readonly body: RegistryRequestBody | null;
    readonly inputSchema: JsonSchema;
  };
  readonly response: RegistryResponseProjection;
  readonly risk: RiskClassification;
};
export type WebhooksOperationDefinition = WebhookOperationDefinition;
export type WebhookResponseValidator = (value: unknown) => ValidationResult;
export type WebhookWorkflowHandlers = Readonly<Record<string, CustomWorkflowHandler>>;
export type WebhooksWorkflowHandlers = WebhookWorkflowHandlers;

export type WebhookHandlerOptions = {
  readonly allowedCallbackOrigins?: readonly string[];
  readonly allowedCallbackUrls?: readonly string[];
};

export type WebhookCallbackPolicy = {
  readonly allowedCallbackOrigins: readonly string[];
  readonly allowedCallbackUrls: readonly string[];
};

export type WebhookResponseContext = {
  readonly accountId?: AccountId;
  readonly expectedDestination?: string;
  readonly callbackPolicy?: WebhookCallbackPolicy;
};

const readRisk: RiskClassification = {
  effect: 'read',
  level: 'low',
  reversible: true,
  blastRadius: 'single',
  externalEffect: 'none',
  confirmation: 'never',
};

const subscribeRisk: RiskClassification = {
  effect: 'create-or-action',
  level: 'high',
  reversible: true,
  blastRadius: 'account',
  externalEffect: 'account-configuration-change',
  confirmation: 'required',
};

const unsubscribeRisk: RiskClassification = {
  effect: 'delete-or-unlink',
  level: 'high',
  reversible: false,
  blastRadius: 'account',
  externalEffect: 'account-configuration-change',
  confirmation: 'required',
};

const listParameters: readonly RegistryParameter[] = [
  {
    name: 'filter',
    location: 'query',
    required: false,
    repeated: false,
    nullable: false,
    schema: webhooksListFilterSchema,
  },
];

const definitions: readonly WebhookOperationDefinition[] = [
  {
    id: webhooksListId,
    request: {
      parameters: listParameters,
      body: null,
      inputSchema: objectSchema({ filter: webhooksListFilterSchema }),
    },
    response: { mediaType: JSON_MEDIA_TYPE, schema: webhookListResponseSchema },
    risk: readRisk,
  },
  {
    id: webhooksSubscribeId,
    request: {
      parameters: [],
      body: jsonBody(webhooksSubscribeBodySchema),
      inputSchema: objectSchema({ body: webhooksSubscribeBodySchema }, ['body']),
    },
    response: { mediaType: JSON_MEDIA_TYPE, schema: webhookSubscribeResponseSchema },
    risk: subscribeRisk,
  },
  {
    id: webhooksUnsubscribeId,
    request: {
      parameters: [],
      body: jsonBody(webhookUnsubscribeBodySchema),
      inputSchema: objectSchema({ body: webhookUnsubscribeBodySchema }, ['body']),
    },
    response: { mediaType: JSON_MEDIA_TYPE, schema: webhookEmptyResponseSchema },
    risk: unsubscribeRisk,
  },
];

function keyed<T extends { readonly id: string }>(
  items: readonly T[],
): Readonly<Record<string, T>> {
  const result: Record<string, T> = {};
  for (const item of items) result[item.id] = item;
  return Object.freeze(result);
}

export const webhookOperationDefinitions = keyed(definitions);
export const webhooksOperationDefinitions = webhookOperationDefinitions;

export const webhookArgumentSchemas = Object.freeze(
  Object.fromEntries(
    definitions.map((definition) => [definition.id, definition.request.inputSchema]),
  ),
) as Readonly<Record<string, JsonSchema>>;
export const webhooksArgumentSchemas = webhookArgumentSchemas;

export const webhookResponseValidators = Object.freeze(
  Object.fromEntries(
    definitions.map((definition) => [
      definition.id,
      (value: unknown) => validateJsonValue(value, definition.response.schema),
    ]),
  ),
) as Readonly<Record<string, WebhookResponseValidator>>;
export const webhooksResponseValidators = webhookResponseValidators;

export const webhookMutationFieldExtractors: Readonly<Record<string, MutationFieldExtractor>> =
  Object.freeze({
    [webhooksSubscribeId]: collectBodyMutatedFieldPaths,
    [webhooksUnsubscribeId]: collectBodyMutatedFieldPaths,
  });
export const webhooksMutationFieldExtractors = webhookMutationFieldExtractors;
export const mutationFieldExtractors: MutationFieldExtractors = webhookMutationFieldExtractors;

export function webhookOperationDefinition(operationId: unknown): WebhookOperationDefinition {
  const parsed = OperationIdSchema.safeParse(operationId);
  if (!parsed.success) throw new TypeError('webhook operation ID is invalid');
  const definition = webhookOperationDefinitions[parsed.data];
  if (definition === undefined) {
    throw new TypeError(`webhook operation is not defined: ${parsed.data}`);
  }
  return definition;
}

export const webhooksOperationDefinition = webhookOperationDefinition;

function definitionPath(definition: WebhookOperationDefinition): string {
  return operationIdentityFromId(definition.id).path;
}

function overlayBodySchema(overlay: NormalizedOverlay, operationId: OperationId): JsonSchema {
  const schema = overlay.operations[operationId]?.requestBodySchema;
  if (schema === undefined) throw new Error(`webhook overlay body is missing: ${operationId}`);
  return schema;
}

export function normalizeWebhookOverlay(
  input: unknown = webhooksOverlayProjection,
): NormalizedOverlay {
  const normalized = normalizeOverlay(input, 't19a-webhooks');
  const actual = Object.keys(normalized.operations).sort();
  const expected = definitions.map((definition) => definition.id).sort();
  if (actual.length !== expected.length || actual.some((id, index) => id !== expected[index])) {
    throw new Error('webhook overlay must contain exactly the operations');
  }
  for (const definition of definitions) {
    const operation = normalized.operations[definition.id];
    if (operation?.rawBody !== false) {
      throw new Error(`webhook overlay is invalid: ${definition.id}`);
    }
    const mutation = operationIdentityFromId(definition.id).method !== 'GET';
    if (mutation && operation.requestBodySchema === undefined) {
      throw new Error(`webhook overlay body is missing: ${definition.id}`);
    }
    if (!mutation && operation.requestBodySchema !== undefined) {
      throw new Error(`webhook list overlay cannot contain a body: ${definition.id}`);
    }
  }
  return normalized;
}

export const normalizeWebhooksOverlay = normalizeWebhookOverlay;

function definitionWithOverlay(
  definition: WebhookOperationDefinition,
  overlay: NormalizedOverlay,
): WebhookOperationDefinition {
  const identity = operationIdentityFromId(definition.id);
  if (identity.method === 'GET') return definition;
  const schema = overlayBodySchema(overlay, definition.id);
  return {
    ...definition,
    request: {
      ...definition.request,
      body: { ...definition.request.body!, schema },
      inputSchema: objectSchema({ body: schema }, ['body']),
    },
  };
}

export function composeWebhookOperation(
  operation: RegistryOperation,
  definition: WebhookOperationDefinition,
): RegistryOperation {
  if (operation.metadata.id !== definition.id) {
    throw new Error(`webhook operation definition does not match ${operation.metadata.id}`);
  }
  const identity = operationIdentityFromId(definition.id);
  const mutation = identity.method !== 'GET';
  if (
    identity.product !== 'amocrm' ||
    identity.service !== 'crm' ||
    operation.metadata.family !== 'webhooks' ||
    operation.metadata.method !== identity.method ||
    operation.metadata.path !== definitionPath(definition) ||
    operation.metadata.risk.effect !== definition.risk.effect ||
    operation.metadata.risk.level !== (mutation ? 'high' : 'low') ||
    operation.metadata.risk.confirmation !== (mutation ? 'required' : 'never')
  ) {
    throw new Error(`webhook operation has incompatible metadata: ${definition.id}`);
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

export function composeWebhooksRegistry(
  registry: Registry,
  overlayInput: unknown = webhooksOverlayProjection,
): Registry {
  const overlay = normalizeWebhookOverlay(overlayInput);
  const operations: Record<string, RegistryOperation> = { ...registry.operations };
  for (const definition of definitions.map((item) => definitionWithOverlay(item, overlay))) {
    const operation = operations[definition.id];
    if (operation === undefined) throw new Error(`webhook operation is missing: ${definition.id}`);
    operations[definition.id] = composeWebhookOperation(operation, definition);
  }
  return { ...registry, operations };
}

export const composeWebhookRegistry = composeWebhooksRegistry;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function assertArguments(value: unknown, schema: JsonSchema): Record<string, unknown> {
  if (!validateJsonValue(value, schema).success || !isRecord(value)) {
    throw new ExecutorValidationError('webhook arguments are invalid');
  }
  return value;
}

function stringValues(value: unknown, label: string): readonly string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) {
    throw new TypeError(`${label} must be an array of strings`);
  }
  return value as readonly string[];
}

function ipv4Address(value: string): readonly number[] | undefined {
  const parts = value.split('.');
  if (parts.length !== 4 || parts.some((part) => !/^\d{1,3}$/u.test(part))) return undefined;
  const numbers = parts.map((part) => Number.parseInt(part, 10));
  return numbers.every((part) => part >= 0 && part <= 255) ? numbers : undefined;
}

function ipv6Words(value: string): readonly number[] | undefined {
  const normalized = value.toLowerCase();
  const pieces = normalized.split('::');
  if (pieces.length > 2) return undefined;
  const parse = (part: string): number[] | undefined => {
    if (part === '') return [];
    const values = part.split(':');
    const result: number[] = [];
    for (const item of values) {
      if (item.includes('.')) {
        const address = ipv4Address(item);
        if (address === undefined || item !== values[values.length - 1]) return undefined;
        result.push((address[0]! << 8) | address[1]!);
        result.push((address[2]! << 8) | address[3]!);
      } else {
        if (!/^[0-9a-f]{1,4}$/u.test(item)) return undefined;
        result.push(Number.parseInt(item, 16));
      }
    }
    return result;
  };
  const left = parse(pieces[0] ?? '');
  const right = pieces.length === 2 ? parse(pieces[1] ?? '') : [];
  if (left === undefined || right === undefined) return undefined;
  if (pieces.length === 1) return left.length === 8 ? left : undefined;
  const missing = 8 - left.length - right.length;
  if (missing < 1) return undefined;
  return [...left, ...Array.from({ length: missing }, () => 0), ...right];
}

function privateIpv4(value: readonly number[]): boolean {
  const [first, second, third] = value;
  if (first === undefined || second === undefined || third === undefined) return true;
  return (
    first === 0 ||
    first === 10 ||
    (first === 100 && second >= 64 && second <= 127) ||
    first === 127 ||
    (first === 169 && second === 254) ||
    (first === 172 && second >= 16 && second <= 31) ||
    (first === 192 && second === 168) ||
    (first === 192 && second === 0 && (third === 0 || third === 2)) ||
    (first === 198 && second >= 18 && second <= 19) ||
    (first === 198 && second === 51 && third === 100) ||
    (first === 203 && second === 0 && third === 113) ||
    first >= 224
  );
}

function privateIpv6(value: readonly number[]): boolean {
  if (value.length !== 8) return true;
  const first = value[0]!;
  const second = value[1]!;
  const allZero = value.every((part) => part === 0);
  const loopback = allZero || value.slice(0, 7).every((part) => part === 0 && value[7] === 1);
  const mapped = value.slice(0, 5).every((part) => part === 0) && value[5] === 0xffff;
  const embedded = mapped
    ? privateIpv4([
        (value[6]! >> 8) & 0xff,
        value[6]! & 0xff,
        (value[7]! >> 8) & 0xff,
        value[7]! & 0xff,
      ])
    : false;
  return (
    loopback ||
    embedded ||
    value.slice(0, 6).every((part) => part === 0) ||
    (first >= 0xfc00 && first <= 0xfdff) ||
    (first >= 0xfe80 && first <= 0xfebf) ||
    first >= 0xff00 ||
    (first === 0x2001 && second === 0x0db8)
  );
}

function privateOrLocalHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/u, '');
  if (host === 'localhost' || host.endsWith('.localhost')) return true;
  if (
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localdomain') ||
    host.endsWith('.lan') ||
    host.endsWith('.home.arpa') ||
    host.endsWith('.nip.io') ||
    host.endsWith('.sslip.io') ||
    host.endsWith('.xip.io') ||
    host.endsWith('.localtest.me') ||
    host.endsWith('.lvh.me')
  ) {
    return true;
  }
  if (host === 'local' || host === 'internal' || host === 'lan' || host === 'home.arpa')
    return true;
  const firstLabel = host.split('.', 1)[0] ?? '';
  const firstAddress = ipv4Address(firstLabel);
  if (firstAddress !== undefined && privateIpv4(firstAddress)) return true;
  if (!host.includes('.')) return true;
  return false;
}

function parseDestination(value: unknown, label = 'webhook destination'): URL {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.length > WEBHOOK_MAX_DESTINATION_LENGTH
  ) {
    throw new ExecutorValidationError(`${label} must be a bounded URL`);
  }
  if (/\s/u.test(value) || [...value].some((character) => character.codePointAt(0)! <= 0x1f)) {
    throw new ExecutorValidationError(`${label} contains unsafe characters`);
  }
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new ExecutorValidationError(`${label} is invalid`);
  }
  if (
    url.protocol !== 'https:' ||
    url.username !== '' ||
    url.password !== '' ||
    url.port !== '' ||
    url.hash !== '' ||
    url.hostname === ''
  ) {
    throw new ExecutorValidationError(
      `${label} must be an HTTPS URL without credentials or a nondefault port`,
    );
  }
  const hostname = url.hostname.replace(/^\[|\]$/gu, '');
  const ipVersion = hostname.includes(':') ? 6 : ipv4Address(hostname) === undefined ? 0 : 4;
  if (ipVersion === 4 && privateIpv4(ipv4Address(hostname)!)) {
    throw new ExecutorValidationError(
      `${label} cannot target a private, loopback, or link-local address`,
    );
  }
  if (ipVersion === 6 && privateIpv6(ipv6Words(hostname) ?? [])) {
    throw new ExecutorValidationError(
      `${label} cannot target a private, loopback, or link-local address`,
    );
  }
  if (ipVersion === 0 && privateOrLocalHostname(hostname)) {
    throw new ExecutorValidationError(`${label} cannot target a private or local hostname`);
  }
  return url;
}

function normalizeOrigin(value: string): string {
  const url = parseDestination(value, 'allowed callback origin');
  if (url.pathname !== '/' || url.search !== '' || url.hash !== '') {
    throw new TypeError('allowed callback origins must be exact HTTPS origins');
  }
  return url.origin;
}

function normalizeUrl(value: string): string {
  return parseDestination(value, 'allowed callback URL').href;
}

export function normalizeWebhookCallbackPolicy(
  options: WebhookHandlerOptions = {},
): WebhookCallbackPolicy {
  const origins = stringValues(options.allowedCallbackOrigins, 'allowed callback origins')
    .map((value) => normalizeOrigin(value))
    .sort();
  const urls = stringValues(options.allowedCallbackUrls, 'allowed callback URLs')
    .map((value) => normalizeUrl(value))
    .sort();
  return Object.freeze({
    allowedCallbackOrigins: Object.freeze([...new Set(origins)]),
    allowedCallbackUrls: Object.freeze([...new Set(urls)]),
  });
}

function destinationAllowed(url: URL, policy: WebhookCallbackPolicy): boolean {
  return (
    policy.allowedCallbackOrigins.includes(url.origin) ||
    policy.allowedCallbackUrls.includes(url.href)
  );
}

function assertAllowedDestination(
  value: unknown,
  policy: WebhookCallbackPolicy,
  label = 'webhook destination',
): URL {
  const url = parseDestination(value, label);
  if (!destinationAllowed(url, policy)) {
    throw new ExecutorValidationError(`${label} is not in the configured callback allowlist`);
  }
  return url;
}

export function isWebhookDestinationAllowed(
  value: unknown,
  options: WebhookHandlerOptions = {},
): boolean {
  try {
    return destinationAllowed(parseDestination(value), normalizeWebhookCallbackPolicy(options));
  } catch {
    return false;
  }
}

function destinationFromArguments(
  definition: WebhookOperationDefinition,
  args: Record<string, unknown>,
): unknown {
  const identity = operationIdentityFromId(definition.id);
  if (identity.method === 'GET') {
    const filter = args['filter'];
    return isRecord(filter) ? filter['destination'] : undefined;
  }
  const body = args['body'];
  return isRecord(body) ? body['destination'] : undefined;
}

function appendFilterQuery(query: URLSearchParams, filter: unknown): void {
  if (!isRecord(filter) || typeof filter['destination'] !== 'string') return;
  query.append('filter[destination]', filter['destination']);
}

export function compileWebhookRequest(
  operationId: unknown,
  argumentsValue: unknown,
  accountId: AccountId,
  signal: AbortSignal,
  callbackOptions: WebhookHandlerOptions = {},
): TransportRequest {
  const definition = webhookOperationDefinition(operationId);
  const args = assertArguments(argumentsValue, definition.request.inputSchema);
  const policy = normalizeWebhookCallbackPolicy(callbackOptions);
  const destination = destinationFromArguments(definition, args);
  if (destination !== undefined) assertAllowedDestination(destination, policy);
  const identity = operationIdentityFromId(definition.id);
  const query = new URLSearchParams();
  if (identity.method === 'GET') appendFilterQuery(query, args['filter']);
  let body: string | undefined;
  if (definition.request.body !== null) {
    try {
      body = JSON.stringify(args['body']);
    } catch {
      throw new ExecutorValidationError('webhook request body cannot be serialized');
    }
    if (body === undefined)
      throw new ExecutorValidationError('webhook request body cannot be serialized');
  }
  if (identity.method === 'ANY')
    throw new ExecutorValidationError('webhook operation method is not callable');
  const method = identity.method;
  const request: TransportRequest = {
    accountId,
    method,
    path: WEBHOOKS_PATH,
    effect: definition.risk.effect,
    operationId: definition.id,
    headers: {
      accept: definition.response.mediaType,
      ...(body === undefined
        ? {}
        : { 'content-type': definition.request.body?.mediaType ?? JSON_MEDIA_TYPE }),
    },
    signal,
    ...(body === undefined ? {} : { body }),
    ...(query.size === 0 ? {} : { query }),
  };
  if (identity.method === 'GET') return { ...request, retryPolicy: READ_RETRY_POLICY };
  return request;
}

function jsonMediaType(mediaType: string | null | undefined): boolean {
  if (mediaType === null || mediaType === undefined) return false;
  const value = mediaType.toLowerCase().split(';', 1)[0] ?? '';
  return value === 'application/json' || value.endsWith('+json');
}

function responseError(response: BoundedHttpResponse, read: boolean): NormalizedError | undefined {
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

function invalidResponse(
  operationId: OperationId,
  response: BoundedHttpResponse,
  mutation: boolean,
  reason: string,
): ResultEnvelope {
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

function webhookItems(value: unknown): readonly Record<string, unknown>[] {
  if (!isRecord(value)) return [];
  const embedded = value['_embedded'];
  if (!isRecord(embedded) || !Array.isArray(embedded['webhooks'])) return [];
  return embedded['webhooks'].filter(isRecord);
}

function assertAccount(value: unknown, expected: AccountId | undefined): void {
  if (expected === undefined || value === undefined) return;
  if (typeof value !== 'number' || String(value) !== expected) {
    throw new Error('webhook response account does not match the bound account');
  }
}

function assertResponseDestinations(
  definition: WebhookOperationDefinition,
  value: unknown,
  context: WebhookResponseContext,
): void {
  const identity = operationIdentityFromId(definition.id);
  const items = identity.method === 'GET' ? webhookItems(value) : [value].filter(isRecord);
  const expected =
    context.expectedDestination === undefined
      ? undefined
      : parseDestination(context.expectedDestination, 'expected webhook destination');
  for (const item of items) {
    assertAccount(item['account_id'], context.accountId);
    if (item['destination'] !== undefined) {
      const destination = parseDestination(item['destination']);
      if (identity.method === 'POST') {
        if (
          context.callbackPolicy === undefined ||
          !destinationAllowed(destination, context.callbackPolicy)
        ) {
          throw new Error('webhook response destination is not allowlisted');
        }
        if (expected !== undefined && destination.href !== expected.href) {
          throw new Error('webhook response destination does not match the request');
        }
      }
    }
  }
}

export function parseWebhookResponse(
  operationId: unknown,
  response: BoundedHttpResponse,
  context: WebhookResponseContext = {},
): ResultEnvelope {
  const definition = webhookOperationDefinition(operationId);
  const identity = operationIdentityFromId(definition.id);
  const mutation = identity.method !== 'GET';
  const error = responseError(response, !mutation);
  if (error !== undefined) return errorResult(definition.id, error);
  if (response.status === 204 || response.body.byteLength === 0) {
    if (!mutation || identity.method === 'DELETE' || response.status === 204)
      return successResult(definition.id);
    return invalidResponse(definition.id, response, true, 'response-schema-invalid');
  }
  if (!jsonMediaType(response.headers.get('content-type'))) {
    return invalidResponse(definition.id, response, mutation, 'response-media-type-invalid');
  }
  let value: unknown;
  try {
    value = response.json();
  } catch {
    return invalidResponse(definition.id, response, mutation, 'response-json-invalid');
  }
  const validation = webhookResponseValidators[definition.id]?.(value);
  if (validation === undefined || !validation.success) {
    return invalidResponse(definition.id, response, mutation, 'response-schema-invalid');
  }
  try {
    assertResponseDestinations(definition, value, context);
  } catch {
    return invalidResponse(definition.id, response, mutation, 'response-correlation-invalid');
  }
  const parsed = JsonValueSchema.safeParse(value);
  if (!parsed.success)
    return invalidResponse(definition.id, response, mutation, 'response-value-invalid');
  return successResult(definition.id, parsed.data);
}

export function createWebhookWorkflowHandlers(
  transport: ExecutorTransport,
  options: WebhookHandlerOptions = {},
): WebhookWorkflowHandlers {
  const callbackPolicy = normalizeWebhookCallbackPolicy(options);
  const handlers: Record<string, CustomWorkflowHandler> = {};
  for (const definition of definitions) {
    handlers[definition.id] = async ({
      arguments: argumentsValue,
      accountId,
      signal,
      observer,
    }) => {
      const request = compileWebhookRequest(
        definition.id,
        argumentsValue,
        accountId,
        signal,
        callbackPolicy,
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
        const body = isRecord(argumentsValue) ? argumentsValue['body'] : undefined;
        const expectedDestination =
          definition.id === webhooksSubscribeId &&
          isRecord(body) &&
          typeof body['destination'] === 'string'
            ? body['destination']
            : undefined;
        const context: WebhookResponseContext = {
          accountId,
          callbackPolicy,
          ...(expectedDestination === undefined ? {} : { expectedDestination }),
        };
        return {
          result: parseWebhookResponse(definition.id, response, context),
          dispatched,
        };
      } catch (error) {
        if (!dispatched || operationIdentityFromId(definition.id).method === 'GET') throw error;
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

export const createWebhooksWorkflowHandlers = createWebhookWorkflowHandlers;

export type WebhookComposition = {
  readonly registry: Registry;
  readonly customWorkflowHandlers: WebhookWorkflowHandlers;
  readonly mutationFieldExtractors: MutationFieldExtractors;
};
export type WebhooksComposition = WebhookComposition;

export function composeWebhooks(
  registry: Registry,
  transport: ExecutorTransport,
  options: WebhookHandlerOptions = {},
  overlayInput: unknown = webhooksOverlayProjection,
): WebhookComposition {
  const composedRegistry = composeWebhooksRegistry(registry, overlayInput);
  return Object.freeze({
    registry: composedRegistry,
    customWorkflowHandlers: createWebhookWorkflowHandlers(transport, options),
    mutationFieldExtractors: webhookMutationFieldExtractors,
  });
}

export const composeWebhook = composeWebhooks;
