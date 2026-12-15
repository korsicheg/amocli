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
import { executorError } from '../../../executor/errors.js';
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
  RegistryResponseProjection,
  ValidationResult,
} from '../../../registry/types.js';
import { validateJsonValue } from '../../../registry/validator.js';
import type { BoundedHttpResponse, TransportRequest } from '../../../transport/client.js';
import { leadComplexOverlayProjection, leadsCreateComplexId } from './overlay.js';

export { leadsCreateComplexId } from './overlay.js';

export const LEADS_COMPLEX_BATCH_MAX = 50;
export const DEFAULT_LEADS_COMPLEX_BATCH_MAX = LEADS_COMPLEX_BATCH_MAX;
export const PROJECT_LEADS_COMPLEX_BATCH_MAX = LEADS_COMPLEX_BATCH_MAX;

export const leadComplexMutationFieldExtractors: Readonly<Record<string, MutationFieldExtractor>> =
  Object.freeze({
    [leadsCreateComplexId]: collectBodyMutatedFieldPaths,
  });
export const mutationFieldExtractors: MutationFieldExtractors = leadComplexMutationFieldExtractors;

const MAX_SAFE_ID = Number.MAX_SAFE_INTEGER;

export type LeadComplexOperationDefinition = {
  readonly id: OperationId;
  readonly request: {
    readonly parameters: readonly [];
    readonly body: {
      readonly required: true;
      readonly mediaType: 'application/json';
      readonly schema: JsonSchema;
      readonly rawBodyUnwrapped: false;
    };
    readonly inputSchema: JsonSchema;
  };
  readonly response: RegistryResponseProjection;
};

export type LeadComplexResponseValidator = (value: unknown) => ValidationResult;
export type LeadComplexWorkflowHandlers = Readonly<Record<string, CustomWorkflowHandler>>;
export type LeadComplexHandlerOptions = {
  readonly maxBatchSize?: number;
};

const safeIdSchema: JsonSchema = {
  type: 'integer',
  format: 'int64',
  minimum: 1,
  maximum: MAX_SAFE_ID,
};

const stringSchema: JsonSchema = { type: 'string', minLength: 1 };

const nullablePositiveIdSchema: JsonSchema = {
  anyOf: [safeIdSchema, { type: 'null' }],
};

function objectSchema(
  properties: Readonly<Record<string, JsonSchema>>,
  required: readonly string[] = [],
): JsonSchema {
  return {
    type: 'object',
    properties,
    required,
    additionalProperties: false,
  };
}

const leadComplexOperationIds = [leadsCreateComplexId] as const;

export function normalizeLeadComplexOverlay(
  input: unknown = leadComplexOverlayProjection,
): NormalizedOverlay {
  const normalized = normalizeOverlay(input, 't11b-leads-complex');
  const actual = Object.keys(normalized.operations).sort();
  const expected = [...leadComplexOperationIds].sort();
  if (actual.length !== expected.length || actual.some((id, index) => id !== expected[index])) {
    throw new Error('lead-complex overlay must contain exactly the operation');
  }
  if (normalized.operations[leadsCreateComplexId]?.requestBodySchema === undefined) {
    throw new Error(`lead-complex overlay request body is missing: ${leadsCreateComplexId}`);
  }
  return normalized;
}

const defaultLeadComplexOverlay = normalizeLeadComplexOverlay();

function overlayBodySchema(overlay: NormalizedOverlay): JsonSchema {
  const schema = overlay.operations[leadsCreateComplexId]?.requestBodySchema;
  if (schema === undefined) {
    throw new Error(`lead-complex overlay request body is missing: ${leadsCreateComplexId}`);
  }
  return schema;
}

const leadComplexBodySchema = overlayBodySchema(defaultLeadComplexOverlay);

const complexResponseItemSchema: JsonSchema = {
  type: 'object',
  properties: {
    company_id: nullablePositiveIdSchema,
    contact_id: nullablePositiveIdSchema,
    id: safeIdSchema,
    merged: { type: 'boolean' },
    request_id: {
      type: 'array',
      minItems: 1,
      uniqueItems: true,
      items: stringSchema,
    },
  },
  required: ['id', 'request_id'],
  additionalProperties: true,
};

