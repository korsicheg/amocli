import {
  OperationIdSchema,
  operationIdentityFromId,
  type AccountId,
  type OperationId,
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
  CALLS_MAX_OBJECT_PROPERTIES,
  CALLS_MAX_REQUEST_ID_LENGTH,
  CALLS_MAX_RESPONSE_DEPTH,
  CALLS_MAX_RESPONSE_ITEMS,
  CALLS_MAX_TEXT_LENGTH,
  CALLS_PATH,
  callsCreateBodySchema,
  callsCreateId,
  callsOverlayProjection,
  callsResponseSchema,
} from './overlay.js';

export {
  CALLS_BATCH_MAX,
  CALLS_DIRECTION_VALUES,
  CALL_DIRECTION_VALUES,
  CALLS_MAX_BATCH_SIZE,
  CALLS_MAX_INT32,
  CALLS_MAX_LINK_PROPERTIES,
  CALLS_MAX_OBJECT_PROPERTIES,
  CALLS_MAX_REQUEST_ID_LENGTH,
  CALLS_MAX_RESPONSE_DEPTH,
  CALLS_MAX_RESPONSE_ITEMS,
  CALLS_MAX_TEXT_LENGTH,
  CALLS_MIN_INT32,
  Calls_create,
  callCreateId,
  callCreateOperationId,
  callCreateResponseSchema,
  callOverlay,
  callOverlayOperations,
  callOverlayProjection,
  callResponseSchema,
  callsCallResponsibleSchema,
  callsCreateBodySchema,
  callsCreateId,
  callsCreateItemSchema,
  callsCreateOperationId,
  callsCreateOperationIds,
  callsCreateOverlayOperations,
  callsCreateOverlayProjection,
  callsCreateRequestBodySchema,
  callsDirectionSchema,
  callsInt32Schema,
  callsOperationIds,
  callsOverlay,
  callsOverlayOperations,
  callsOverlayProjection,
  callsPositiveIdSchema,
  callsRequestBodySchema,
  callsRequestIdSchema,
  callsResponseSchema,
  callsTimestampSchema,
  callsTextSchema,
  DEFAULT_CALLS_BATCH_MAX,
  PROJECT_CALLS_BATCH_MAX,
} from './overlay.js';
export * from './overlay.js';

const JSON_MEDIA_TYPE = 'application/json';
const MAX_RESPONSE_NODES = 20_000;

export const callsAvailability = Object.freeze({ Calls_create: 'documented' } as const);
export const callAvailability = callsAvailability;

export type CallsOperationDefinition = {
  readonly id: OperationId;
  readonly request: {
    readonly parameters: readonly RegistryParameter[];
    readonly body: RegistryRequestBody;
    readonly inputSchema: JsonSchema;
  };
  readonly response: RegistryResponseProjection;
  readonly risk: RiskClassification;
};
export type CallOperationDefinition = CallsOperationDefinition;
export type CallsResponseValidator = (value: unknown) => ValidationResult;
export type CallResponseValidator = CallsResponseValidator;
export type CallsWorkflowHandlers = Readonly<Record<string, CustomWorkflowHandler>>;
export type CallWorkflowHandlers = CallsWorkflowHandlers;
export type CallsHandlerOptions = Record<never, never>;
export type CallHandlerOptions = CallsHandlerOptions;

