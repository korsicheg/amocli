import {
  OperationIdSchema,
  RetryPolicySchema,
  operationIdentityFromId,
  type OperationId,
  type RetryPolicy,
} from '../../../contracts/index.js';
import type { AccountId } from '../../../contracts/account.js';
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
  CURRENCIES_COLLECTION_MAX,
  currenciesGetId,
  currenciesLimitSchema,
  currenciesPageSchema,
  currenciesOverlayProjection,
} from './overlay.js';

export {
  CURRENCIES_COLLECTION_MAX,
  CURRENCIES_MAX_PAGE,
  Currencies_get,
  currenciesGetId,
  currenciesLimitSchema,
  currenciesOperationIds,
  currenciesOverlayProjection,
  currenciesPageSchema,
} from './overlay.js';

const HAL_JSON_MEDIA_TYPE = 'application/hal+json';
const MAX_CURRENCY_CODE_LENGTH = 3;
const MAX_LINK_PROPERTIES = 64;

function objectSchema(
  properties: Readonly<Record<string, JsonSchema>>,
  required: readonly string[] = [],
  additionalProperties = false,
): JsonSchema {
  return { type: 'object', properties, required, additionalProperties };
}

function arraySchema(
  item: JsonSchema,
  minItems = 0,
  maxItems = CURRENCIES_COLLECTION_MAX,
): JsonSchema {
  return { type: 'array', items: item, minItems, maxItems };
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

const halLinksSchema: JsonSchema = {
  type: 'object',
  maxProperties: MAX_LINK_PROPERTIES,
  additionalProperties: true,
};

const currencyItemSchema = objectSchema(
  { code: { type: 'string', minLength: 1, maxLength: MAX_CURRENCY_CODE_LENGTH } },
  ['code'],
  true,
);
const currencyCollectionSchema = objectSchema(
  {
    _embedded: objectSchema({ currencies: arraySchema(currencyItemSchema) }, [], true),
    _links: halLinksSchema,
    _page: { anyOf: [currenciesPageSchema, { type: 'null' }] },
  },
  [],
  true,
);

export const currencyResponseSchema = currencyCollectionSchema;
export const currenciesResponseSchema = currencyCollectionSchema;

export type CurrencyOperationDefinition = {
  readonly id: OperationId;
  readonly request: {
    readonly parameters: readonly RegistryParameter[];
    readonly body: null;
    readonly inputSchema: JsonSchema;
    readonly queryStyle: 'scalar';
  };
  readonly response: RegistryResponseProjection;
};
export type CurrenciesOperationDefinition = CurrencyOperationDefinition;
export type CurrencyResponseValidator = (value: unknown) => ValidationResult;
export type CurrencyWorkflowHandlers = Readonly<Record<string, CustomWorkflowHandler>>;
export type CurrenciesWorkflowHandlers = CurrencyWorkflowHandlers;
export type CurrencyHandlerOptions = Record<never, never>;
export type CurrenciesHandlerOptions = CurrencyHandlerOptions;

const definitions: readonly CurrencyOperationDefinition[] = [
  {
    id: currenciesGetId,
    request: {
      parameters: [
        queryParameter('limit', currenciesLimitSchema),
        queryParameter('page', currenciesPageSchema),
      ],
      body: null,
      inputSchema: objectSchema({ limit: currenciesLimitSchema, page: currenciesPageSchema }),
      queryStyle: 'scalar',
    },
    response: { mediaType: HAL_JSON_MEDIA_TYPE, schema: currencyCollectionSchema },
  },
];

function keyed<T extends { readonly id: string }>(
  items: readonly T[],
): Readonly<Record<string, T>> {
  const result: Record<string, T> = {};
  for (const item of items) result[item.id] = item;
  return Object.freeze(result);
}

export function normalizeCurrenciesOverlay(
  input: unknown = currenciesOverlayProjection,
): NormalizedOverlay {
  const normalized = normalizeOverlay(input, 't14d-currencies');
  const expected = definitions.map((definition) => definition.id).sort();
  const actual = Object.keys(normalized.operations).sort();
  if (expected.length !== actual.length || expected.some((id, index) => id !== actual[index])) {
    throw new Error('currencies overlay must contain exactly the read operation');
  }
  const operation = normalized.operations[currenciesGetId];
  if (operation?.rawBody !== false || operation.requestBodySchema !== undefined) {
    throw new Error('currencies overlay projection is invalid');
  }
  return normalized;
}

export const normalizeCurrencyOverlay = normalizeCurrenciesOverlay;

const defaultOverlay = normalizeCurrenciesOverlay();

export const currencyOperationDefinitions = keyed(definitions);
export const currenciesOperationDefinitions = currencyOperationDefinitions;
export const currencyArgumentSchemas = Object.freeze(
  Object.fromEntries(
    definitions.map((definition) => [definition.id, definition.request.inputSchema]),
  ),
) as Readonly<Record<string, JsonSchema>>;
export const currenciesArgumentSchemas = currencyArgumentSchemas;
export const currencyResponseValidators = Object.freeze(
  Object.fromEntries(
    definitions.map((definition) => [
      definition.id,
      (value: unknown) => validateJsonValue(value, definition.response.schema),
    ]),
  ),
) as Readonly<Record<string, CurrencyResponseValidator>>;
export const currenciesResponseValidators = currencyResponseValidators;

export function currencyOperationDefinition(operationId: unknown): CurrencyOperationDefinition {
  const parsed = OperationIdSchema.safeParse(operationId);
  if (!parsed.success) throw new TypeError('currency operation ID is invalid');
  const definition = currencyOperationDefinitions[parsed.data];
  if (definition === undefined)
    throw new TypeError(`currency operation is not defined: ${parsed.data}`);
  return definition;
}

export const currenciesOperationDefinition = currencyOperationDefinition;

export function composeCurrencyOperation(
  operation: RegistryOperation,
  definition: CurrencyOperationDefinition,
): RegistryOperation {
  if (operation.metadata.id !== definition.id) {
    throw new Error(`currency operation definition does not match ${definition.id}`);
  }
  const identity = operationIdentityFromId(definition.id);
  if (
    identity.product !== 'amocrm' ||
    identity.service !== 'crm' ||
    identity.method !== 'GET' ||
    operation.metadata.method !== 'GET' ||
    operation.metadata.path !== identity.path ||
    operation.metadata.family !== 'currencies' ||
    operation.metadata.risk.effect !== 'read'
  ) {
    throw new Error(`currency operation is not an owned read: ${definition.id}`);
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
      body: null,
      inputSchema: definition.request.inputSchema,
    },
    response: definition.response,
  };
}

