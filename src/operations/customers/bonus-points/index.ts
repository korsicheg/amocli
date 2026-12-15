import {
  OperationIdSchema,
  operationIdentityFromId,
  type OperationId,
} from '../../../contracts/operation.js';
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
import {
  collectBodyMutatedFieldPaths,
  normalizeMutatedFieldPaths,
} from '../../../executor/mutated-fields.js';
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
import {
  CUSTOMER_BONUS_POINTS_PATH,
  customerBonusPointsAmountSchema,
  customerBonusPointsChangeId,
  customerBonusPointsOverlayProjection,
} from './overlay.js';

export {
  CUSTOMER_BONUS_POINTS_CHANGE_PATH,
  CUSTOMER_BONUS_POINTS_PATH,
  CustomerBonusPoints_change,
  bonusPointsAmountSchema,
  bonusPointsBodySchema,
  bonusPointsChangeId,
  bonusPointsChangeOperationId,
  bonusPointsOperationIds,
  bonusPointsRequestBodySchema,
  bonusPointsOverlay,
  bonusPointsOverlayOperations,
  bonusPointsOverlayProjection,
  customerBonusPointsAmountSchema,
  customerBonusPointsBodySchema,
  customerBonusPointsChange,
  customerBonusPointsChangeAmountSchema,
  customerBonusPointsChangeBodySchema,
  customerBonusPointsChangeRequestBodySchema,
  customerBonusPointsChangeId,
  customerBonusPointsChangeOperationId,
  customerBonusPointsChangeOverlay,
  customerBonusPointsChangeOverlayOperations,
  customerBonusPointsChangeOverlayProjection,
  customerBonusPointsId,
  customerBonusPointsOperationId,
  customerBonusPointsEarnSchema,
  customerBonusPointsOperationIds,
  customerBonusPointsOverlay,
  customerBonusPointsOverlayOperations,
  customerBonusPointsOverlayProjection,
  customerBonusPointsRedeemSchema,
  customerBonusPointsRequestBodySchema,
} from './overlay.js';

const MAX_SAFE_ID = Number.MAX_SAFE_INTEGER;
const JSON_MEDIA_TYPE = 'application/json';
const HAL_JSON_MEDIA_TYPE = 'application/hal+json';

export type CustomerBonusPointsOperationDefinition = {
  readonly id: OperationId;
  readonly request: {
    readonly parameters: readonly RegistryParameter[];
    readonly body: RegistryRequestBody;
    readonly inputSchema: JsonSchema;
  };
  readonly response: RegistryResponseProjection;
};
export type CustomerBonusPointsChangeOperationDefinition = CustomerBonusPointsOperationDefinition;
export type BonusPointsOperationDefinition = CustomerBonusPointsOperationDefinition;

export type CustomerBonusPointsResponseValidator = (value: unknown) => ValidationResult;
export type CustomerBonusPointsChangeResponseValidator = CustomerBonusPointsResponseValidator;
export type BonusPointsResponseValidator = CustomerBonusPointsResponseValidator;
export type CustomerBonusPointsWorkflowHandlers = Readonly<Record<string, CustomWorkflowHandler>>;
export type CustomerBonusPointsChangeWorkflowHandlers = CustomerBonusPointsWorkflowHandlers;
export type BonusPointsWorkflowHandlers = CustomerBonusPointsWorkflowHandlers;
export type CustomerBonusPointsHandlerOptions = Record<never, never>;
export type CustomerBonusPointsChangeHandlerOptions = CustomerBonusPointsHandlerOptions;
export type BonusPointsHandlerOptions = CustomerBonusPointsHandlerOptions;

const positiveCustomerIdSchema: JsonSchema = {
  type: 'integer',
  format: 'int64',
  minimum: 1,
  maximum: MAX_SAFE_ID,
};

const bonusPointsResponseSchemaDefinition: JsonSchema = {
  type: 'object',
  properties: { bonus_points: customerBonusPointsAmountSchema },
  required: ['bonus_points'],
  additionalProperties: true,
};

