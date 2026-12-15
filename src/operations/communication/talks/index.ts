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
  TALKS_MAX_OBJECT_PROPERTIES,
  TALKS_MAX_RESPONSE_DEPTH,
  TALKS_MAX_RESPONSE_ITEMS,
  TALKS_MAX_TEXT_LENGTH,
  talkEmptyResponseSchema,
  talksCloseBodySchema,
  talksCloseId,
  talksGetByIdId,
  talksOverlayProjection,
  talksResponseSchema,
} from './overlay.js';

export {
  TALKS_MAX_LINK_PROPERTIES,
  TALKS_MAX_OBJECT_PROPERTIES,
  TALKS_MAX_RESPONSE_DEPTH,
  TALKS_MAX_RESPONSE_ITEMS,
  TALKS_MAX_TEXT_LENGTH,
  Talks_close,
  Talks_getById,
  talkCloseId,
  talkEmptyResponseSchema,
  talkGetByIdId,
  talkOperationIds,
  talksCloseBodySchema,
  talksCloseId,
  talksGetByIdId,
  talksOperationIds,
  talksOverlay,
  talksOverlayOperations,
  talksOverlayProjection,
  talksResponseSchema,
  talkOverlay,
  talkOverlayOperations,
  talkOverlayProjection,
  talkResponseSchema,
} from './overlay.js';
export * from './overlay.js';

const MAX_SAFE_ID = Number.MAX_SAFE_INTEGER;
const JSON_MEDIA_TYPE = 'application/json';
const MAX_RESPONSE_NODES = 20_000;

export const talksAvailability = Object.freeze({
  Talks_getById: 'documented',
  Talks_close: 'documented',
} as const);
export const talkAvailability = talksAvailability;

export type TalksOperationDefinition = {
  readonly id: OperationId;
  readonly request: {
    readonly parameters: readonly RegistryParameter[];
    readonly body: RegistryRequestBody | null;
    readonly inputSchema: JsonSchema;
  };
  readonly response: RegistryResponseProjection;
  readonly risk: RiskClassification;
};
export type TalkOperationDefinition = TalksOperationDefinition;
export type TalksResponseValidator = (value: unknown) => ValidationResult;
export type TalkResponseValidator = TalksResponseValidator;
export type TalksWorkflowHandlers = Readonly<Record<string, CustomWorkflowHandler>>;
export type TalkWorkflowHandlers = TalksWorkflowHandlers;
export type TalksHandlerOptions = Record<never, never>;
export type TalkHandlerOptions = TalksHandlerOptions;