const complexResponse: RegistryResponseProjection = {
  mediaType: 'application/json',
  schema: {
    type: 'array',
    minItems: 1,
    items: complexResponseItemSchema,
  },
};

function inputSchema(bodySchema: JsonSchema): JsonSchema {
  return objectSchema({ body: bodySchema }, ['body']);
}

const GENERATED_REQUEST_ID_PREFIX = 'amocli-t11b-';

type CorrelatedLeadComplexArguments = {
  readonly arguments: Record<string, unknown>;
  readonly requestIds: readonly string[];
};

function correlateLeadComplexArguments(
  argumentsValue: unknown,
  schema: JsonSchema,
): CorrelatedLeadComplexArguments {
  const validation = validateJsonValue(argumentsValue, schema);
  if (!validation.success) throw new TypeError('lead-complex arguments are invalid');
  const args = assertArguments(argumentsValue);
  const body = args['body'];
  if (!Array.isArray(body)) throw new TypeError('lead-complex request body is invalid');

  const requestIds: string[] = [];
  const seen = new Set<string>();
  const correlatedBody = body.map((item, index) => {
    if (!isRecord(item)) throw new TypeError('lead-complex request item is invalid');
    const requestId =
      item['request_id'] === undefined
        ? `${GENERATED_REQUEST_ID_PREFIX}${index + 1}`
        : item['request_id'];
    if (typeof requestId !== 'string' || requestId.length === 0) {
      throw new TypeError('lead-complex request_id is invalid');
    }
    if (seen.has(requestId)) throw new TypeError('lead-complex request_id values must be unique');
    seen.add(requestId);
    requestIds.push(requestId);
    return item['request_id'] === undefined ? { ...item, request_id: requestId } : item;
  });

  return { arguments: { ...args, body: correlatedBody }, requestIds };
}

const leadComplexDefinition: LeadComplexOperationDefinition = {
  id: leadsCreateComplexId,
  request: {
    parameters: [],
    body: {
      required: true,
      mediaType: 'application/json',
      schema: leadComplexBodySchema,
      rawBodyUnwrapped: false,
    },
    inputSchema: inputSchema(leadComplexBodySchema),
  },
  response: complexResponse,
};

const leadComplexDefinitions = [leadComplexDefinition] as const;

function keyed<T extends { readonly id: string }>(
  items: readonly T[],
): Readonly<Record<string, T>> {
  const result: Record<string, T> = {};
  for (const item of items) result[item.id] = item;
  return Object.freeze(result);
}

export const leadComplexOperationDefinitions = keyed(leadComplexDefinitions);
export const leadsComplexOperationDefinitions = leadComplexOperationDefinitions;
export const leadComplexArgumentSchemas = Object.freeze(
  Object.fromEntries(
    leadComplexDefinitions.map((definition) => [definition.id, definition.request.inputSchema]),
  ),
) as Readonly<Record<string, JsonSchema>>;
export const leadsComplexArgumentSchemas = leadComplexArgumentSchemas;
export const leadComplexResponseValidators = Object.freeze(
  Object.fromEntries(
    leadComplexDefinitions.map((definition) => [
      definition.id,
      (value: unknown) => validateJsonValue(value, definition.response.schema),
    ]),
  ),
) as Readonly<Record<string, LeadComplexResponseValidator>>;
export const leadsComplexResponseValidators = leadComplexResponseValidators;

export function leadComplexOperationDefinition(
  operationId: unknown,
): LeadComplexOperationDefinition {
  const parsed = OperationIdSchema.safeParse(operationId);
  if (!parsed.success) throw new TypeError('lead-complex operation ID is invalid');
  const definition = leadComplexOperationDefinitions[parsed.data];
  if (definition === undefined)
    throw new TypeError(`lead-complex operation is not defined: ${parsed.data}`);
  return definition;
}

function definitionWithOverlay(
  definition: LeadComplexOperationDefinition,
  overlay: NormalizedOverlay,
): LeadComplexOperationDefinition {
  const schema = overlayBodySchema(overlay);
  return {
    ...definition,
    request: {
      ...definition.request,
      body: { ...definition.request.body, schema },
      inputSchema: inputSchema(schema),
    },
  };
}

