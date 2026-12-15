import {
  OperationIdSchema,
  operationIdentityFromId,
  type AccountId,
  type OperationId,
  type RiskClassification,
} from '../../../contracts/index.js';
import { JsonValueSchema, type JsonValue } from '../../../contracts/request.js';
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
  MutationFieldExtractors,
} from '../../../executor/types.js';
import { normalizeOverlay, type NormalizedOverlay } from '../../../registry/overlay.js';
import { stableStringify } from '../../../registry/json.js';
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
  SHORT_LINKS_MAX_BATCH_SIZE,
  SHORT_LINKS_MAX_OBJECT_PROPERTIES,
  SHORT_LINKS_MAX_RESPONSE_ITEMS,
  SHORT_LINKS_MAX_RESPONSE_LENGTH,
  SHORT_LINKS_MAX_URL_LENGTH,
  SHORT_LINKS_PATH,
  shortLinksCreateBodySchema,
  shortLinksCreateId,
  shortLinksOverlayProjection,
  shortLinksResponseSchema,
} from './overlay.js';

export * from './overlay.js';

const JSON_MEDIA_TYPE = 'application/json';
const HAL_JSON_MEDIA_TYPE = 'application/hal+json';
const MAX_RESPONSE_NODES = 20_000;

export const shortLinksAvailability = Object.freeze({ ShortLinks_create: 'documented' } as const);
export const shortLinkAvailability = shortLinksAvailability;

export type ShortLinksOperationDefinition = {
  readonly id: OperationId;
  readonly request: {
    readonly parameters: readonly RegistryParameter[];
    readonly body: RegistryRequestBody;
    readonly inputSchema: JsonSchema;
  };
  readonly response: RegistryResponseProjection;
  readonly risk: RiskClassification;
};
export type ShortLinkOperationDefinition = ShortLinksOperationDefinition;
export type ShortLinksResponseValidator = (value: unknown) => ValidationResult;
export type ShortLinkResponseValidator = ShortLinksResponseValidator;
export type ShortLinksWorkflowHandlers = Readonly<Record<string, CustomWorkflowHandler>>;
export type ShortLinkWorkflowHandlers = ShortLinksWorkflowHandlers;

export type ShortLinksHandlerOptions = {
  /** Trusted composition-time destination policy; never taken from operation arguments. */
  readonly allowedDestinationOrigins?: readonly string[];
  /** Trusted composition-time exact destination policy; never taken from operation arguments. */
  readonly allowedDestinationUrls?: readonly string[];
};
export type ShortLinkHandlerOptions = ShortLinksHandlerOptions;

export type ShortLinksDestinationPolicy = {
  readonly allowedOrigins: readonly string[];
  readonly allowedUrls: readonly string[];
};
export type ShortLinkDestinationPolicy = ShortLinksDestinationPolicy;
type ShortLinksDestinationPolicyInput = ShortLinksHandlerOptions | ShortLinksDestinationPolicy;

export type ShortLinksResponseCorrelation = {
  readonly count?: number;
  readonly entityKeys?: readonly string[];
  readonly expectedAccountId?: AccountId;
};
export type ShortLinkResponseCorrelation = ShortLinksResponseCorrelation;
export type ShortLinksResponseContext = ShortLinksResponseCorrelation | number;
export type ShortLinkResponseContext = ShortLinksResponseContext;

function objectSchema(
  properties: Readonly<Record<string, JsonSchema>>,
  required: readonly string[] = [],
  additionalProperties: JsonSchema = false,
  maxProperties = 8,
): JsonSchema {
  return { type: 'object', properties, required, additionalProperties, maxProperties };
}

function jsonBody(schema: JsonSchema): RegistryRequestBody {
  return {
    required: true,
    mediaType: JSON_MEDIA_TYPE,
    schema,
    rawBodyUnwrapped: false,
  };
}

const shortLinksRisk: RiskClassification = {
  effect: 'create-or-action',
  level: 'medium',
  reversible: true,
  blastRadius: 'batch-or-account',
  externalEffect: 'creates-public-link',
  confirmation: 'always',
};