function objectSchema(
  properties: Readonly<Record<string, JsonSchema>>,
  required: readonly string[] = [],
  additionalProperties: JsonSchema = false,
  maxProperties = CALLS_MAX_OBJECT_PROPERTIES,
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

const callRisk: RiskClassification = {
  effect: 'create-or-action',
  level: 'medium',
  reversible: true,
  blastRadius: 'batch-or-account',
  externalEffect: 'internal-crm-change',
  confirmation: 'conditional',
};

const definition: CallsOperationDefinition = {
  id: callsCreateId,
  request: {
    parameters: [],
    body: jsonBody(callsCreateBodySchema),
    inputSchema: objectSchema({ body: callsCreateBodySchema }, ['body']),
  },
  response: { mediaType: JSON_MEDIA_TYPE, schema: callsResponseSchema },
  risk: callRisk,
};

const definitions: readonly CallsOperationDefinition[] = [definition];

function keyed<T extends { readonly id: string }>(
  items: readonly T[],
): Readonly<Record<string, T>> {
  const result: Record<string, T> = {};
  for (const item of items) result[item.id] = item;
  return Object.freeze(result);
}

export const callsOperationDefinitions = keyed(definitions);
export const callOperationDefinitions = callsOperationDefinitions;
export const callsMutationOperationDefinitions = callsOperationDefinitions;
export const callsCreateOperationDefinitions = callsOperationDefinitions;
export const callsWriteOperationDefinitions = callsOperationDefinitions;

export const callsArgumentSchemas = Object.freeze({
  [definition.id]: definition.request.inputSchema,
}) as Readonly<Record<string, JsonSchema>>;
export const callArgumentSchemas = callsArgumentSchemas;
export const callsCreateArgumentSchemas = callsArgumentSchemas;

export const callsResponseValidators = Object.freeze({
  [definition.id]: (value: unknown) => validateJsonValue(value, definition.response.schema),
}) as Readonly<Record<string, CallsResponseValidator>>;
export const callResponseValidators = callsResponseValidators;
export const callsCreateResponseValidators = callsResponseValidators;

export function callsOperationDefinition(operationId: unknown): CallsOperationDefinition {
  const parsed = OperationIdSchema.safeParse(operationId);
  if (!parsed.success) throw new TypeError('calls operation ID is invalid');
  const owned = callsOperationDefinitions[parsed.data];
  if (owned === undefined) throw new TypeError(`calls operation is not defined: ${parsed.data}`);
  return owned;
}
export const callOperationDefinition = callsOperationDefinition;
export const callsCreateOperationDefinition = callsOperationDefinition;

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

export function composeCallsOperation(
  operation: RegistryOperation,
  ownedDefinition: CallsOperationDefinition = definition,
): RegistryOperation {
  if (operation.metadata.id !== ownedDefinition.id) {
    throw new Error(`calls operation definition does not match ${operation.metadata.id}`);
  }
  const identity = operationIdentityFromId(ownedDefinition.id);
  if (
    !operation.dispatchable ||
    identity.product !== 'amocrm' ||
    identity.service !== 'crm' ||
    operation.metadata.product !== 'amocrm' ||
    operation.metadata.service !== 'crm' ||
    operation.metadata.family !== 'calls' ||
    operation.metadata.method !== 'POST' ||
    operation.metadata.path !== identity.path ||
    operation.metadata.scope !== 'included' ||
    operation.metadata.availability !== 'documented' ||
    !sameRisk(operation.metadata.risk, callRisk)
  ) {
    throw new Error(`calls operation risk or path is not owned: ${ownedDefinition.id}`);
  }
  return {
    ...operation,
    metadata: {
      ...operation.metadata,
      implementation: 'custom-workflow',
      verification: 'wire-tested',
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
export const composeCallOperation = composeCallsOperation;

function definitionsForOverlay(overlay: NormalizedOverlay): readonly CallsOperationDefinition[] {
  const actual = Object.keys(overlay.operations).sort();
  const expected = definitions.map((item) => item.id).sort();
  if (actual.length !== expected.length || actual.some((id, index) => id !== expected[index])) {
    throw new Error('calls overlay must contain exactly the operation');
  }
  const correction = overlay.operations[definition.id];
  if (correction?.rawBody !== false) {
    throw new Error(`calls overlay RAW_BODY projection is invalid: ${definition.id}`);
  }
  if (
    correction.requestBodySchema === undefined ||
    stableStringify(correction.requestBodySchema) !== stableStringify(callsCreateBodySchema)
  ) {
    throw new Error(`calls overlay body schema is not the pinned bounded schema: ${definition.id}`);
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

export function normalizeCallsOverlay(input: unknown = callsOverlayProjection): NormalizedOverlay {
  const normalized = normalizeOverlay(input, 't20d-calls');
  definitionsForOverlay(normalized);
  return normalized;
}
export const normalizeCallOverlay = normalizeCallsOverlay;

export function composeCallsRegistry(
  registry: Registry,
  overlayInput: unknown = callsOverlayProjection,
): Registry {
  const overlay = normalizeCallsOverlay(overlayInput);
  const operations: Record<string, RegistryOperation> = { ...registry.operations };
  for (const ownedDefinition of definitionsForOverlay(overlay)) {
    const operation = operations[ownedDefinition.id];
    if (operation === undefined)
      throw new Error(`calls operation is missing: ${ownedDefinition.id}`);
    operations[ownedDefinition.id] = composeCallsOperation(operation, ownedDefinition);
  }
  return { ...registry, operations };
}
export const composeCallRegistry = composeCallsRegistry;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function assertArguments(value: unknown, schema: JsonSchema): Record<string, unknown> {
  if (!isRecord(value) || !validateJsonValue(value, schema).success) {
    throw new ExecutorValidationError('calls arguments are invalid');
  }
  return value;
}

function serializeBody(value: unknown): string {
  try {
    const serialized = JSON.stringify(value);
    if (serialized === undefined) throw new Error('undefined');
    return serialized;
  } catch {
    throw new ExecutorValidationError('calls request body cannot be serialized');
  }
}

export type CallsResponseCorrelation = {
  readonly count?: number;
  readonly requestIds?: readonly (string | undefined)[];
  readonly expectedAccountId?: AccountId;
};
export type CallResponseCorrelation = CallsResponseCorrelation;
export type CallsResponseContext = CallsResponseCorrelation | number;
export type CallResponseContext = CallsResponseContext;

function normalizedCorrelation(context: CallsResponseContext): CallsResponseCorrelation {
  return typeof context === 'number' ? { count: context } : context;
}

export function correlateCallsArguments(argumentsValue: unknown): CallsResponseCorrelation {
  const args = assertArguments(argumentsValue, definition.request.inputSchema);
  const body = args['body'];
  if (!Array.isArray(body)) throw new ExecutorValidationError('calls request body is invalid');
  const requestIds: (string | undefined)[] = [];
  const seen = new Set<string>();
  for (const item of body) {
    if (!isRecord(item)) throw new ExecutorValidationError('calls request item is invalid');
    const requestId = item['request_id'];
    if (requestId === undefined) {
      requestIds.push(undefined);
      continue;
    }
    if (
      typeof requestId !== 'string' ||
      requestId.length === 0 ||
      requestId.length > CALLS_MAX_REQUEST_ID_LENGTH
    ) {
      throw new ExecutorValidationError('calls request_id is invalid');
    }
    if (seen.has(requestId)) {
      throw new ExecutorValidationError('calls request_id values must be unique');
    }
    seen.add(requestId);
    requestIds.push(requestId);
  }
  return { count: body.length, requestIds: Object.freeze(requestIds) };
}
export const callsRequestCorrelation = correlateCallsArguments;
export const callRequestCorrelation = correlateCallsArguments;

export function compileCallsRequest(
  operationId: unknown,
  argumentsValue: unknown,
  accountId: AccountId,
  signal: AbortSignal,
  composedOperation?: RegistryOperation,
): TransportRequest {
  const baseDefinition = callsOperationDefinition(operationId);
  const definition =
    composedOperation === undefined
      ? baseDefinition
      : {
          ...baseDefinition,
          request: {
            ...baseDefinition.request,
            inputSchema: composedOperation.request.inputSchema,
            body: composedOperation.request.body ?? baseDefinition.request.body,
          },
          response: composedOperation.response ?? baseDefinition.response,
        };
  const args = assertArguments(argumentsValue, definition.request.inputSchema);
  if (
    definition.request.body === null ||
    !Object.hasOwn(args, 'body') ||
    args['body'] === undefined
  ) {
    throw new ExecutorValidationError('calls request body is missing');
  }
  const identity = operationIdentityFromId(definition.id);
  if (identity.method !== 'POST')
    throw new ExecutorValidationError('calls operation method is not callable');
  return {
    accountId,
    method: 'POST',
    path: CALLS_PATH,
    effect: composedOperation?.metadata.risk.effect ?? callRisk.effect,
    operationId: definition.id,
    headers: {
      accept: definition.response.mediaType,
      'content-type': definition.request.body.mediaType,
    },
    body: serializeBody(args['body']),
    signal,
  };
}
export const compileCallRequest = compileCallsRequest;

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
  return executorError(ERROR_CODES.UPSTREAM_FAILURE, 'never', response.status, 'upstream-status');
}

function invalidMutationResponse(
  operationId: OperationId,
  response: BoundedHttpResponse,
  reason: string,
): ResultEnvelope {
  return errorResult(
    operationId,
    executorError(ERROR_CODES.UNKNOWN_OUTCOME, 'after-reconciliation', response.status, reason),
  );
}

function responseCalls(value: unknown): readonly Record<string, unknown>[] {
  if (!isRecord(value)) return [];
  const embedded = value['_embedded'];
  if (!isRecord(embedded) || !Array.isArray(embedded['calls'])) return [];
  return embedded['calls'].filter(isRecord);
}

function assertCallsResponseCorrelation(
  value: unknown,
  context: CallsResponseContext | undefined,
): void {
  const items = responseCalls(value);
  if (items.length === 0) throw new Error('calls response does not contain calls');
  const correlation = context === undefined ? undefined : normalizedCorrelation(context);
  const responseIds = new Set<number>();
  for (const item of items) {
    if (typeof item['id'] !== 'number' || !Number.isSafeInteger(item['id']) || item['id'] < 1) {
      throw new Error('calls response item ID is missing or invalid');
    }
    if (responseIds.has(item['id'])) throw new Error('calls response IDs are not unique');
    responseIds.add(item['id']);
  }
  if (correlation?.count !== undefined && items.length !== correlation.count) {
    throw new Error('calls response count does not match submitted batch');
  }
  if (correlation?.requestIds !== undefined) {
    if (correlation.count !== undefined && correlation.requestIds.length !== correlation.count) {
      throw new Error('calls request ID correlation is incomplete');
    }
    const expected = correlation.requestIds.filter((item): item is string => item !== undefined);
    if (new Set(expected).size !== expected.length) {
      throw new Error('calls request IDs are not unique');
    }
    const actual = items
      .map((item) => item['request_id'])
      .filter((item): item is string => typeof item === 'string');
    if (new Set(actual).size !== actual.length) {
      throw new Error('calls response request IDs are not unique');
    }
    if (
      expected.length > 0 &&
      (actual.length !== expected.length || expected.some((id) => !actual.includes(id)))
    ) {
      throw new Error('calls response request IDs do not match the submitted batch');
    }
  }
  if (correlation?.expectedAccountId !== undefined) {
    for (const item of items) {
      const accountId = item['account_id'];
      if (
        accountId !== undefined &&
        (typeof accountId !== 'number' || String(accountId) !== correlation.expectedAccountId)
      ) {
        throw new Error('calls response account does not match the bound account');
      }
    }
  }
  if (isRecord(value) && Array.isArray(value['errors']) && value['errors'].length > 0) {
    throw new Error('calls response contains errors');
  }
}

export const assertCallsResponseCorrelationForTesting = assertCallsResponseCorrelation;

function assertBoundedJsonTree(value: unknown): void {
  let nodes = 0;
  const active = new WeakSet<object>();
  const visit = (current: unknown, depth: number): void => {
    if (current === null || typeof current === 'boolean') return;
    if (typeof current === 'string') {
      if (Array.from(current).length > CALLS_MAX_TEXT_LENGTH) {
        throw new Error('call response string is too long');
      }
      return;
    }
    if (typeof current === 'number') {
      if (!Number.isFinite(current)) throw new Error('call response number is invalid');
      return;
    }
    if (typeof current !== 'object' || depth > CALLS_MAX_RESPONSE_DEPTH || active.has(current)) {
      throw new Error('call response is too deep or cyclic');
    }
    if (++nodes > MAX_RESPONSE_NODES) throw new Error('call response is too large');
    active.add(current);
    try {
      if (Array.isArray(current)) {
        if (current.length > CALLS_MAX_RESPONSE_ITEMS)
          throw new Error('call response array is too large');
        current.forEach((item) => visit(item, depth + 1));
        return;
      }
      if (
        Reflect.getPrototypeOf(current) !== Object.prototype &&
        Reflect.getPrototypeOf(current) !== null
      ) {
        throw new Error('call response object is not plain');
      }
      if (Object.keys(current).length > CALLS_MAX_OBJECT_PROPERTIES) {
        throw new Error('call response object is too large');
      }
      for (const [key, item] of Object.entries(current)) {
        if (Array.from(key).length > CALLS_MAX_TEXT_LENGTH)
          throw new Error('call response key is too long');
        visit(item, depth + 1);
      }
    } finally {
      active.delete(current);
    }
  };
  visit(value, 0);
}

export function parseCallsResponse(
  operationId: unknown,
  response: BoundedHttpResponse,
  context?: CallsResponseContext,
): ResultEnvelope {
  const owned = callsOperationDefinition(operationId);
  const error = responseError(response);
  if (error !== undefined) return errorResult(owned.id, error);
  if (response.status !== 200)
    return invalidMutationResponse(owned.id, response, 'response-status-invalid');
  if (response.body.byteLength === 0) {
    return invalidMutationResponse(owned.id, response, 'empty-mutation-response');
  }
  if (!mediaTypeMatches(response.headers.get('content-type'), JSON_MEDIA_TYPE)) {
    return invalidMutationResponse(owned.id, response, 'response-media-type-invalid');
  }
  let value: unknown;
  try {
    value = response.json();
  } catch {
    return invalidMutationResponse(owned.id, response, 'response-json-invalid');
  }
  const validator = callsResponseValidators[owned.id];
  if (validator === undefined || !validator(value).success) {
    return invalidMutationResponse(owned.id, response, 'response-schema-invalid');
  }
  try {
    assertBoundedJsonTree(value);
  } catch {
    return invalidMutationResponse(owned.id, response, 'response-schema-invalid');
  }
  try {
    assertCallsResponseCorrelation(value, context);
  } catch {
    return invalidMutationResponse(owned.id, response, 'response-correlation-invalid');
  }
  const parsed = JsonValueSchema.safeParse(value);
  if (!parsed.success) return invalidMutationResponse(owned.id, response, 'response-value-invalid');
  return successResult(owned.id, parsed.data);
}
export const parseCallResponse = parseCallsResponse;

function mutationDispatchFailure(operationId: OperationId): ResultEnvelope {
  return errorResult(
    operationId,
    executorError(
      ERROR_CODES.UNKNOWN_OUTCOME,
      'after-reconciliation',
      undefined,
      'mutation-dispatch-failure',
    ),
  );
}

export const callsMutationFieldExtractors: MutationFieldExtractors = Object.freeze({
  [callsCreateId]: collectBodyMutatedFieldPaths,
});
export const callMutationFieldExtractors = callsMutationFieldExtractors;
export const mutationFieldExtractors = callsMutationFieldExtractors;

export function createCallsWorkflowHandlers(
  transport: ExecutorTransport,
  _options?: CallsHandlerOptions,
  composedRegistry?: Registry,
): CallsWorkflowHandlers {
  const handlers: Record<string, CustomWorkflowHandler> = {};
  for (const owned of definitions) {
    handlers[owned.id] = async ({ arguments: argumentsValue, accountId, signal, observer }) => {
      const correlation = correlateCallsArguments(argumentsValue);
      const composedOperation = composedRegistry?.operations[owned.id];
      const request = compileCallsRequest(
        owned.id,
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
        const upstream = await transport.request(request, transportObserver);
        if (!dispatched) {
          dispatched = true;
          observer.onDispatch();
        }
        return {
          result: parseCallsResponse(owned.id, upstream, {
            ...correlation,
            expectedAccountId: accountId,
          }),
          dispatched,
        };
      } catch (error) {
        if (!dispatched) throw error;
        return { result: mutationDispatchFailure(owned.id), dispatched: true };
      }
    };
  }
  return Object.freeze(handlers);
}
export const createCallWorkflowHandlers = createCallsWorkflowHandlers;
export const createCallsHandlers = createCallsWorkflowHandlers;

export type CallsComposition = {
  readonly registry: Registry;
  readonly customWorkflowHandlers: CallsWorkflowHandlers;
  readonly mutationFieldExtractors: MutationFieldExtractors;
};
export type CallComposition = CallsComposition;

export function composeCalls(
  registry: Registry,
  transport: ExecutorTransport,
  options?: CallsHandlerOptions,
  overlayInput: unknown = callsOverlayProjection,
): CallsComposition {
  const composedRegistry = composeCallsRegistry(registry, overlayInput);
  return Object.freeze({
    registry: composedRegistry,
    customWorkflowHandlers: createCallsWorkflowHandlers(transport, options, composedRegistry),
    mutationFieldExtractors: callsMutationFieldExtractors,
  });
}
export const composeCall = composeCalls;
export const composeCallsOperations = composeCalls;
export const composeCallOperations = composeCalls;