export const customerBonusPointsResponseSchema = bonusPointsResponseSchemaDefinition;
export const customerBonusPointsChangeResponseSchema = bonusPointsResponseSchemaDefinition;
export const bonusPointsResponseSchema = bonusPointsResponseSchemaDefinition;

function objectSchema(
  properties: Readonly<Record<string, JsonSchema>>,
  required: readonly string[] = [],
): JsonSchema {
  return { type: 'object', properties, required, additionalProperties: false };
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
    schema: positiveCustomerIdSchema,
  };
}

const responseProjection: RegistryResponseProjection = {
  mediaType: HAL_JSON_MEDIA_TYPE,
  schema: bonusPointsResponseSchemaDefinition,
};
export const customerBonusPointsResponseProjection = responseProjection;
export const customerBonusPointsChangeResponseProjection = responseProjection;
export const bonusPointsResponseProjection = responseProjection;

function inputSchema(bodySchema: JsonSchema): JsonSchema {
  return objectSchema(
    {
      body: bodySchema,
      customer_id: positiveCustomerIdSchema,
    },
    ['body', 'customer_id'],
  );
}

function definitionsForOverlay(
  overlay: NormalizedOverlay,
): readonly CustomerBonusPointsOperationDefinition[] {
  const operation = overlay.operations[customerBonusPointsChangeId];
  if (
    Object.keys(overlay.operations).length !== 1 ||
    operation === undefined ||
    operation.rawBody !== false ||
    operation.requestBodySchema === undefined
  ) {
    throw new Error('customer bonus points overlay must contain exactly the operation');
  }
  return [
    {
      id: customerBonusPointsChangeId,
      request: {
        parameters: [pathParameter('customer_id')],
        body: jsonBody(operation.requestBodySchema),
        inputSchema: inputSchema(operation.requestBodySchema),
      },
      response: responseProjection,
    },
  ];
}

const defaultOverlay = normalizeOverlay(
  customerBonusPointsOverlayProjection,
  't16e-customers-bonus-points',
);
const definitions = definitionsForOverlay(defaultOverlay);

function keyed<T extends { readonly id: string }>(
  items: readonly T[],
): Readonly<Record<string, T>> {
  const result: Record<string, T> = {};
  for (const item of items) result[item.id] = item;
  return Object.freeze(result);
}

export const customerBonusPointsOperationDefinitions = keyed(definitions);
export const customerBonusPointsChangeOperationDefinitions =
  customerBonusPointsOperationDefinitions;
export const bonusPointsOperationDefinitions = customerBonusPointsOperationDefinitions;

export const customerBonusPointsArgumentSchemas = Object.freeze(
  Object.fromEntries(
    definitions.map((definition) => [definition.id, definition.request.inputSchema]),
  ),
) as Readonly<Record<string, JsonSchema>>;
export const customerBonusPointsChangeArgumentSchemas = customerBonusPointsArgumentSchemas;
export const bonusPointsArgumentSchemas = customerBonusPointsArgumentSchemas;

export const customerBonusPointsResponseValidators = Object.freeze(
  Object.fromEntries(
    definitions.map((definition) => [
      definition.id,
      (value: unknown) => validateJsonValue(value, definition.response.schema),
    ]),
  ),
) as Readonly<Record<string, CustomerBonusPointsResponseValidator>>;
export const customerBonusPointsChangeResponseValidators = customerBonusPointsResponseValidators;
export const bonusPointsResponseValidators = customerBonusPointsResponseValidators;

export function customerBonusPointsOperationDefinition(
  operationId: unknown,
): CustomerBonusPointsOperationDefinition {
  const parsed = OperationIdSchema.safeParse(operationId);
  if (!parsed.success) throw new TypeError('customer bonus points operation ID is invalid');
  const definition = customerBonusPointsOperationDefinitions[parsed.data];
  if (definition === undefined) {
    throw new TypeError(`customer bonus points operation is not defined: ${parsed.data}`);
  }
  return definition;
}

