import {
  OperationIdSchema,
  operationIdentityFromId,
  type AccountId,
  type OperationId,
  type RiskClassification,
} from '../../../../contracts/index.js';
import { JsonValueSchema } from '../../../../contracts/request.js';
import {
  ERROR_CODES,
  errorResult,
  successResult,
  type NormalizedError,
  type ResultEnvelope,
} from '../../../../contracts/result.js';
import { executorError, ExecutorValidationError } from '../../../../executor/errors.js';
import { collectBodyMutatedFieldPaths } from '../../../../executor/mutated-fields.js';
import type {
  CustomWorkflowHandler,
  ExecutorTransport,
  MutationFieldExtractors,
} from '../../../../executor/types.js';
import { normalizeOverlay, type NormalizedOverlay } from '../../../../registry/overlay.js';
import { stableStringify } from '../../../../registry/json.js';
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
import {
  WIDGET_BOT_CONTINUE_BOT_TYPES,
  WIDGET_BOT_CONTINUE_MAX_ARRAY_ITEMS,
  WIDGET_BOT_CONTINUE_MAX_DEPTH,
  WIDGET_BOT_CONTINUE_MAX_OBJECT_PROPERTIES,
  WIDGET_BOT_CONTINUE_MAX_TEXT_LENGTH,
  type WidgetBotContinueBotType,
  widgetBotContinueBodySchema,
  widgetBotContinueEmptyResponseSchema,
  widgetBotContinueId,
  widgetBotContinueOverlayProjection,
} from './overlay.js';

export {
  WIDGET_BOT_CONTINUE_BOT_TYPES,
  WIDGET_BOT_CONTINUE_MAX_ARRAY_ITEMS,
  WIDGET_BOT_CONTINUE_MAX_DEPTH,
  WIDGET_BOT_CONTINUE_MAX_OBJECT_PROPERTIES,
  WIDGET_BOT_CONTINUE_MAX_TEXT_LENGTH,
  WidgetBotContinue_continue,
  widgetBotContinueBodySchema,
  widgetBotContinueDataSchema,
  widgetBotContinueEmptyResponseSchema,
  widgetBotContinueId,
  widgetBotContinueOperationIds,
  widgetBotContinueOverlay,
  widgetBotContinueOverlayOperations,
  widgetBotContinueOverlayProjection,
  widgetBotContinuationBodySchema,
  widgetBotContinuationEmptyResponseSchema,
  widgetBotContinuationId,
  widgetBotContinuationOperationIds,
  widgetBotContinuationOverlay,
  widgetBotContinuationOverlayOperations,
  widgetBotContinuationOverlayProjection,
} from './overlay.js';
export * from './overlay.js';

const MAX_SAFE_ID = Number.MAX_SAFE_INTEGER;
const JSON_MEDIA_TYPE = 'application/json';
const MAX_DATA_NODES = 20_000;
const TARGET_KEY_PATTERN =
  /target|callback|redirect|destination|origin|(?:^|_)(?:url|uri|href)(?:_|$)/iu;

export const widgetBotContinueAvailability = Object.freeze({
  WidgetBotContinue_continue: 'documented',
} as const);
export const widgetBotContinuationAvailability = widgetBotContinueAvailability;

export type WidgetBotContinueOperationDefinition = {
  readonly id: OperationId;
  readonly request: {
    readonly parameters: readonly RegistryParameter[];
    readonly body: RegistryRequestBody;
    readonly inputSchema: JsonSchema;
  };
  readonly response: RegistryResponseProjection;
  readonly risk: RiskClassification;
};
export type WidgetBotContinuationOperationDefinition = WidgetBotContinueOperationDefinition;
export type WidgetBotContinueResponseValidator = (value: unknown) => ValidationResult;
export type WidgetBotContinuationResponseValidator = WidgetBotContinueResponseValidator;
export type WidgetBotContinueWorkflowHandlers = Readonly<Record<string, CustomWorkflowHandler>>;
export type WidgetBotContinuationWorkflowHandlers = WidgetBotContinueWorkflowHandlers;

export type WidgetBotContinueHandlerOptions = {
  readonly allowedTargetOrigins?: readonly string[];
  readonly allowedTargetUrls?: readonly string[];
  readonly allowedCallbackOrigins?: readonly string[];
  readonly allowedCallbackUrls?: readonly string[];
};
export type WidgetBotContinuationHandlerOptions = WidgetBotContinueHandlerOptions;