const definition: ShortLinksOperationDefinition = {
  id: shortLinksCreateId,
  request: {
    parameters: [],
    body: jsonBody(shortLinksCreateBodySchema),
    inputSchema: objectSchema({ body: shortLinksCreateBodySchema }, ['body']),
  },
  response: { mediaType: HAL_JSON_MEDIA_TYPE, schema: shortLinksResponseSchema },
  risk: shortLinksRisk,
};

const definitions: readonly ShortLinksOperationDefinition[] = [definition];

function keyed<T extends { readonly id: string }>(
  items: readonly T[],
): Readonly<Record<string, T>> {
  const result: Record<string, T> = {};
  for (const item of items) result[item.id] = item;
  return Object.freeze(result);
}

export const shortLinksOperationDefinitions = keyed(definitions);
export const shortLinkOperationDefinitions = shortLinksOperationDefinitions;
export const shortLinksMutationOperationDefinitions = shortLinksOperationDefinitions;
export const shortLinksCreateOperationDefinitions = shortLinksOperationDefinitions;
export const shortLinksArgumentSchemas = Object.freeze({
  [definition.id]: definition.request.inputSchema,
}) as Readonly<Record<string, JsonSchema>>;
export const shortLinkArgumentSchemas = shortLinksArgumentSchemas;
export const shortLinksCreateArgumentSchemas = shortLinksArgumentSchemas;
export const shortLinksResponseValidators = Object.freeze({
  [definition.id]: (value: unknown) => validateJsonValue(value, definition.response.schema),
}) as Readonly<Record<string, ShortLinksResponseValidator>>;
export const shortLinkResponseValidators = shortLinksResponseValidators;
export const shortLinksCreateResponseValidators = shortLinksResponseValidators;

export function shortLinksOperationDefinition(operationId: unknown): ShortLinksOperationDefinition {
  const parsed = OperationIdSchema.safeParse(operationId);
  if (!parsed.success) throw new TypeError('short links operation ID is invalid');
  const owned = shortLinksOperationDefinitions[parsed.data];
  if (owned === undefined) {
    throw new TypeError(`short links operation is not defined: ${parsed.data}`);
  }
  return owned;
}
export const shortLinkOperationDefinition = shortLinksOperationDefinition;
export const shortLinksCreateOperationDefinition = shortLinksOperationDefinition;

export function composeShortLinksOperation(
  operation: RegistryOperation,
  ownedDefinition: ShortLinksOperationDefinition = definition,
): RegistryOperation {
  if (operation.metadata.id !== ownedDefinition.id) {
    throw new Error(`short links operation definition does not match ${operation.metadata.id}`);
  }
  const identity = operationIdentityFromId(ownedDefinition.id);
  const inventoryRisk = operation.metadata.risk;
  const inventoryRiskMatches =
    inventoryRisk.effect === ownedDefinition.risk.effect &&
    inventoryRisk.level === ownedDefinition.risk.level &&
    inventoryRisk.reversible === ownedDefinition.risk.reversible &&
    inventoryRisk.blastRadius === ownedDefinition.risk.blastRadius &&
    inventoryRisk.externalEffect === ownedDefinition.risk.externalEffect &&
    (inventoryRisk.confirmation === 'required' || inventoryRisk.confirmation === 'always');
  if (
    !operation.dispatchable ||
    identity.product !== 'amocrm' ||
    identity.service !== 'crm' ||
    operation.metadata.product !== 'amocrm' ||
    operation.metadata.service !== 'crm' ||
    operation.metadata.family !== 'short-links' ||
    operation.metadata.method !== 'POST' ||
    operation.metadata.path !== identity.path ||
    operation.metadata.scope !== 'included' ||
    operation.metadata.availability !== 'documented' ||
    !inventoryRiskMatches
  ) {
    throw new Error(`short links operation risk or path is not owned: ${ownedDefinition.id}`);
  }
  return {
    ...operation,
    metadata: {
      ...operation.metadata,
      implementation: 'custom-workflow',
      verification: 'schema-tested',
      risk: ownedDefinition.risk,
    },
    request: {
      ...operation.request,
      parameters: ownedDefinition.request.parameters,
      body: ownedDefinition.request.body,
      inputSchema: ownedDefinition.request.inputSchema,
    },
    response: ownedDefinition.response,
  };
}
export const composeShortLinkOperation = composeShortLinksOperation;