export const customerBonusPointsChangeOperationDefinition = customerBonusPointsOperationDefinition;
export const bonusPointsOperationDefinition = customerBonusPointsOperationDefinition;

function definitionPath(definition: CustomerBonusPointsOperationDefinition): string {
  return operationIdentityFromId(definition.id).path;
}

export function normalizeCustomerBonusPointsOverlay(
  input: unknown = customerBonusPointsOverlayProjection,
): NormalizedOverlay {
  const normalized = normalizeOverlay(input, 't16e-customers-bonus-points');
  definitionsForOverlay(normalized);
  return normalized;
}

export const normalizeCustomerBonusPointsChangeOverlay = normalizeCustomerBonusPointsOverlay;
export const normalizeBonusPointsOverlay = normalizeCustomerBonusPointsOverlay;

export function composeCustomerBonusPointsOperation(
  operation: RegistryOperation,
  definition: CustomerBonusPointsOperationDefinition,
): RegistryOperation {
  if (operation.metadata.id !== definition.id) {
    throw new Error(
      `customer bonus points operation definition does not match ${operation.metadata.id}`,
    );
  }
  const identity = operationIdentityFromId(definition.id);
  const risk = operation.metadata.risk;
  if (
    !operation.dispatchable ||
    identity.product !== 'amocrm' ||
    identity.service !== 'crm' ||
    identity.method !== 'POST' ||
    operation.metadata.family !== 'customers' ||
    operation.metadata.method !== 'POST' ||
    operation.metadata.path !== definitionPath(definition) ||
    operation.metadata.scope !== 'included' ||
    operation.metadata.availability !== 'feature-gated' ||
    risk.effect !== 'create-or-action' ||
    risk.level !== 'high' ||
    risk.blastRadius !== 'customer' ||
    risk.externalEffect !== 'financial-record-change' ||
    risk.confirmation !== 'always' ||
    risk.reversible !== false
  ) {
    throw new Error(
      `customer bonus points operation is not an owned feature-gated financial mutation: ${definition.id}`,
    );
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
      body: definition.request.body,
      inputSchema: definition.request.inputSchema,
    },
    response: definition.response,
  };
}

export const composeCustomerBonusPointsChangeOperation = composeCustomerBonusPointsOperation;
export const composeBonusPointsOperation = composeCustomerBonusPointsOperation;

export function composeCustomerBonusPointsRegistry(
  registry: Registry,
  overlayInput: unknown = customerBonusPointsOverlayProjection,
): Registry {
  const overlay = normalizeCustomerBonusPointsOverlay(overlayInput);
  const operations: Record<string, RegistryOperation> = { ...registry.operations };
  for (const definition of definitionsForOverlay(overlay)) {
    const operation = operations[definition.id];
    if (operation === undefined) {
      throw new Error(`customer bonus points operation is missing: ${definition.id}`);
    }
    operations[definition.id] = composeCustomerBonusPointsOperation(operation, definition);
  }
  return { ...registry, operations };
}

export const composeCustomerBonusPointsChangeRegistry = composeCustomerBonusPointsRegistry;
export const composeBonusPointsRegistry = composeCustomerBonusPointsRegistry;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function assertArguments(argumentsValue: unknown, schema: JsonSchema): Record<string, unknown> {
  if (!validateJsonValue(argumentsValue, schema).success || !isRecord(argumentsValue)) {
    throw new TypeError('customer bonus points arguments are invalid');
  }
  return argumentsValue;
}

function assertSafeCustomerId(value: unknown): number {
  if (
    typeof value !== 'number' ||
    !Number.isSafeInteger(value) ||
    value < 1 ||
    value > MAX_SAFE_ID
  ) {
    throw new TypeError('customer bonus points customer_id must be a positive safe integer');
  }
  return value;
}