export const composeCurrenciesOperation = composeCurrencyOperation;

export function composeCurrenciesRegistry(
  registry: Registry,
  overlayInput: unknown = currenciesOverlayProjection,
): Registry {
  const overlay = normalizeCurrenciesOverlay(overlayInput);
  const operations: Record<string, RegistryOperation> = { ...registry.operations };
  for (const definition of definitions) {
    if (overlay.operations[definition.id] === undefined) {
      throw new Error(`currency overlay operation is missing: ${definition.id}`);
    }
    const operation = operations[definition.id];
    if (operation === undefined) throw new Error(`currency operation is missing: ${definition.id}`);
    operations[definition.id] = composeCurrencyOperation(operation, definition);
  }
  return { ...registry, operations };
}

export const composeCurrencyRegistry = composeCurrenciesRegistry;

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
export const currenciesReadRetryPolicy = readRetryPolicy;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function scalarQueryValue(value: unknown, name: string): string {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  throw new TypeError(`query parameter ${name} must be scalar`);
}

export function compileCurrenciesRequest(
  operationId: unknown,
  argumentsValue: unknown,
  accountId: AccountId,
  signal: AbortSignal,
  composedOperation?: RegistryOperation,
): TransportRequest {
  const definition = currencyOperationDefinition(operationId);
  const inputSchema = composedOperation?.request.inputSchema ?? definition.request.inputSchema;
  if (!validateJsonValue(argumentsValue, inputSchema).success || !isRecord(argumentsValue)) {
    throw new TypeError('currency arguments are invalid');
  }
  const query = new URLSearchParams();
  for (const parameter of definition.request.parameters) {
    if (parameter.location !== 'query') continue;
    const value = argumentsValue[parameter.name];
    if (value !== undefined) query.append(parameter.name, scalarQueryValue(value, parameter.name));
  }
  return {
    accountId,
    method: 'GET',
    path: operationIdentityFromId(definition.id).path,
    effect: composedOperation?.metadata.risk.effect ?? 'read',
    operationId: definition.id,
    signal,
    headers: { accept: composedOperation?.response?.mediaType ?? definition.response.mediaType },
    retryPolicy: readRetryPolicy,
    ...(query.size === 0 ? {} : { query }),
  };
}