function definitionsForOverlay(
  overlay: NormalizedOverlay,
): readonly ShortLinksOperationDefinition[] {
  const actual = Object.keys(overlay.operations).sort();
  const expected = definitions.map((item) => item.id).sort();
  if (actual.length !== expected.length || actual.some((id, index) => id !== expected[index])) {
    throw new Error('short links overlay must contain exactly the operation');
  }
  const correction = overlay.operations[definition.id];
  if (correction?.rawBody !== false) {
    throw new Error(`short links overlay RAW_BODY projection is invalid: ${definition.id}`);
  }
  if (
    correction.requestBodySchema === undefined ||
    stableStringify(correction.requestBodySchema) !== stableStringify(shortLinksCreateBodySchema)
  ) {
    throw new Error(
      `short links overlay body schema is not the authoritative bounded schema: ${definition.id}`,
    );
  }
  return definitions.map((item) => ({
    ...item,
    request: {
      ...item.request,
      body: { ...item.request.body, schema: correction.requestBodySchema! },
      inputSchema: objectSchema({ body: correction.requestBodySchema! }, ['body']),
    },
  }));
}

export function normalizeShortLinksOverlay(
  input: unknown = shortLinksOverlayProjection,
): NormalizedOverlay {
  const normalized = normalizeOverlay(input, 't20e-short-links');
  definitionsForOverlay(normalized);
  return normalized;
}
export const normalizeShortLinkOverlay = normalizeShortLinksOverlay;

export function composeShortLinksRegistry(
  registry: Registry,
  overlayInput: unknown = shortLinksOverlayProjection,
): Registry {
  const overlay = normalizeShortLinksOverlay(overlayInput);
  const operations: Record<string, RegistryOperation> = { ...registry.operations };
  for (const ownedDefinition of definitionsForOverlay(overlay)) {
    const operation = operations[ownedDefinition.id];
    if (operation === undefined) {
      throw new Error(`short links operation is missing: ${ownedDefinition.id}`);
    }
    operations[ownedDefinition.id] = composeShortLinksOperation(operation, ownedDefinition);
  }
  return { ...registry, operations };
}
export const composeShortLinkRegistry = composeShortLinksRegistry;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isRegistryOperation(value: unknown): value is RegistryOperation {
  return isRecord(value) && isRecord(value['metadata']) && isRecord(value['request']);
}

function isDestinationPolicy(value: unknown): value is ShortLinksDestinationPolicy {
  return (
    isRecord(value) && Array.isArray(value['allowedOrigins']) && Array.isArray(value['allowedUrls'])
  );
}

function assertArguments(value: unknown, schema: JsonSchema): Record<string, unknown> {
  if (!isRecord(value) || !validateJsonValue(value, schema).success) {
    throw new ExecutorValidationError('short links arguments are invalid');
  }
  return value;
}

function serializeBody(value: unknown): string {
  try {
    const serialized = JSON.stringify(value);
    if (serialized === undefined) throw new Error('undefined');
    return serialized;
  } catch {
    throw new ExecutorValidationError('short links request body cannot be serialized');
  }
}

function safeHttpsDestination(value: string, label: string): URL {
  if (value.length === 0 || value.length > SHORT_LINKS_MAX_URL_LENGTH || /\s/u.test(value)) {
    throw new ExecutorValidationError(`${label} is invalid`);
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
      `${label} must be an HTTPS URL without credentials, a port or a fragment`,
    );
  }
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/gu, '');
  if (
    host.includes(':') ||
    (!host.includes('.') && host !== 'localhost') ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === '0.0.0.0' ||
    host.startsWith('0.') ||
    host.startsWith('10.') ||
    host.startsWith('127.') ||
    host.startsWith('169.254.') ||
    host.startsWith('192.168.') ||
    /^172\.(?:1[6-9]|2\d|3[0-1])\./u.test(host) ||
    /^100\.(?:6[4-9]|[7-9]\d)\./u.test(host) ||
    /^198\.1[89]\./u.test(host) ||
    /^(?:22[4-9]|23\d)\./u.test(host)
  ) {
    throw new ExecutorValidationError(`${label} cannot target a private or local host`);
  }
  return url;
}