export type WidgetBotContinueTargetPolicy = {
  readonly allowedOrigins: readonly string[];
  readonly allowedUrls: readonly string[];
};

const positiveIdSchema: JsonSchema = {
  type: 'integer',
  format: 'int64',
  minimum: 1,
  maximum: MAX_SAFE_ID,
};
const botTypeSchema: JsonSchema = {
  type: 'string',
  enum: [...WIDGET_BOT_CONTINUE_BOT_TYPES],
};

function objectSchema(
  properties: Readonly<Record<string, JsonSchema>>,
  required: readonly string[] = [],
  additionalProperties: JsonSchema = false,
  maxProperties = WIDGET_BOT_CONTINUE_MAX_OBJECT_PROPERTIES,
): JsonSchema {
  return { type: 'object', properties, required, additionalProperties, maxProperties };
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

const continuationRisk: RiskClassification = {
  effect: 'create-or-action',
  level: 'high',
  reversible: false,
  blastRadius: 'external',
  externalEffect: 'may-contact-recipient',
  confirmation: 'always',
};

const definition: WidgetBotContinueOperationDefinition = {
  id: widgetBotContinueId,
  request: {
    parameters: [
      pathParameter('bot_type', botTypeSchema),
      pathParameter('bot_id', positiveIdSchema),
      pathParameter('continue_id', positiveIdSchema),
    ],
    body: {
      required: true,
      mediaType: JSON_MEDIA_TYPE,
      schema: widgetBotContinueBodySchema,
      rawBodyUnwrapped: false,
    },
    inputSchema: objectSchema(
      {
        body: widgetBotContinueBodySchema,
        bot_id: positiveIdSchema,
        bot_type: botTypeSchema,
        continue_id: positiveIdSchema,
      },
      ['body', 'bot_id', 'bot_type', 'continue_id'],
    ),
  },
  response: { mediaType: JSON_MEDIA_TYPE, schema: widgetBotContinueEmptyResponseSchema },
  risk: continuationRisk,
};

export const widgetBotContinueOperationDefinitions = Object.freeze({
  [definition.id]: definition,
});
export const widgetBotContinuationOperationDefinitions = widgetBotContinueOperationDefinitions;
export const widgetBotContinueArgumentSchemas = Object.freeze({
  [definition.id]: definition.request.inputSchema,
}) as Readonly<Record<string, JsonSchema>>;
export const widgetBotContinuationArgumentSchemas = widgetBotContinueArgumentSchemas;
export const widgetBotContinueResponseValidators = Object.freeze({
  [definition.id]: (value: unknown) => validateJsonValue(value, definition.response.schema),
}) as Readonly<Record<string, WidgetBotContinueResponseValidator>>;
export const widgetBotContinuationResponseValidators = widgetBotContinueResponseValidators;

export function widgetBotContinueOperationDefinition(
  operationId: unknown,
): WidgetBotContinueOperationDefinition {
  const parsed = OperationIdSchema.safeParse(operationId);
  if (!parsed.success) throw new TypeError('widget bot continuation operation ID is invalid');
  if (parsed.data !== definition.id) {
    throw new TypeError(`widget bot continuation operation is not defined: ${parsed.data}`);
  }
  return definition;
}
export const widgetBotContinuationOperationDefinition = widgetBotContinueOperationDefinition;

export function composeWidgetBotContinueOperation(
  operation: RegistryOperation,
  ownedDefinition: WidgetBotContinueOperationDefinition = definition,
): RegistryOperation {
  if (operation.metadata.id !== ownedDefinition.id) {
    throw new Error(`widget bot continuation definition does not match ${operation.metadata.id}`);
  }
  const identity = operationIdentityFromId(ownedDefinition.id);
  if (
    !operation.dispatchable ||
    identity.product !== 'amocrm' ||
    identity.service !== 'crm' ||
    operation.metadata.product !== 'amocrm' ||
    operation.metadata.service !== 'crm' ||
    operation.metadata.family !== 'salesbot' ||
    operation.metadata.method !== 'POST' ||
    operation.metadata.path !== identity.path ||
    operation.metadata.scope !== 'included' ||
    operation.metadata.availability !== 'documented' ||
    operation.metadata.risk.effect !== continuationRisk.effect ||
    operation.metadata.risk.level !== continuationRisk.level ||
    operation.metadata.risk.reversible !== continuationRisk.reversible ||
    operation.metadata.risk.blastRadius !== continuationRisk.blastRadius ||
    operation.metadata.risk.externalEffect !== continuationRisk.externalEffect ||
    operation.metadata.risk.confirmation !== continuationRisk.confirmation
  ) {
    throw new Error(
      `widget bot continuation operation risk or path is not owned: ${ownedDefinition.id}`,
    );
  }
  return {
    ...operation,
    metadata: {
      ...operation.metadata,
      implementation: 'custom-workflow',
      verification: 'wire-tested',
      risk: continuationRisk,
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
export const composeWidgetBotContinuationOperation = composeWidgetBotContinueOperation;

export function normalizeWidgetBotContinueOverlay(
  input: unknown = widgetBotContinueOverlayProjection,
): NormalizedOverlay {
  const normalized = normalizeOverlay(input, 't20b-widget-bot-continuation');
  const operation = normalized.operations[definition.id];
  if (
    Object.keys(normalized.operations).length !== 1 ||
    operation === undefined ||
    operation.rawBody !== false ||
    operation.requestBodySchema === undefined ||
    stableStringify(operation.requestBodySchema) !== stableStringify(widgetBotContinueBodySchema)
  ) {
    throw new Error('widget bot continuation overlay must contain exactly the operation');
  }
  return normalized;
}
export const normalizeWidgetBotContinuationOverlay = normalizeWidgetBotContinueOverlay;

export function composeWidgetBotContinueRegistry(
  registry: Registry,
  overlayInput: unknown = widgetBotContinueOverlayProjection,
): Registry {
  const overlay = normalizeWidgetBotContinueOverlay(overlayInput);
  const correction = overlay.operations[definition.id]?.requestBodySchema;
  if (correction === undefined) throw new Error('widget bot continuation overlay body is missing');
  const operation = registry.operations[definition.id];
  if (operation === undefined)
    throw new Error(`widget bot continuation operation is missing: ${definition.id}`);
  const operations = { ...registry.operations };
  operations[definition.id] = composeWidgetBotContinueOperation(operation, {
    ...definition,
    request: {
      ...definition.request,
      body: { ...definition.request.body, schema: correction },
      inputSchema: objectSchema(
        {
          body: correction,
          bot_id: positiveIdSchema,
          bot_type: botTypeSchema,
          continue_id: positiveIdSchema,
        },
        ['body', 'bot_id', 'bot_type', 'continue_id'],
      ),
    },
  });
  return { ...registry, operations };
}
export const composeWidgetBotContinuationRegistry = composeWidgetBotContinueRegistry;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function assertArguments(value: unknown, schema: JsonSchema): Record<string, unknown> {
  if (!isRecord(value) || !validateJsonValue(value, schema).success) {
    throw new ExecutorValidationError('widget bot continuation arguments are invalid');
  }
  return value;
}

function assertPositiveId(value: unknown, name: string): number {
  if (
    typeof value !== 'number' ||
    !Number.isSafeInteger(value) ||
    value < 1 ||
    value > MAX_SAFE_ID
  ) {
    throw new ExecutorValidationError(
      `widget bot continuation ${name} must be a positive safe integer`,
    );
  }
  return value;
}

function assertBotType(value: unknown): string {
  if (
    typeof value !== 'string' ||
    !WIDGET_BOT_CONTINUE_BOT_TYPES.includes(value as WidgetBotContinueBotType)
  ) {
    throw new ExecutorValidationError('widget bot continuation bot_type is invalid');
  }
  return value;
}

function compilePath(args: Record<string, unknown>): string {
  const botType = assertBotType(args['bot_type']);
  const botId = assertPositiveId(args['bot_id'], 'bot_id');
  const continueId = assertPositiveId(args['continue_id'], 'continue_id');
  return `/api/v4/${encodeURIComponent(botType)}/${encodeURIComponent(String(botId))}/continue/${encodeURIComponent(String(continueId))}`;
}

function serializeBody(value: unknown): string {
  try {
    const serialized = JSON.stringify(value);
    if (serialized === undefined) throw new Error('undefined');
    return serialized;
  } catch {
    throw new ExecutorValidationError('widget bot continuation request body cannot be serialized');
  }
}

function safeHttpsUrl(value: string, label: string): URL {
  if (
    value.length === 0 ||
    value.length > WIDGET_BOT_CONTINUE_MAX_TEXT_LENGTH ||
    /\s/iu.test(value)
  ) {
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
      `${label} must be an HTTPS URL without credentials or a port`,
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
    host === '127.0.0.1' ||
    host === '::1' ||
    host.startsWith('10.') ||
    host.startsWith('192.168.') ||
    /^172\.(?:1[6-9]|2\d|3[0-1])\./u.test(host) ||
    host.startsWith('169.254.')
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

function originValues(options: WidgetBotContinueHandlerOptions): readonly string[] {
  return [
    ...stringValues(options.allowedTargetOrigins, 'allowed target origins'),
    ...stringValues(options.allowedCallbackOrigins, 'allowed callback origins'),
  ].map((value) => {
    const url = safeHttpsUrl(value, 'allowed target origin');
    if (url.pathname !== '/' || url.search !== '') {
      throw new TypeError('allowed target origins must be exact HTTPS origins');
    }
    return url.origin;
  });
}

function urlValues(options: WidgetBotContinueHandlerOptions): readonly string[] {
  return [
    ...stringValues(options.allowedTargetUrls, 'allowed target URLs'),
    ...stringValues(options.allowedCallbackUrls, 'allowed callback URLs'),
  ].map((value) => safeHttpsUrl(value, 'allowed target URL').href);
}

export function normalizeWidgetBotContinueTargetPolicy(
  options: WidgetBotContinueHandlerOptions = {},
): WidgetBotContinueTargetPolicy {
  return Object.freeze({
    allowedOrigins: Object.freeze([...new Set(originValues(options))].sort()),
    allowedUrls: Object.freeze([...new Set(urlValues(options))].sort()),
  });
}
export const normalizeWidgetBotContinuationTargetPolicy = normalizeWidgetBotContinueTargetPolicy;

function targetAllowed(value: URL, policy: WidgetBotContinueTargetPolicy): boolean {
  return policy.allowedOrigins.includes(value.origin) || policy.allowedUrls.includes(value.href);
}

export function isWidgetBotContinueTargetAllowed(
  value: unknown,
  options: WidgetBotContinueHandlerOptions = {},
): boolean {
  try {
    if (typeof value !== 'string') return false;
    return targetAllowed(
      safeHttpsUrl(value, 'target or callback URL'),
      normalizeWidgetBotContinueTargetPolicy(options),
    );
  } catch {
    return false;
  }
}
export const isWidgetBotContinuationTargetAllowed = isWidgetBotContinueTargetAllowed;

function assertTargetAndCallbackAllowlist(
  value: unknown,
  policy: WidgetBotContinueTargetPolicy,
): void {
  const active = new WeakSet<object>();
  const visit = (current: unknown, key: string | undefined): void => {
    if (typeof current === 'string') {
      const candidate = current.trim();
      const looksLikeUrl = /^[a-z][a-z\d+.-]*:\/\//iu.test(candidate) || candidate.startsWith('//');
      if (key !== undefined && TARGET_KEY_PATTERN.test(key) && looksLikeUrl) {
        if (candidate !== current) {
          throw new ExecutorValidationError('target or callback URL contains whitespace');
        }
        const url = safeHttpsUrl(current, 'target or callback URL');
        if (!targetAllowed(url, policy)) {
          throw new ExecutorValidationError(
            'target or callback URL is not in the configured allowlist',
          );
        }
      }
      return;
    }
    if (current === null || typeof current !== 'object') return;
    if (active.has(current))
      throw new ExecutorValidationError('continuation data contains a cycle');
    active.add(current);
    try {
      if (Array.isArray(current)) current.forEach((item) => visit(item, key));
      else Object.entries(current).forEach(([name, item]) => visit(item, name));
    } finally {
      active.delete(current);
    }
  };
  visit(value, undefined);
}

function isRegistryOperation(value: unknown): value is RegistryOperation {
  return isRecord(value) && isRecord(value['metadata']) && isRecord(value['request']);
}

function assertBoundedJsonTree(value: unknown): void {
  let nodes = 0;
  const active = new WeakSet<object>();
  const visit = (current: unknown, depth: number): void => {
    if (current === null || typeof current === 'boolean') return;
    if (typeof current === 'string') {
      if (Array.from(current).length > WIDGET_BOT_CONTINUE_MAX_TEXT_LENGTH) {
        throw new ExecutorValidationError('continuation data string is too long');
      }
      return;
    }
    if (typeof current === 'number') {
      if (!Number.isFinite(current))
        throw new ExecutorValidationError('continuation data number is invalid');
      return;
    }
    if (
      typeof current !== 'object' ||
      depth > WIDGET_BOT_CONTINUE_MAX_DEPTH ||
      active.has(current)
    ) {
      throw new ExecutorValidationError('continuation data is too deep or cyclic');
    }
    if (++nodes > MAX_DATA_NODES)
      throw new ExecutorValidationError('continuation data is too large');
    active.add(current);
    try {
      if (Array.isArray(current)) {
        if (current.length > WIDGET_BOT_CONTINUE_MAX_ARRAY_ITEMS) {
          throw new ExecutorValidationError('continuation data array is too large');
        }
        current.forEach((item) => visit(item, depth + 1));
        return;
      }
      if (
        Reflect.getPrototypeOf(current) !== Object.prototype &&
        Reflect.getPrototypeOf(current) !== null
      ) {
        throw new ExecutorValidationError('continuation data object is not plain');
      }
      if (Object.keys(current).length > WIDGET_BOT_CONTINUE_MAX_OBJECT_PROPERTIES) {
        throw new ExecutorValidationError('continuation data object is too large');
      }
      for (const [key, item] of Object.entries(current)) {
        if (
          key === '__proto__' ||
          key === 'constructor' ||
          key === 'prototype' ||
          key.toLowerCase() === 'execute_handlers'
        ) {
          throw new ExecutorValidationError('continuation data property name is invalid');
        }
        visit(item, depth + 1);
      }
    } finally {
      active.delete(current);
    }
  };
  visit(value, 0);
}

export function compileWidgetBotContinueRequest(
  operationId: unknown,
  argumentsValue: unknown,
  accountId: AccountId,
  signal: AbortSignal,
  composedOperationOrOptions?: RegistryOperation | WidgetBotContinueHandlerOptions,
  targetOptions: WidgetBotContinueHandlerOptions = {},
): TransportRequest {
  const composedOperation = isRegistryOperation(composedOperationOrOptions)
    ? composedOperationOrOptions
    : undefined;
  const options = isRegistryOperation(composedOperationOrOptions)
    ? targetOptions
    : (composedOperationOrOptions ?? targetOptions);
  if (
    isRecord(argumentsValue) &&
    isRecord(argumentsValue['body']) &&
    Object.hasOwn(argumentsValue['body'], 'execute_handlers')
  ) {
    throw new ExecutorValidationError('server-side execute_handlers are not supported');
  }
  const base = widgetBotContinueOperationDefinition(operationId);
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
  assertBoundedJsonTree(bodyValue);
  if (!isRecord(bodyValue)) throw new ExecutorValidationError('continuation body is invalid');
  if (Object.hasOwn(bodyValue, 'execute_handlers')) {
    throw new ExecutorValidationError('server-side execute_handlers are not supported');
  }
  const data = bodyValue['data'];
  if (data !== undefined) {
    assertBoundedJsonTree(data);
    assertTargetAndCallbackAllowlist(data, normalizeWidgetBotContinueTargetPolicy(options));
  }
  return {
    accountId,
    method: 'POST',
    path: compilePath(args),
    effect: composedOperation?.metadata.risk.effect ?? continuationRisk.effect,
    operationId: base.id,
    headers: {
      accept: definitionToUse.response.mediaType,
      'content-type': definitionToUse.request.body.mediaType,
    },
    body: serializeBody(bodyValue),
    signal,
  };
}
export const compileWidgetBotContinuationRequest = compileWidgetBotContinueRequest;

function jsonMediaType(mediaType: string | null | undefined): boolean {
  if (mediaType === null || mediaType === undefined) return false;
  const value = mediaType.toLowerCase().split(';', 1)[0] ?? '';
  return value === JSON_MEDIA_TYPE || value.endsWith('+json');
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
  if (response.status === 408) {
    return executorError(
      ERROR_CODES.UNKNOWN_OUTCOME,
      'after-reconciliation',
      response.status,
      'upstream-timeout',
    );
  }
  if (response.status === 429) {
    return executorError(ERROR_CODES.THROTTLED, 'never', response.status, 'upstream-throttled');
  }
  if (response.status >= 300 && response.status <= 399) {
    return executorError(
      ERROR_CODES.UNKNOWN_OUTCOME,
      'after-reconciliation',
      response.status,
      'upstream-status',
    );
  }
  if (response.status >= 500 && response.status <= 599) {
    return executorError(
      ERROR_CODES.UNKNOWN_OUTCOME,
      'after-reconciliation',
      response.status,
      'upstream-status',
    );
  }
  return executorError(ERROR_CODES.UPSTREAM_FAILURE, 'never', response.status, 'upstream-status');
}

function invalidResponse(response: BoundedHttpResponse, reason: string): ResultEnvelope {
  return errorResult(
    definition.id,
    executorError(ERROR_CODES.UNKNOWN_OUTCOME, 'after-reconciliation', response.status, reason),
  );
}

export function parseWidgetBotContinueResponse(
  operationId: unknown,
  response: BoundedHttpResponse,
): ResultEnvelope {
  const parsedOperation = widgetBotContinueOperationDefinition(operationId);
  const error = responseError(response);
  if (error !== undefined) return errorResult(parsedOperation.id, error);
  if (response.status !== 200) return invalidResponse(response, 'response-status-invalid');
  if (response.body.byteLength === 0) return invalidResponse(response, 'empty-mutation-response');
  if (!jsonMediaType(response.headers.get('content-type'))) {
    return invalidResponse(response, 'response-media-type-invalid');
  }
  let value: unknown;
  try {
    value = response.json();
  } catch {
    return invalidResponse(response, 'response-json-invalid');
  }
  if (!widgetBotContinueResponseValidators[parsedOperation.id]?.(value).success) {
    return invalidResponse(response, 'response-schema-invalid');
  }
  const parsed = JsonValueSchema.safeParse(value);
  if (!parsed.success) return invalidResponse(response, 'response-value-invalid');
  return successResult(parsedOperation.id, parsed.data);
}
export const parseWidgetBotContinuationResponse = parseWidgetBotContinueResponse;

export const widgetBotContinueMutationFieldExtractors: MutationFieldExtractors = Object.freeze({
  [widgetBotContinueId]: collectBodyMutatedFieldPaths,
});
export const widgetBotContinuationMutationFieldExtractors =
  widgetBotContinueMutationFieldExtractors;
export const mutationFieldExtractors = widgetBotContinueMutationFieldExtractors;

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

export function createWidgetBotContinueWorkflowHandlers(
  transport: ExecutorTransport,
  options: WidgetBotContinueHandlerOptions = {},
  composedRegistry?: Registry,
): WidgetBotContinueWorkflowHandlers {
  const handlers: Record<string, CustomWorkflowHandler> = {
    [definition.id]: async ({ arguments: argumentsValue, accountId, signal, observer }) => {
      const composedOperation = composedRegistry?.operations[definition.id];
      const request = compileWidgetBotContinueRequest(
        definition.id,
        argumentsValue,
        accountId,
        signal,
        composedOperation,
        options,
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
        return { result: parseWidgetBotContinueResponse(definition.id, response), dispatched };
      } catch (error) {
        if (!dispatched) throw error;
        return { result: mutationDispatchFailure(), dispatched: true };
      }
    },
  };
  return Object.freeze(handlers);
}
export const createWidgetBotContinuationWorkflowHandlers = createWidgetBotContinueWorkflowHandlers;

export type WidgetBotContinueComposition = {
  readonly registry: Registry;
  readonly customWorkflowHandlers: WidgetBotContinueWorkflowHandlers;
  readonly mutationFieldExtractors: MutationFieldExtractors;
};
export type WidgetBotContinuationComposition = WidgetBotContinueComposition;

export function composeWidgetBotContinue(
  registry: Registry,
  transport: ExecutorTransport,
  options: WidgetBotContinueHandlerOptions = {},
  overlayInput: unknown = widgetBotContinueOverlayProjection,
): WidgetBotContinueComposition {
  const composedRegistry = composeWidgetBotContinueRegistry(registry, overlayInput);
  return Object.freeze({
    registry: composedRegistry,
    customWorkflowHandlers: createWidgetBotContinueWorkflowHandlers(
      transport,
      options,
      composedRegistry,
    ),
    mutationFieldExtractors: widgetBotContinueMutationFieldExtractors,
  });
}
export const composeWidgetBotContinuation = composeWidgetBotContinue;
export const composeWidgetBotContinueOperations = composeWidgetBotContinue;