export function composeLeadComplexOperation(
  operation: RegistryOperation,
  definition: LeadComplexOperationDefinition,
): RegistryOperation {
  if (operation.metadata.id !== definition.id) {
    throw new Error(`lead-complex operation definition does not match ${operation.metadata.id}`);
  }
  if (
    operation.metadata.method !== 'POST' ||
    operation.metadata.risk.effect === 'read' ||
    operation.metadata.risk.effect === 'delete-or-unlink'
  ) {
    throw new Error(`lead-complex operation is not a supported mutation: ${definition.id}`);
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

export function composeLeadComplexRegistry(
  registry: Registry,
  overlayInput: unknown = leadComplexOverlayProjection,
): Registry {
  const overlay = normalizeLeadComplexOverlay(overlayInput);
  const operations: Record<string, RegistryOperation> = { ...registry.operations };
  for (const definition of leadComplexDefinitions.map((item) =>
    definitionWithOverlay(item, overlay),
  )) {
    const operation = operations[definition.id];
    if (operation === undefined)
      throw new Error(`lead-complex operation is missing: ${definition.id}`);
    operations[definition.id] = composeLeadComplexOperation(operation, definition);
  }
  return { ...registry, operations };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function assertArguments(value: unknown): Record<string, unknown> {
  if (!isRecord(value)) throw new TypeError('lead-complex arguments are invalid');
  return value;
}

function serializeBody(value: unknown): string {
  let serialized: string | undefined;
  try {
    serialized = JSON.stringify(value);
  } catch {
    throw new TypeError('lead-complex request body cannot be serialized');
  }
  if (serialized === undefined)
    throw new TypeError('lead-complex request body cannot be serialized');
  return serialized;
}

export function compileLeadComplexRequest(
  operationId: unknown,
  argumentsValue: unknown,
  accountId: AccountId,
  signal: AbortSignal,
  composedOperation?: RegistryOperation,
): TransportRequest {
  const definition = leadComplexOperationDefinition(operationId);
  const requestBody = composedOperation?.request.body ?? definition.request.body;
  const input = composedOperation?.request.inputSchema ?? definition.request.inputSchema;
  const correlated = correlateLeadComplexArguments(argumentsValue, input);
  if (requestBody === null) throw new TypeError('lead-complex request body is missing');
  const method =
    composedOperation?.metadata.method ?? operationIdentityFromId(definition.id).method;
  if (method !== 'POST') throw new TypeError('lead-complex operation method is not callable');
  const effect = composedOperation?.metadata.risk.effect ?? 'create-or-action';
  return {
    accountId,
    method,
    path: operationIdentityFromId(definition.id).path,
    effect,
    operationId: definition.id,
    headers: {
      accept: composedOperation?.response?.mediaType ?? definition.response.mediaType,
      'content-type': requestBody.mediaType,
    },
    body: serializeBody(correlated.arguments['body']),
    signal,
  };
}

function jsonMediaType(mediaType: string | null | undefined): boolean {
  if (mediaType === null || mediaType === undefined) return false;
  const value = mediaType.toLowerCase().split(';', 1)[0] ?? '';
  return value === 'application/json' || value.endsWith('+json');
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

function responseCorrelationError(
  value: unknown,
  expectedRequestIds: readonly string[] | undefined,
  status: number,
): NormalizedError | undefined {
  if (!Array.isArray(value)) {
    return executorError(
      ERROR_CODES.UPSTREAM_FAILURE,
      'never',
      status,
      'response-request-id-mismatch',
    );
  }

  const expected = expectedRequestIds === undefined ? undefined : new Set(expectedRequestIds);
  const seen = new Set<string>();
  for (const item of value) {
    if (!isRecord(item) || !Array.isArray(item['request_id'])) {
      return executorError(
        ERROR_CODES.UPSTREAM_FAILURE,
        'never',
        status,
        'response-request-id-mismatch',
      );
    }
    for (const requestId of item['request_id']) {
      if (typeof requestId !== 'string' || requestId.length === 0) {
        return executorError(
          ERROR_CODES.UPSTREAM_FAILURE,
          'never',
          status,
          'response-request-id-mismatch',
        );
      }
      if (seen.has(requestId)) {
        return executorError(
          ERROR_CODES.UPSTREAM_FAILURE,
          'never',
          status,
          'response-request-id-duplicate',
        );
      }
      if (expected !== undefined && !expected.has(requestId)) {
        return executorError(
          ERROR_CODES.UPSTREAM_FAILURE,
          'never',
          status,
          'response-request-id-unknown',
        );
      }
      seen.add(requestId);
    }
  }
  if (expected !== undefined && seen.size !== expected.size) {
    return executorError(
      ERROR_CODES.UPSTREAM_FAILURE,
      'never',
      status,
      'response-request-id-missing',
    );
  }
  return undefined;
}

export function parseLeadComplexResponse(
  operationId: unknown,
  response: BoundedHttpResponse,
  expectedRequestIds?: readonly string[],
): ResultEnvelope {
  const definition = leadComplexOperationDefinition(operationId);
  const error = responseError(response);
  if (error !== undefined) return errorResult(definition.id, error);
  if (response.body.byteLength === 0) {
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
    !jsonMediaType(response.headers.get('content-type')) &&
    !jsonMediaType(definition.response.mediaType)
  ) {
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
  const validation = leadComplexResponseValidators[definition.id]?.(value);
  if (validation === undefined || !validation.success) {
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
  const correlationError = responseCorrelationError(value, expectedRequestIds, response.status);
  if (correlationError !== undefined) return errorResult(definition.id, correlationError);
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

function validatedMaxBatchSize(options: LeadComplexHandlerOptions | undefined): number {
  const value = options?.maxBatchSize ?? DEFAULT_LEADS_COMPLEX_BATCH_MAX;
  if (!Number.isSafeInteger(value) || value < 1 || value > PROJECT_LEADS_COMPLEX_BATCH_MAX) {
    throw new TypeError(
      `lead-complex batch max must be between 1 and ${PROJECT_LEADS_COMPLEX_BATCH_MAX}`,
    );
  }
  return value;
}

export function createLeadComplexWorkflowHandlers(
  transport: ExecutorTransport,
  options?: LeadComplexHandlerOptions,
  composedRegistry?: Registry,
): LeadComplexWorkflowHandlers {
  const maximum = validatedMaxBatchSize(options);
  const handlers: Record<string, CustomWorkflowHandler> = {};
  for (const definition of leadComplexDefinitions) {
    handlers[definition.id] = async ({
      arguments: argumentsValue,
      accountId,
      signal,
      observer,
    }) => {
      const composedOperation = composedRegistry?.operations[definition.id];
      const composedInputSchema =
        composedOperation?.request.inputSchema ?? definition.request.inputSchema;
      const correlated = correlateLeadComplexArguments(argumentsValue, composedInputSchema);
      const body = correlated.arguments['body'];
      if (Array.isArray(body) && body.length > maximum) {
        throw new TypeError(`lead-complex batch contains more than ${maximum} items`);
      }
      const request = compileLeadComplexRequest(
        definition.id,
        correlated.arguments,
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
        return {
          result: parseLeadComplexResponse(definition.id, response, correlated.requestIds),
          dispatched,
        };
      } catch (error) {
        if (!dispatched) throw error;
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

export const createLeadsComplexWorkflowHandlers = createLeadComplexWorkflowHandlers;

export type LeadComplexComposition = {
  readonly registry: Registry;
  readonly customWorkflowHandlers: LeadComplexWorkflowHandlers;
  readonly mutationFieldExtractors: MutationFieldExtractors;
};

export function composeLeadComplex(
  registry: Registry,
  transport: ExecutorTransport,
  options?: LeadComplexHandlerOptions,
  overlayInput: unknown = leadComplexOverlayProjection,
): LeadComplexComposition {
  const composedRegistry = composeLeadComplexRegistry(registry, overlayInput);
  return Object.freeze({
    registry: composedRegistry,
    customWorkflowHandlers: createLeadComplexWorkflowHandlers(transport, options, composedRegistry),
    mutationFieldExtractors: leadComplexMutationFieldExtractors,
  });
}

export const composeLeadsComplex = composeLeadComplex;
export const composeLeadsComplexRegistry = composeLeadComplexRegistry;