function stringValues(values: readonly string[] | undefined, label: string): readonly string[] {
  if (values === undefined) return [];
  if (!Array.isArray(values)) throw new TypeError(`${label} are invalid`);
  return values.map((value) => {
    if (typeof value !== 'string') throw new TypeError(`${label} are invalid`);
    return value;
  });
}

export function normalizeShortLinksDestinationPolicy(
  options: ShortLinksDestinationPolicyInput = {},
): ShortLinksDestinationPolicy {
  if (isDestinationPolicy(options)) {
    const allowedOrigins = options.allowedOrigins.map((value) => {
      if (typeof value !== 'string') throw new TypeError('allowed destination origins are invalid');
      return value;
    });
    const allowedUrls = options.allowedUrls.map((value) => {
      if (typeof value !== 'string') throw new TypeError('allowed destination URLs are invalid');
      return value;
    });
    return Object.freeze({
      allowedOrigins: Object.freeze([...new Set(allowedOrigins)].sort()),
      allowedUrls: Object.freeze([...new Set(allowedUrls)].sort()),
    });
  }
  const origins = [
    ...stringValues(options.allowedDestinationOrigins, 'allowed destination origins'),
  ].map((value) => {
    const url = safeHttpsDestination(value, 'allowed destination origin');
    if (url.pathname !== '/' || url.search !== '') {
      throw new TypeError('allowed destination origins must be exact HTTPS origins');
    }
    return url.origin;
  });
  const urls = [...stringValues(options.allowedDestinationUrls, 'allowed destination URLs')].map(
    (value) => safeHttpsDestination(value, 'allowed destination URL').href,
  );
  return Object.freeze({
    allowedOrigins: Object.freeze([...new Set(origins)].sort()),
    allowedUrls: Object.freeze([...new Set(urls)].sort()),
  });
}
export const normalizeShortLinkDestinationPolicy = normalizeShortLinksDestinationPolicy;

function destinationAllowed(value: URL, policy: ShortLinksDestinationPolicy): boolean {
  return policy.allowedOrigins.includes(value.origin) || policy.allowedUrls.includes(value.href);
}

export function isShortLinksDestinationAllowed(
  value: unknown,
  options: ShortLinksHandlerOptions = {},
): boolean {
  try {
    if (typeof value !== 'string') return false;
    return destinationAllowed(
      safeHttpsDestination(value, 'short-link destination'),
      normalizeShortLinksDestinationPolicy(options),
    );
  } catch {
    return false;
  }
}
export const isShortLinkDestinationAllowed = isShortLinksDestinationAllowed;

function assertDestinationAllowed(value: unknown, policy: ShortLinksDestinationPolicy): void {
  if (typeof value !== 'string') {
    throw new ExecutorValidationError('short-link destination is invalid');
  }
  const url = safeHttpsDestination(value, 'short-link destination');
  if (!destinationAllowed(url, policy)) {
    throw new ExecutorValidationError('short-link destination is not in the configured allowlist');
  }
}

function entityKey(entityType: unknown, entityId: unknown): string {
  if (
    entityType !== 'contacts' ||
    typeof entityId !== 'number' ||
    !Number.isSafeInteger(entityId) ||
    entityId < 1
  ) {
    throw new ExecutorValidationError('short-link metadata correlation is invalid');
  }
  return `${entityType}:${entityId}`;
}

export function correlateShortLinksArguments(
  argumentsValue: unknown,
): ShortLinksResponseCorrelation {
  const args = assertArguments(argumentsValue, definition.request.inputSchema);
  const body = args['body'];
  if (!Array.isArray(body) || body.length < 1 || body.length > SHORT_LINKS_MAX_BATCH_SIZE) {
    throw new ExecutorValidationError('short links request body is invalid');
  }
  const keys: string[] = [];
  const seen = new Set<string>();
  for (const item of body) {
    if (!isRecord(item) || !isRecord(item['metadata'])) {
      throw new ExecutorValidationError('short-link request item is invalid');
    }
    const metadata = item['metadata'];
    const key = entityKey(metadata['entity_type'], metadata['entity_id']);
    if (seen.has(key)) throw new ExecutorValidationError('short-link metadata IDs are not unique');
    seen.add(key);
    keys.push(key);
  }
  return { count: body.length, entityKeys: Object.freeze(keys) };
}
export const shortLinksRequestCorrelation = correlateShortLinksArguments;
export const shortLinkRequestCorrelation = correlateShortLinksArguments;