function compilePath(
  definition: CustomerBonusPointsOperationDefinition,
  args: Record<string, unknown>,
): string {
  let path = definitionPath(definition);
  for (const parameter of definition.request.parameters) {
    if (parameter.location !== 'path') continue;
    if (!Object.hasOwn(args, parameter.name) || args[parameter.name] === undefined) {
      throw new TypeError(`customer bonus points path parameter ${parameter.name} is missing`);
    }
    path = path.replaceAll(
      `{${parameter.name}}`,
      encodeURIComponent(String(assertSafeCustomerId(args[parameter.name]))),
    );
  }
  if (path.includes('{') || path.includes('}')) {
    throw new TypeError('customer bonus points path is unresolved');
  }
  return path;
}

function serializeBody(value: unknown): string {
  try {
    const serialized = JSON.stringify(value);
    if (serialized === undefined) throw new Error('undefined');
    return serialized;
  } catch {
    throw new TypeError('customer bonus points request body cannot be serialized');
  }
}

export function compileCustomerBonusPointsRequest(
  operationId: unknown,
  argumentsValue: unknown,
  accountId: AccountId,
  signal: AbortSignal,
  composedOperation?: RegistryOperation,
): TransportRequest {
  const baseDefinition = customerBonusPointsOperationDefinition(operationId);
  const input = composedOperation?.request.inputSchema ?? baseDefinition.request.inputSchema;
  const requestBody = composedOperation?.request.body ?? baseDefinition.request.body;
  if (requestBody === null) {
    throw new TypeError('customer bonus points request body is missing');
  }
  const args = assertArguments(argumentsValue, input);
  const identity = operationIdentityFromId(baseDefinition.id);
  if (identity.method !== 'POST' || identity.path !== CUSTOMER_BONUS_POINTS_PATH) {
    throw new TypeError('customer bonus points operation method or path is not callable');
  }
  return {
    accountId,
    method: 'POST',
    path: compilePath(baseDefinition, args),
    effect: composedOperation?.metadata.risk.effect ?? 'create-or-action',
    operationId: baseDefinition.id,
    headers: {
      accept: composedOperation?.response?.mediaType ?? responseProjection.mediaType,
      'content-type': requestBody.mediaType,
    },
    body: serializeBody(args['body']),
    signal,
  };
}

export const compileCustomerBonusPointsChangeRequest = compileCustomerBonusPointsRequest;
export const compileBonusPointsRequest = compileCustomerBonusPointsRequest;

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
  if (response.status === 401) {
    return executorError(
      ERROR_CODES.AUTHENTICATION_ERROR,
      'never',
      response.status,
      'upstream-authentication',
    );
  }
  if (response.status === 402 || response.status === 403) {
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
      'after-reconciliation',
      response.status,
      'upstream-timeout',
    );
  }
  if (response.status === 429) {
    return executorError(ERROR_CODES.THROTTLED, 'never', response.status, 'upstream-throttled');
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

export function parseCustomerBonusPointsResponse(
  operationId: unknown,
  response: BoundedHttpResponse,
): ResultEnvelope {
  const definition = customerBonusPointsOperationDefinition(operationId);
  const error = responseError(response);
  if (error !== undefined) return errorResult(definition.id, error);
  if (response.body.byteLength === 0) {
    return invalidMutationResponse(definition.id, response, 'response-schema-invalid');
  }
  if (!mediaTypeMatches(response.headers.get('content-type'), definition.response.mediaType)) {
    return invalidMutationResponse(definition.id, response, 'response-media-type-invalid');
  }
  let value: unknown;
  try {
    value = response.json();
  } catch {
    return invalidMutationResponse(definition.id, response, 'response-json-invalid');
  }
  const validator = customerBonusPointsResponseValidators[definition.id];
  if (validator === undefined || !validator(value).success) {
    return invalidMutationResponse(definition.id, response, 'response-schema-invalid');
  }
  const parsed = JsonValueSchema.safeParse(value);
  if (!parsed.success) {
    return invalidMutationResponse(definition.id, response, 'response-value-invalid');
  }
  return successResult(definition.id, parsed.data);
}

export const parseCustomerBonusPointsChangeResponse = parseCustomerBonusPointsResponse;
export const parseBonusPointsResponse = parseCustomerBonusPointsResponse;

function transportMutationFailure(error: unknown): NormalizedError {
  const rawStatus =
    error instanceof Error ? (error as Error & { status?: unknown }).status : undefined;
  const status =
    typeof rawStatus === 'number' && rawStatus >= 0 && rawStatus <= 599 ? rawStatus : undefined;
  if (status === 402 || status === 403) {
    return transportResultError(
      ERROR_CODES.FEATURE_UNAVAILABLE,
      false,
      status,
      'upstream-feature-unavailable',
    );
  }
  const code = errorCodeFromUnknown(error);
  if (code === ERROR_CODES.FEATURE_UNAVAILABLE) {
    return transportResultError(code, false, status, 'upstream-feature-unavailable');
  }
  return transportResultError(
    ERROR_CODES.UNKNOWN_OUTCOME,
    true,
    status,
    'mutation-dispatch-failure',
  );
}

export function createCustomerBonusPointsWorkflowHandlers(
  transport: ExecutorTransport,
  _options?: CustomerBonusPointsHandlerOptions,
  composedRegistry?: Registry,
): CustomerBonusPointsWorkflowHandlers {
  const handlers: Record<string, CustomWorkflowHandler> = {};
  for (const definition of definitions) {
    handlers[definition.id] = async ({
      arguments: argumentsValue,
      accountId,
      signal,
      observer,
    }) => {
      const composedOperation = composedRegistry?.operations[definition.id];
      const request = compileCustomerBonusPointsRequest(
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
          result: parseCustomerBonusPointsResponse(definition.id, response),
          dispatched: true,
        };
      } catch (error) {
        if (!dispatched) throw error;
        return {
          result: errorResult(definition.id, transportMutationFailure(error)),
          dispatched: true,
        };
      }
    };
  }
  return Object.freeze(handlers);
}