const positiveIdSchema: JsonSchema = {
  type: 'integer',
  format: 'int64',
  minimum: 1,
  maximum: MAX_SAFE_ID,
};
function objectSchema(
  properties: Readonly<Record<string, JsonSchema>>,
  required: readonly string[] = [],
  additionalProperties: JsonSchema = false,
  maxProperties = TALKS_MAX_OBJECT_PROPERTIES,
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

function jsonBody(schema: JsonSchema): RegistryRequestBody {
  return {
    required: true,
    mediaType: JSON_MEDIA_TYPE,
    schema,
    rawBodyUnwrapped: false,
  };
}

const readRisk: RiskClassification = {
  effect: 'read',
  level: 'low',
  reversible: true,
  blastRadius: 'single',
  externalEffect: 'none',
  confirmation: 'never',
};
const closeRisk: RiskClassification = {
  effect: 'create-or-action',
  level: 'high',
  reversible: false,
  blastRadius: 'external',
  externalEffect: 'may-contact-recipient',
  confirmation: 'always',
};
const generatedCloseRisk: RiskClassification = {
  effect: 'create-or-action',
  level: 'medium',
  reversible: true,
  blastRadius: 'single',
  externalEffect: 'internal-crm-change',
  confirmation: 'conditional',
};

const definitions: readonly TalksOperationDefinition[] = [
  {
    id: talksGetByIdId,
    request: {
      parameters: [pathParameter('id', positiveIdSchema)],
      body: null,
      inputSchema: objectSchema({ id: positiveIdSchema }, ['id']),
    },
    response: { mediaType: JSON_MEDIA_TYPE, schema: talksResponseSchema },
    risk: readRisk,
  },
  {
    id: talksCloseId,
    request: {
      parameters: [pathParameter('id', positiveIdSchema)],
      body: jsonBody(talksCloseBodySchema),
      inputSchema: objectSchema({ body: talksCloseBodySchema, id: positiveIdSchema }, [
        'body',
        'id',
      ]),
    },
    response: { mediaType: JSON_MEDIA_TYPE, schema: talkEmptyResponseSchema },
    risk: closeRisk,
  },
];

function keyed<T extends { readonly id: string }>(
  items: readonly T[],
): Readonly<Record<string, T>> {
  const result: Record<string, T> = {};
  for (const item of items) result[item.id] = item;
  return Object.freeze(result);
}

export const talksOperationDefinitions = keyed(definitions);
export const talkOperationDefinitions = talksOperationDefinitions;
export const talksReadOperationDefinitions = keyed([definitions[0]!]);
export const talksMutationOperationDefinitions = keyed([definitions[1]!]);
export const talkReadOperationDefinitions = talksReadOperationDefinitions;
export const talkMutationOperationDefinitions = talksMutationOperationDefinitions;
export const talksArgumentSchemas = Object.freeze(
  Object.fromEntries(
    definitions.map((definition) => [definition.id, definition.request.inputSchema]),
  ),
) as Readonly<Record<string, JsonSchema>>;
export const talkArgumentSchemas = talksArgumentSchemas;
export const talksResponseValidators = Object.freeze(
  Object.fromEntries(
    definitions.map((definition) => [
      definition.id,
      (value: unknown) => validateJsonValue(value, definition.response.schema),
    ]),
  ),
) as Readonly<Record<string, TalksResponseValidator>>;
export const talkResponseValidators = talksResponseValidators;

export function talksOperationDefinition(operationId: unknown): TalksOperationDefinition {
  const parsed = OperationIdSchema.safeParse(operationId);
  if (!parsed.success) throw new TypeError('talks operation ID is invalid');
  const definition = talksOperationDefinitions[parsed.data];
  if (definition === undefined)
    throw new TypeError(`talks operation is not defined: ${parsed.data}`);
  return definition;
}
export const talkOperationDefinition = talksOperationDefinition;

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

export function composeTalksOperation(
  operation: RegistryOperation,
  definition: TalksOperationDefinition,
): RegistryOperation {
  if (operation.metadata.id !== definition.id) {
    throw new Error(`talks operation definition does not match ${definition.id}`);
  }
  const identity = operationIdentityFromId(definition.id);
  if (
    !operation.dispatchable ||
    identity.product !== 'amocrm' ||
    identity.service !== 'crm' ||
    operation.metadata.product !== 'amocrm' ||
    operation.metadata.service !== 'crm' ||
    operation.metadata.family !== 'talks' ||
    operation.metadata.method !== identity.method ||
    operation.metadata.path !== identity.path ||
    operation.metadata.scope !== 'included' ||
    operation.metadata.availability !== 'documented' ||
    (definition.id === talksCloseId
      ? !sameRisk(operation.metadata.risk, closeRisk) &&
        !sameRisk(operation.metadata.risk, generatedCloseRisk)
      : !sameRisk(operation.metadata.risk, definition.risk))
  ) {
    throw new Error(`talks operation risk or path is not owned: ${definition.id}`);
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
export const composeTalkOperation = composeTalksOperation;

function definitionsForOverlay(overlay: NormalizedOverlay): readonly TalksOperationDefinition[] {
  const actual = Object.keys(overlay.operations).sort();
  const expected = definitions.map((definition) => definition.id).sort();
  if (actual.length !== expected.length || actual.some((id, index) => id !== expected[index])) {
    throw new Error('talks overlay must contain exactly the operations');
  }
  for (const definition of definitions) {
    const correction = overlay.operations[definition.id];
    if (correction?.rawBody !== false) {
      throw new Error(`talks overlay RAW_BODY projection is invalid: ${definition.id}`);
    }
    if (definition.request.body === null) {
      if (correction.requestBodySchema !== undefined) {
        throw new Error(`talks read overlay cannot contain a body: ${definition.id}`);
      }
    } else if (correction.requestBodySchema === undefined) {
      throw new Error(`talks close overlay body is missing: ${definition.id}`);
    } else if (
      stableStringify(correction.requestBodySchema) !== stableStringify(talksCloseBodySchema)
    ) {
      throw new Error(
        `talks close overlay body schema is not the pinned bounded schema: ${definition.id}`,
      );
    }
  }
  return definitions.map((definition) => {
    const correction = overlay.operations[definition.id];
    if (correction?.requestBodySchema === undefined || definition.request.body === null) {
      return definition;
    }
    return {
      ...definition,
      request: {
        ...definition.request,
        body: { ...definition.request.body, schema: correction.requestBodySchema },
        inputSchema: objectSchema({ body: correction.requestBodySchema, id: positiveIdSchema }, [
          'body',
          'id',
        ]),
      },
    };
  });
}

export function normalizeTalksOverlay(input: unknown = talksOverlayProjection): NormalizedOverlay {
  const normalized = normalizeOverlay(input, 't20b-talks');
  definitionsForOverlay(normalized);
  return normalized;
}
export const normalizeTalkOverlay = normalizeTalksOverlay;

export function composeTalksRegistry(
  registry: Registry,
  overlayInput: unknown = talksOverlayProjection,
): Registry {
  const overlay = normalizeTalksOverlay(overlayInput);
  const operations: Record<string, RegistryOperation> = { ...registry.operations };
  for (const definition of definitionsForOverlay(overlay)) {
    const operation = operations[definition.id];
    if (operation === undefined) throw new Error(`talks operation is missing: ${definition.id}`);
    operations[definition.id] = composeTalksOperation(operation, definition);
  }
  return { ...registry, operations };
}
export const composeTalkRegistry = composeTalksRegistry;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function assertArguments(value: unknown, schema: JsonSchema): Record<string, unknown> {
  if (!isRecord(value) || !validateJsonValue(value, schema).success) {
    throw new ExecutorValidationError('talks arguments are invalid');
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
    throw new ExecutorValidationError(`talks ${name} must be a positive safe integer`);
  }
  return value;
}

function compilePath(definition: TalksOperationDefinition, args: Record<string, unknown>): string {
  let path = operationIdentityFromId(definition.id).path;
  const id = assertPositiveId(args['id'], 'id');
  path = path.replaceAll('{id}', encodeURIComponent(String(id)));
  if (path.includes('{') || path.includes('}')) {
    throw new ExecutorValidationError('talks operation path is unresolved');
  }
  return path;
}

function serializeBody(value: unknown): string {
  try {
    const serialized = JSON.stringify(value);
    if (serialized === undefined) throw new Error('undefined');
    return serialized;
  } catch {
    throw new ExecutorValidationError('talks request body cannot be serialized');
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
export const talksReadRetryPolicy = readRetryPolicy;
export const talkReadRetryPolicy = readRetryPolicy;

export function compileTalksRequest(
  operationId: unknown,
  argumentsValue: unknown,
  accountId: AccountId,
  signal: AbortSignal,
  composedOperation?: RegistryOperation,
): TransportRequest {
  const baseDefinition = talksOperationDefinition(operationId);
  const definition =
    composedOperation === undefined
      ? baseDefinition
      : {
          ...baseDefinition,
          request: {
            ...baseDefinition.request,
            inputSchema: composedOperation.request.inputSchema,
            body: composedOperation.request.body,
          },
          response: composedOperation.response ?? baseDefinition.response,
        };
  const args = assertArguments(argumentsValue, definition.request.inputSchema);
  const identity = operationIdentityFromId(definition.id);
  const requestBody = definition.request.body;
  let body: string | undefined;
  if (requestBody !== null) {
    if (!Object.hasOwn(args, 'body') || args['body'] === undefined) {
      throw new ExecutorValidationError('talks request body is missing');
    }
    body = serializeBody(args['body']);
  }
  if (identity.method !== 'GET' && identity.method !== 'POST') {
    throw new ExecutorValidationError('talks operation method is not callable');
  }
  return {
    accountId,
    method: identity.method,
    path: compilePath(definition, args),
    effect: composedOperation?.metadata.risk.effect ?? definition.risk.effect,
    operationId: definition.id,
    headers: {
      accept: definition.response.mediaType,
      ...(body === undefined ? {} : { 'content-type': requestBody?.mediaType ?? JSON_MEDIA_TYPE }),
    },
    ...(body === undefined ? {} : { body }),
    ...(identity.method === 'GET' ? { retryPolicy: readRetryPolicy } : {}),
    signal,
  };
}
export const compileTalkRequest = compileTalksRequest;

function jsonMediaType(mediaType: string | null | undefined): boolean {
  if (mediaType === null || mediaType === undefined) return false;
  const value = mediaType.toLowerCase().split(';', 1)[0] ?? '';
  return value === JSON_MEDIA_TYPE || value.endsWith('+json');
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
  if (!read && response.status >= 500 && response.status <= 599) {
    return executorError(
      ERROR_CODES.UNKNOWN_OUTCOME,
      'after-reconciliation',
      response.status,
      'upstream-status',
    );
  }
  if (!read && response.status >= 300 && response.status <= 399) {
    return executorError(
      ERROR_CODES.UNKNOWN_OUTCOME,
      'after-reconciliation',
      response.status,
      'upstream-status',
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

export type TalkResponseContext = {
  readonly expectedTalkId?: number;
  readonly expectedAccountId?: AccountId;
};
export type TalkResponseCorrelation = TalkResponseContext | number;

function normalizedTalkResponseContext(context: TalkResponseCorrelation): TalkResponseContext {
  return typeof context === 'number' ? { expectedTalkId: context } : context;
}

function assertTalkCorrelation(value: unknown, context: TalkResponseContext): void {
  if (!isRecord(value)) throw new Error('talk response is not an object');
  if (context.expectedTalkId !== undefined && value['talk_id'] !== context.expectedTalkId) {
    throw new Error('talk response ID does not match the requested talk');
  }
  if (
    context.expectedAccountId !== undefined &&
    value['account_id'] !== undefined &&
    (typeof value['account_id'] !== 'number' ||
      String(value['account_id']) !== context.expectedAccountId)
  ) {
    throw new Error('talk response account does not match the bound account');
  }
}

function assertBoundedJsonTree(value: unknown): void {
  let nodes = 0;
  const active = new WeakSet<object>();
  const visit = (current: unknown, depth: number): void => {
    if (current === null || typeof current === 'boolean') return;
    if (typeof current === 'string') {
      if (Array.from(current).length > TALKS_MAX_TEXT_LENGTH) {
        throw new Error('talk value string is too long');
      }
      return;
    }
    if (typeof current === 'number') {
      if (!Number.isFinite(current)) throw new Error('talk value number is invalid');
      return;
    }
    if (typeof current !== 'object' || depth > TALKS_MAX_RESPONSE_DEPTH || active.has(current)) {
      throw new Error('talk value is too deep or cyclic');
    }
    if (++nodes > MAX_RESPONSE_NODES) throw new Error('talk value is too large');
    active.add(current);
    try {
      if (Array.isArray(current)) {
        if (current.length > TALKS_MAX_RESPONSE_ITEMS) throw new Error('talk array is too large');
        current.forEach((item) => visit(item, depth + 1));
        return;
      }
      if (
        Reflect.getPrototypeOf(current) !== Object.prototype &&
        Reflect.getPrototypeOf(current) !== null
      ) {
        throw new Error('talk object is not plain');
      }
      if (Object.keys(current).length > TALKS_MAX_OBJECT_PROPERTIES) {
        throw new Error('talk object is too large');
      }
      for (const [key, item] of Object.entries(current)) {
        if (Array.from(key).length > TALKS_MAX_TEXT_LENGTH) throw new Error('talk key is too long');
        visit(item, depth + 1);
      }
    } finally {
      active.delete(current);
    }
  };
  visit(value, 0);
}

export function parseTalksResponse(
  operationId: unknown,
  response: BoundedHttpResponse,
  context: TalkResponseCorrelation = {},
): ResultEnvelope {
  const definition = talksOperationDefinition(operationId);
  const responseContext = normalizedTalkResponseContext(context);
  const identity = operationIdentityFromId(definition.id);
  const mutation = identity.method !== 'GET';
  const error = responseError(response, !mutation);
  if (error !== undefined) return errorResult(definition.id, error);
  if (response.status !== 200) {
    return invalidResponse(definition.id, response, mutation, 'response-status-invalid');
  }
  if (response.body.byteLength === 0) {
    return invalidResponse(
      definition.id,
      response,
      mutation,
      mutation ? 'empty-mutation-response' : 'empty-read-response',
    );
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
  const validator = talksResponseValidators[definition.id];
  if (validator === undefined || !validator(value).success) {
    return invalidResponse(definition.id, response, mutation, 'response-schema-invalid');
  }
  try {
    assertBoundedJsonTree(value);
  } catch {
    return invalidResponse(definition.id, response, mutation, 'response-schema-invalid');
  }
  if (!mutation) {
    try {
      assertTalkCorrelation(value, responseContext);
    } catch {
      return invalidResponse(definition.id, response, mutation, 'response-correlation-invalid');
    }
  }
  const parsed = JsonValueSchema.safeParse(value);
  if (!parsed.success)
    return invalidResponse(definition.id, response, mutation, 'response-value-invalid');
  return successResult(definition.id, parsed.data);
}
export const parseTalkResponse = parseTalksResponse;

function readTransportFailure(error: unknown): NormalizedError {
  const rawStatus =
    error instanceof Error ? (error as Error & { status?: unknown }).status : undefined;
  const status =
    typeof rawStatus === 'number' && rawStatus >= 0 && rawStatus <= 599 ? rawStatus : undefined;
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

export const talksMutationFieldExtractors: MutationFieldExtractors = Object.freeze({
  [talksCloseId]: collectBodyMutatedFieldPaths,
});
export const talkMutationFieldExtractors = talksMutationFieldExtractors;
export const mutationFieldExtractors = talksMutationFieldExtractors;

export function createTalksWorkflowHandlers(
  transport: ExecutorTransport,
  _options?: TalksHandlerOptions,
  composedRegistry?: Registry,
): TalksWorkflowHandlers {
  const handlers: Record<string, CustomWorkflowHandler> = {};
  for (const definition of definitions) {
    handlers[definition.id] = async ({
      arguments: argumentsValue,
      accountId,
      signal,
      observer,
    }) => {
      const composedOperation = composedRegistry?.operations[definition.id];
      const requestedTalkId =
        definition.id === talksGetByIdId
          ? assertPositiveId(
              assertArguments(
                argumentsValue,
                composedOperation?.request.inputSchema ?? definition.request.inputSchema,
              )['id'],
              'id',
            )
          : undefined;
      const request = compileTalksRequest(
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
        const upstream = await transport.request(request, transportObserver);
        if (!dispatched) {
          dispatched = true;
          observer.onDispatch();
        }
        const context: TalkResponseContext =
          requestedTalkId === undefined
            ? {}
            : { expectedTalkId: requestedTalkId, expectedAccountId: accountId };
        return {
          result: parseTalksResponse(definition.id, upstream, context),
          dispatched,
        };
      } catch (error) {
        if (definition.id === talksGetByIdId) {
          return { result: errorResult(definition.id, readTransportFailure(error)), dispatched };
        }
        if (!dispatched) throw error;
        return { result: mutationDispatchFailure(definition.id), dispatched: true };
      }
    };
  }
  return Object.freeze(handlers);
}
export const createTalkWorkflowHandlers = createTalksWorkflowHandlers;

export type TalksComposition = {
  readonly registry: Registry;
  readonly customWorkflowHandlers: TalksWorkflowHandlers;
  readonly mutationFieldExtractors: MutationFieldExtractors;
};
export type TalkComposition = TalksComposition;

export function composeTalks(
  registry: Registry,
  transport: ExecutorTransport,
  options?: TalksHandlerOptions,
  overlayInput: unknown = talksOverlayProjection,
): TalksComposition {
  const composedRegistry = composeTalksRegistry(registry, overlayInput);
  return Object.freeze({
    registry: composedRegistry,
    customWorkflowHandlers: createTalksWorkflowHandlers(transport, options, composedRegistry),
    mutationFieldExtractors: talksMutationFieldExtractors,
  });
}
export const composeTalk = composeTalks;
export const composeTalksOperations = composeTalks;
export const composeTalkOperations = composeTalks;