export function compileShortLinksRequest(
  operationId: unknown,
  argumentsValue: unknown,
  accountId: AccountId,
  signal: AbortSignal,
  composedOperationOrOptions?: RegistryOperation | ShortLinksDestinationPolicyInput,
  destinationOptions: ShortLinksDestinationPolicyInput = {},
): TransportRequest {
  const composedOperation = isRegistryOperation(composedOperationOrOptions)
    ? composedOperationOrOptions
    : undefined;
  const options = isRegistryOperation(composedOperationOrOptions)
    ? destinationOptions
    : (composedOperationOrOptions ?? destinationOptions);
  const base = shortLinksOperationDefinition(operationId);
  const definitionToUse =
    composedOperation === undefined
      ? base
      : {
          ...base,
          request: {
            ...base.request,
            inputSchema: composedOperation.request.inputSchema,
            body: composedOperation.request.body ?? base.request.body,
          },
          response: composedOperation.response ?? base.response,
        };
  const args = assertArguments(argumentsValue, definitionToUse.request.inputSchema);
  const bodyValue = args['body'];
  if (!Array.isArray(bodyValue)) {
    throw new ExecutorValidationError('short links request body is invalid');
  }
  const policy = normalizeShortLinksDestinationPolicy(options);
  for (const item of bodyValue) {
    if (!isRecord(item) || !isRecord(item['metadata'])) {
      throw new ExecutorValidationError('short-link request item is invalid');
    }
    assertDestinationAllowed(item['url'], policy);
  }
  return {
    accountId,
    method: 'POST',
    path: SHORT_LINKS_PATH,
    effect: composedOperation?.metadata.risk.effect ?? shortLinksRisk.effect,
    operationId: base.id,
    headers: {
      accept: definitionToUse.response.mediaType,
      'content-type': definitionToUse.request.body.mediaType,
    },
    body: serializeBody(bodyValue),
    signal,
  };
}
export const compileShortLinkRequest = compileShortLinksRequest;

function mediaTypeMatches(actual: string | null, expected: string): boolean {
  if (actual === null) return false;
  return actual.split(';', 1)[0]?.trim().toLowerCase() === expected.toLowerCase();
}

function responseError(response: BoundedHttpResponse): NormalizedError | undefined {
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
  if (response.status === 408 || (response.status >= 500 && response.status <= 599)) {
    return executorError(
      ERROR_CODES.UNKNOWN_OUTCOME,
      'after-reconciliation',
      response.status,
      response.status === 408 ? 'upstream-timeout' : 'upstream-status',
    );
  }
  if (response.status >= 300 && response.status <= 399) {
    return executorError(
      ERROR_CODES.UNKNOWN_OUTCOME,
      'after-reconciliation',
      response.status,
      'upstream-status',
    );
  }
  if (response.status === 429) {
    return executorError(ERROR_CODES.THROTTLED, 'never', response.status, 'upstream-throttled');
  }
  return executorError(ERROR_CODES.UPSTREAM_FAILURE, 'never', response.status, 'upstream-status');
}

function invalidResponse(response: BoundedHttpResponse, reason: string): ResultEnvelope {
  return errorResult(
    definition.id,
    executorError(ERROR_CODES.UNKNOWN_OUTCOME, 'after-reconciliation', response.status, reason),
  );
}

function normalizedCorrelation(
  context: ShortLinksResponseContext | undefined,
): ShortLinksResponseCorrelation | undefined {
  return typeof context === 'number' ? { count: context } : context;
}

function responseItems(value: unknown): readonly Record<string, unknown>[] {
  if (!isRecord(value)) return [];
  const embedded = value['_embedded'];
  if (!isRecord(embedded) || !Array.isArray(embedded['short_links'])) return [];
  return embedded['short_links'].filter(isRecord);
}

function generatedShortLinkUrl(value: unknown): string {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.length > SHORT_LINKS_MAX_RESPONSE_LENGTH
  ) {
    throw new Error('short-link response URL is invalid');
  }
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error('short-link response URL is invalid');
  }
  if (url.protocol !== 'https:' || url.username !== '' || url.password !== '' || url.port !== '') {
    throw new Error('short-link response URL is not a public HTTPS URL');
  }
  return value;
}