export const createCustomerBonusPointsChangeWorkflowHandlers =
  createCustomerBonusPointsWorkflowHandlers;
export const createBonusPointsWorkflowHandlers = createCustomerBonusPointsWorkflowHandlers;

export function extractCustomerBonusPointsMutationFieldPaths(
  argumentsValue: unknown,
  operation: RegistryOperation,
): readonly string[] {
  void operation;
  return normalizeMutatedFieldPaths(collectBodyMutatedFieldPaths(argumentsValue));
}

export const customerBonusPointsMutationFieldExtractors: Readonly<
  Record<string, MutationFieldExtractor>
> = Object.freeze({
  [customerBonusPointsChangeId]: extractCustomerBonusPointsMutationFieldPaths,
});
export const customerBonusPointsChangeMutationFieldExtractors =
  customerBonusPointsMutationFieldExtractors;
export const bonusPointsMutationFieldExtractors = customerBonusPointsMutationFieldExtractors;
export const mutationFieldExtractors: MutationFieldExtractors =
  customerBonusPointsMutationFieldExtractors;

export type CustomerBonusPointsComposition = {
  readonly registry: Registry;
  readonly customWorkflowHandlers: CustomerBonusPointsWorkflowHandlers;
  readonly mutationFieldExtractors: MutationFieldExtractors;
};
export type CustomerBonusPointsChangeComposition = CustomerBonusPointsComposition;
export type BonusPointsComposition = CustomerBonusPointsComposition;

export function composeCustomerBonusPoints(
  registry: Registry,
  transport: ExecutorTransport,
  options?: CustomerBonusPointsHandlerOptions,
  overlayInput: unknown = customerBonusPointsOverlayProjection,
): CustomerBonusPointsComposition {
  const composedRegistry = composeCustomerBonusPointsRegistry(registry, overlayInput);
  return Object.freeze({
    registry: composedRegistry,
    customWorkflowHandlers: createCustomerBonusPointsWorkflowHandlers(
      transport,
      options,
      composedRegistry,
    ),
    mutationFieldExtractors: customerBonusPointsMutationFieldExtractors,
  });
}

export const composeCustomerBonusPointsChange = composeCustomerBonusPoints;
export const composeBonusPoints = composeCustomerBonusPoints;