export const compileCurrencyRequest = compileCurrenciesRequest;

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
    return executorError(ERROR_CODES.TIMEOUT, 'safe', response.status, 'upstream-timeout');
  if (response.status === 429)
    return executorError(ERROR_CODES.THROTTLED, 'safe', response.status, 'upstream-throttled');
  return executorError(ERROR_CODES.UPSTREAM_FAILURE, 'never', response.status, 'upstream-status');
}

function readTransportFailure(error: unknown): NormalizedError {
  const rawStatus =
    error instanceof Error ? (error as Error & { status?: unknown }).status : undefined;
  const status =
    typeof rawStatus === 'number' && rawStatus >= 0 && rawStatus <= 599 ? rawStatus : undefined;
  const code = errorCodeFromUnknown(error);
  if (code === ERROR_CODES.UNKNOWN_OUTCOME)
    return transportResultError(
      ERROR_CODES.UPSTREAM_FAILURE,
      false,
      status,
      'read-transport-failure',
    );
  if (code !== undefined)
    return transportResultError(code, false, status, 'read-transport-failure');
  if (error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError'))
    return transportResultError(ERROR_CODES.TIMEOUT, false, status, 'read-transport-timeout');
  return transportResultError(
    ERROR_CODES.UPSTREAM_FAILURE,
    false,
    status,
    'read-transport-failure',
  );
}

export function parseCurrenciesResponse(
  operationId: unknown,
  response: BoundedHttpResponse,
): ResultEnvelope {
  const definition = currencyOperationDefinition(operationId);
  const error = responseError(response);
  if (error !== undefined) return errorResult(definition.id, error);
  if (response.body.byteLength === 0) return successResult(definition.id);
  if (!mediaTypeMatches(response.headers.get('content-type'), definition.response.mediaType)) {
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
  const validator = currencyResponseValidators[definition.id];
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
  const parsed = JsonValueSchema.safeParse(value);
  if (!parsed.success)
    return errorResult(
      definition.id,
      executorError(
        ERROR_CODES.UPSTREAM_FAILURE,
        'never',
        response.status,
        'response-value-invalid',
      ),
    );
  return successResult(definition.id, parsed.data);
}

export const parseCurrencyResponse = parseCurrenciesResponse;

export function createCurrenciesWorkflowHandlers(
  transport: ExecutorTransport,
  _options?: CurrencyHandlerOptions,
  composedRegistry?: Registry,
): CurrencyWorkflowHandlers {
  const handlers: Record<string, CustomWorkflowHandler> = {};
  for (const definition of definitions) {
    handlers[definition.id] = async ({
      arguments: argumentsValue,
      accountId,
      signal,
      observer,
    }) => {
      const composedOperation = composedRegistry?.operations[definition.id];
      const request = compileCurrenciesRequest(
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
        return { result: parseCurrenciesResponse(definition.id, response), dispatched };
      } catch (error) {
        return { result: errorResult(definition.id, readTransportFailure(error)), dispatched };
      }
    };
  }
  return Object.freeze(handlers);
}

export const createCurrencyWorkflowHandlers = createCurrenciesWorkflowHandlers;

export type CurrenciesComposition = {
  readonly registry: Registry;
  readonly customWorkflowHandlers: CurrencyWorkflowHandlers;
};
export type CurrencyComposition = CurrenciesComposition;

export function composeCurrencies(
  registry: Registry,
  transport: ExecutorTransport,
  options?: CurrencyHandlerOptions,
  overlayInput: unknown = currenciesOverlayProjection,
): CurrenciesComposition {
  const composedRegistry = composeCurrenciesRegistry(registry, overlayInput);
  return Object.freeze({
    registry: composedRegistry,
    customWorkflowHandlers: createCurrenciesWorkflowHandlers(transport, options, composedRegistry),
  });
}

export const composeCurrency = composeCurrencies;
export const composeCurrencyOperations = composeCurrencies;
export const currenciesNormalizedOverlay = defaultOverlay;