function assertShortLinksResponseCorrelation(
  value: unknown,
  context: ShortLinksResponseContext | undefined,
): readonly Record<string, unknown>[] {
  const items = responseItems(value);
  if (items.length === 0 || items.length > SHORT_LINKS_MAX_RESPONSE_ITEMS) {
    throw new Error('short-link response collection is empty or too large');
  }
  const correlation = normalizedCorrelation(context);
  if (correlation?.count !== undefined && items.length !== correlation.count) {
    throw new Error('short-link response count does not match submitted batch');
  }
  const responseKeys = new Set<string>();
  const responseAccountIds = new Set<number>();
  for (const item of items) {
    generatedShortLinkUrl(item['url']);
    if (
      typeof item['account_id'] !== 'number' ||
      !Number.isSafeInteger(item['account_id']) ||
      item['account_id'] < 1
    ) {
      throw new Error('short-link response account_id is invalid');
    }
    responseAccountIds.add(item['account_id']);
    const metadata = item['metadata'];
    if (!isRecord(metadata)) throw new Error('short-link response metadata is invalid');
    const key = entityKey(metadata['entity_type'], metadata['entity_id']);
    if (responseKeys.has(key)) throw new Error('short-link response metadata is not unique');
    responseKeys.add(key);
  }
  if (correlation?.entityKeys !== undefined) {
    const expected = new Set(correlation.entityKeys);
    if (
      expected.size !== responseKeys.size ||
      [...expected].some((key) => !responseKeys.has(key))
    ) {
      throw new Error('short-link response metadata does not match submitted batch');
    }
  }
  if (correlation?.expectedAccountId !== undefined) {
    const expectedAccountId = Number(correlation.expectedAccountId);
    if (responseAccountIds.size !== 1 || !responseAccountIds.has(expectedAccountId)) {
      throw new Error('short-link response account does not match the bound account');
    }
  }
  return items;
}

export const assertShortLinksResponseCorrelationForTesting = assertShortLinksResponseCorrelation;

function boundedResponseProjection(items: readonly Record<string, unknown>[]): JsonValue {
  const projected = {
    _embedded: {
      short_links: items.map((item) => {
        const metadata = item['metadata'] as Record<string, unknown>;
        return {
          url: item['url'],
          account_id: item['account_id'],
          metadata: {
            entity_type: metadata['entity_type'],
            entity_id: metadata['entity_id'],
          },
        };
      }),
    },
  };
  const parsed = JsonValueSchema.safeParse(projected);
  if (!parsed.success) throw new Error('short-link response projection is not JSON-safe');
  return parsed.data;
}

function assertBoundedJsonTree(value: unknown): void {
  let nodes = 0;
  const active = new WeakSet<object>();
  const visit = (current: unknown, depth: number): void => {
    if (current === null || typeof current === 'boolean' || typeof current === 'string') return;
    if (typeof current === 'number') {
      if (!Number.isFinite(current)) throw new Error('short-link response number is invalid');
      return;
    }
    if (
      typeof current !== 'object' ||
      depth > 5 ||
      active.has(current) ||
      ++nodes > MAX_RESPONSE_NODES
    ) {
      throw new Error('short-link response is too deep or large');
    }
    active.add(current);
    try {
      if (Array.isArray(current)) {
        if (current.length > SHORT_LINKS_MAX_RESPONSE_ITEMS) {
          throw new Error('short-link response array is too large');
        }
        current.forEach((item) => visit(item, depth + 1));
      } else {
        if (Object.keys(current).length > SHORT_LINKS_MAX_OBJECT_PROPERTIES) {
          throw new Error('short-link response object is too large');
        }
        Object.entries(current).forEach(([key, item]) => {
          if (key.length > SHORT_LINKS_MAX_RESPONSE_LENGTH) {
            throw new Error('short-link response key is too long');
          }
          visit(item, depth + 1);
        });
      }
    } finally {
      active.delete(current);
    }
  };
  visit(value, 0);
}

export function parseShortLinksResponse(
  operationId: unknown,
  response: BoundedHttpResponse,
  context?: ShortLinksResponseContext,
): ResultEnvelope {
  const owned = shortLinksOperationDefinition(operationId);
  const error = responseError(response);
  if (error !== undefined) return errorResult(owned.id, error);
  if (response.status !== 200) return invalidResponse(response, 'response-status-invalid');
  if (response.body.byteLength === 0) return invalidResponse(response, 'empty-mutation-response');
  if (!mediaTypeMatches(response.headers.get('content-type'), HAL_JSON_MEDIA_TYPE)) {
    return invalidResponse(response, 'response-media-type-invalid');
  }
  let value: unknown;
  try {
    value = response.json();
    assertBoundedJsonTree(value);
  } catch {
    return invalidResponse(response, 'response-json-invalid');
  }
  const validator = shortLinksResponseValidators[owned.id];
  if (validator === undefined || !validator(value).success) {
    return invalidResponse(response, 'response-schema-invalid');
  }
  let items: readonly Record<string, unknown>[];
  try {
    items = assertShortLinksResponseCorrelation(value, context);
  } catch {
    return invalidResponse(response, 'response-correlation-invalid');
  }
  try {
    return successResult(owned.id, boundedResponseProjection(items));
  } catch {
    return invalidResponse(response, 'response-value-invalid');
  }
}
export const parseShortLinkResponse = parseShortLinksResponse;

export const shortLinksMutationFieldExtractors: MutationFieldExtractors = Object.freeze({
  [shortLinksCreateId]: collectBodyMutatedFieldPaths,
});
export const shortLinkMutationFieldExtractors = shortLinksMutationFieldExtractors;
export const mutationFieldExtractors = shortLinksMutationFieldExtractors;

function mutationDispatchFailure(): ResultEnvelope {
  return errorResult(
    definition.id,
    executorError(
      ERROR_CODES.UNKNOWN_OUTCOME,
      'after-reconciliation',
      undefined,
      'mutation-dispatch-failure',
    ),
  );
}

export function createShortLinksWorkflowHandlers(
  transport: ExecutorTransport,
  options: ShortLinksDestinationPolicyInput = {},
  composedRegistry?: Registry,
): ShortLinksWorkflowHandlers {
  const trustedDestinationPolicy = normalizeShortLinksDestinationPolicy(options);
  const handlers: Record<string, CustomWorkflowHandler> = {
    [definition.id]: async ({ arguments: argumentsValue, accountId, signal, observer }) => {
      const correlation = correlateShortLinksArguments(argumentsValue);
      const composedOperation = composedRegistry?.operations[definition.id];
      const request = compileShortLinksRequest(
        definition.id,
        argumentsValue,
        accountId,
        signal,
        composedOperation,
        trustedDestinationPolicy,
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
          result: parseShortLinksResponse(definition.id, response, {
            ...correlation,
            expectedAccountId: accountId,
          }),
          dispatched,
        };
      } catch (error) {
        if (!dispatched) throw error;
        return { result: mutationDispatchFailure(), dispatched: true };
      }
    },
  };
  return Object.freeze(handlers);
}
export const createShortLinkWorkflowHandlers = createShortLinksWorkflowHandlers;
export const createShortLinksHandlers = createShortLinksWorkflowHandlers;

export type ShortLinksComposition = {
  readonly registry: Registry;
  readonly customWorkflowHandlers: ShortLinksWorkflowHandlers;
  readonly mutationFieldExtractors: MutationFieldExtractors;
};
export type ShortLinkComposition = ShortLinksComposition;

export function composeShortLinks(
  registry: Registry,
  transport: ExecutorTransport,
  options: ShortLinksHandlerOptions = {},
  overlayInput: unknown = shortLinksOverlayProjection,
): ShortLinksComposition {
  const trustedDestinationPolicy = normalizeShortLinksDestinationPolicy(options);
  const composedRegistry = composeShortLinksRegistry(registry, overlayInput);
  return Object.freeze({
    registry: composedRegistry,
    customWorkflowHandlers: createShortLinksWorkflowHandlers(
      transport,
      trustedDestinationPolicy,
      composedRegistry,
    ),
    mutationFieldExtractors: shortLinksMutationFieldExtractors,
  });
}
export const composeShortLink = composeShortLinks;
export const composeShortLinksOperations = composeShortLinks;
