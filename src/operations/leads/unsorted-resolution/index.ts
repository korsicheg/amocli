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
  unsortedAcceptId,
  unsortedAcceptRequestBodySchema,
  unsortedAcceptResponseSchema,
  unsortedDeclineId,
  unsortedDeclineRequestBodySchema,
  unsortedDeclineResponseSchema,
  unsortedLinkId,
  unsortedLinkResponseSchema,
  unsortedResolutionOverlayProjection,
} from './overlay.js';

export {
  unsortedAcceptId,
  unsortedDeclineId,
  unsortedLinkId,
  unsortedResolutionOverlayProjection,
} from './overlay.js';

const MAX_UID_LENGTH = 128;
const JSON_MEDIA_TYPE = 'application/json';

export const UNSORTED_ACTION_FIELD_PATH = '/action';

export const unsortedLeadsAcceptId = unsortedAcceptId;
export const unsortedLinkOperationId = unsortedLinkId;
export const unsortedLeadsLinkId = unsortedLinkId;
export const unsortedAcceptOperationId = unsortedAcceptId;
export const unsortedDeclineOperationId = unsortedDeclineId;
export const unsortedLeadsAcceptOperationId = unsortedAcceptId;
export const unsortedLeadsDeclineOperationId = unsortedDeclineId;

export const unsortedResolutionOperationIds = Object.freeze({
  UnsortedLeads_accept: unsortedAcceptId,
  Unsorted_link: unsortedLinkId,
  UnsortedLeads_decline: unsortedDeclineId,
});
export const unsortedOperationIds = unsortedResolutionOperationIds;

export type UnsortedResolutionOperationDefinition = {
  readonly id: OperationId;
  readonly request: {
    readonly parameters: readonly RegistryParameter[];
    readonly body: RegistryRequestBody | null;
    readonly inputSchema: JsonSchema;
  };
  readonly response: RegistryResponseProjection;
};

export type UnsortedResolutionResponseValidator = (value: unknown) => ValidationResult;
export type UnsortedResolutionWorkflowHandlers = Readonly<Record<string, CustomWorkflowHandler>>;
export type UnsortedResolutionHandlerOptions = Record<never, never>;

function objectSchema(
  properties: Readonly<Record<string, JsonSchema>>,
  required: readonly string[] = [],
  additionalProperties = false,
): JsonSchema {
  return { type: 'object', properties, required, additionalProperties };
}

const uidSchema: JsonSchema = {
  type: 'string',
  minLength: 1,
  maxLength: MAX_UID_LENGTH,
};
const uidParameter: RegistryParameter = {
  name: 'uid',
  location: 'path',
  required: true,
  repeated: false,
  nullable: false,
  schema: uidSchema,
};

function jsonBody(schema: JsonSchema): RegistryRequestBody {
  return {
    required: false,
    mediaType: JSON_MEDIA_TYPE,
    schema,
    rawBodyUnwrapped: false,
  };
}

function inputSchema(body: JsonSchema | null): JsonSchema {
  return objectSchema(body === null ? { uid: uidSchema } : { uid: uidSchema, body }, ['uid']);
}

function response(schema: JsonSchema): RegistryResponseProjection {
  return { mediaType: JSON_MEDIA_TYPE, schema };
}

function definitionsForOverlay(
  overlay: NormalizedOverlay,
): readonly UnsortedResolutionOperationDefinition[] {
  const acceptBody = overlay.operations[unsortedAcceptId]?.requestBodySchema;
  const declineBody = overlay.operations[unsortedDeclineId]?.requestBodySchema;
  if (acceptBody === undefined || declineBody === undefined) {
    throw new Error('unsorted-resolution overlay request body schema is missing');
  }
  return [
    {
      id: unsortedAcceptId,
      request: {
        parameters: [uidParameter],
        body: jsonBody(acceptBody),
        inputSchema: inputSchema(acceptBody),
      },
      response: response(unsortedAcceptResponseSchema),
    },
    {
      id: unsortedLinkId,
      request: {
        parameters: [uidParameter],
        body: null,
        inputSchema: inputSchema(null),
      },
      response: response(unsortedLinkResponseSchema),
    },
    {
      id: unsortedDeclineId,
      request: {
        parameters: [uidParameter],
        body: jsonBody(declineBody),
        inputSchema: inputSchema(declineBody),
      },
      response: response(unsortedDeclineResponseSchema),
    },
  ];
}

export function normalizeUnsortedResolutionOverlay(
  input: unknown = unsortedResolutionOverlayProjection,
): NormalizedOverlay {
  const normalized = normalizeOverlay(input, 't11d-unsorted-resolution');
  const expected = [unsortedAcceptId, unsortedLinkId, unsortedDeclineId].sort();
  const actual = Object.keys(normalized.operations).sort();
  if (expected.length !== actual.length || expected.some((id, index) => id !== actual[index])) {
    throw new Error('unsorted-resolution overlay must contain exactly the operations');
  }
  for (const operationId of [unsortedAcceptId, unsortedDeclineId]) {
    if (normalized.operations[operationId]?.requestBodySchema === undefined) {
      throw new Error(`unsorted-resolution overlay request body is missing: ${operationId}`);
    }
  }
  if (normalized.operations[unsortedLinkId]?.requestBodySchema !== undefined) {
    throw new Error('unsorted-resolution link operation must remain bodyless');
  }
  return normalized;
}

const defaultOverlay = normalizeUnsortedResolutionOverlay();
const definitions = definitionsForOverlay(defaultOverlay);

function keyed<T extends { readonly id: string }>(
  items: readonly T[],
): Readonly<Record<string, T>> {
  const result: Record<string, T> = {};
  for (const item of items) result[item.id] = item;
  return Object.freeze(result);
}

export const unsortedResolutionOperationDefinitions = keyed(definitions);
export const unsortedOperationDefinitions = unsortedResolutionOperationDefinitions;

export const unsortedResolutionArgumentSchemas = Object.freeze(
  Object.fromEntries(
    definitions.map((definition) => [definition.id, definition.request.inputSchema]),
  ),
) as Readonly<Record<string, JsonSchema>>;
export const unsortedArgumentSchemas = unsortedResolutionArgumentSchemas;

export const unsortedResolutionResponseValidators = Object.freeze(
  Object.fromEntries(
    definitions.map((definition) => [
      definition.id,
      (value: unknown) => validateJsonValue(value, definition.response.schema),
    ]),
  ),
) as Readonly<Record<string, UnsortedResolutionResponseValidator>>;
export const unsortedResponseValidators = unsortedResolutionResponseValidators;

export function unsortedResolutionOperationDefinition(
  operationId: unknown,
): UnsortedResolutionOperationDefinition {
  const parsed = OperationIdSchema.safeParse(operationId);
  if (!parsed.success) throw new TypeError('unsorted-resolution operation ID is invalid');
  const definition = unsortedResolutionOperationDefinitions[parsed.data];
  if (definition === undefined) {
    throw new TypeError(`unsorted-resolution operation is not defined: ${parsed.data}`);
  }
  return definition;
}
export const unsortedOperationDefinition = unsortedResolutionOperationDefinition;

function definitionWithOverlay(
  definition: UnsortedResolutionOperationDefinition,
  overlay: NormalizedOverlay,
): UnsortedResolutionOperationDefinition {
  if (definition.request.body === null) return definition;
  const schema = overlay.operations[definition.id]?.requestBodySchema;
  if (schema === undefined) {
    throw new Error(`unsorted-resolution overlay request body is missing: ${definition.id}`);
  }
  return {
    ...definition,
    request: {
      ...definition.request,
      body: { ...definition.request.body, schema },
      inputSchema: inputSchema(schema),
    },
  };
}

function expectedRisk(operationId: OperationId): {
  readonly effect: 'create-or-action' | 'delete-or-unlink';
  readonly confirmation: 'conditional' | 'required';
  readonly level: 'medium' | 'high';
  readonly reversible: boolean;
} {
  return operationId === unsortedDeclineId
    ? {
        effect: 'delete-or-unlink',
        confirmation: 'required',
        level: 'high',
        reversible: false,
      }
    : {
        effect: 'create-or-action',
        confirmation: 'conditional',
        level: 'medium',
        reversible: true,
      };
}

export function composeUnsortedResolutionOperation(
  operation: RegistryOperation,
  definition: UnsortedResolutionOperationDefinition,
): RegistryOperation {
  if (operation.metadata.id !== definition.id) {
    throw new Error(
      `unsorted-resolution operation definition does not match ${operation.metadata.id}`,
    );
  }
  const identity = operationIdentityFromId(definition.id);
  const risk = expectedRisk(definition.id);
  if (
    identity.product !== 'amocrm' ||
    identity.service !== 'crm' ||
    operation.metadata.family !== 'unsorted' ||
    operation.metadata.method !== identity.method ||
    operation.metadata.path !== identity.path ||
    operation.metadata.risk.effect !== risk.effect ||
    operation.metadata.risk.confirmation !== risk.confirmation ||
    operation.metadata.risk.level !== risk.level ||
    operation.metadata.risk.reversible !== risk.reversible ||
    operation.metadata.risk.blastRadius !== 'single' ||
    operation.metadata.risk.externalEffect !== 'internal-crm-change'
  ) {
    throw new Error(`unsorted-resolution operation risk or path is not owned: ${definition.id}`);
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

export function composeUnsortedResolutionRegistry(
  registry: Registry,
  overlayInput: unknown = unsortedResolutionOverlayProjection,
): Registry {
  const overlay = normalizeUnsortedResolutionOverlay(overlayInput);
  const operations: Record<string, RegistryOperation> = { ...registry.operations };
  for (const baseDefinition of definitions) {
    const definition = definitionWithOverlay(baseDefinition, overlay);
    const operation = operations[definition.id];
    if (operation === undefined) {
      throw new Error(`unsorted-resolution operation is missing: ${definition.id}`);
    }
    operations[definition.id] = composeUnsortedResolutionOperation(operation, definition);
  }
  return { ...registry, operations };
}
export const composeUnsortedRegistry = composeUnsortedResolutionRegistry;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function assertArguments(value: unknown): Record<string, unknown> {
  if (!isRecord(value)) throw new TypeError('unsorted-resolution arguments are invalid');
  return value;
}

function compilePath(
  definition: UnsortedResolutionOperationDefinition,
  args: Record<string, unknown>,
): string {
  let path = operationIdentityFromId(definition.id).path;
  for (const parameter of definition.request.parameters) {
    if (parameter.location !== 'path') continue;
    const value = args[parameter.name];
    if (typeof value !== 'string' || value.length === 0 || value.length > MAX_UID_LENGTH) {
      throw new TypeError(`unsorted-resolution path parameter ${parameter.name} is invalid`);
    }
    path = path.replaceAll(`{${parameter.name}}`, encodeURIComponent(value));
  }
  if (path.includes('{') || path.includes('}')) {
    throw new TypeError('unsorted-resolution path is unresolved');
  }
  return path;
}

function serializeBody(value: unknown): string {
  try {
    const serialized = JSON.stringify(value);
    if (serialized === undefined) throw new Error('undefined');
    return serialized;
  } catch {
    throw new TypeError('unsorted-resolution request body cannot be serialized');
  }
}

export function compileUnsortedResolutionRequest(
  operationId: unknown,
  argumentsValue: unknown,
  accountId: AccountId,
  signal: AbortSignal,
  composedOperation?: RegistryOperation,
): TransportRequest {
  const baseDefinition = unsortedResolutionOperationDefinition(operationId);
  const definition =
    composedOperation === undefined
      ? baseDefinition
      : {
          ...baseDefinition,
          request: {
            ...baseDefinition.request,
            body: composedOperation.request.body,
            inputSchema: composedOperation.request.inputSchema,
          },
          response: composedOperation.response ?? baseDefinition.response,
        };
  const validation = validateJsonValue(argumentsValue, definition.request.inputSchema);
  if (!validation.success) throw new TypeError('unsorted-resolution arguments are invalid');
  const args = assertArguments(argumentsValue);
  const identity = operationIdentityFromId(definition.id);
  if (identity.method !== 'POST' && identity.method !== 'DELETE') {
    throw new TypeError('unsorted-resolution operation method is not callable');
  }
  const body =
    definition.request.body === null || args['body'] === undefined
      ? undefined
      : serializeBody(args['body']);
  return {
    accountId,
    method: identity.method,
    path: compilePath(definition, args),
    effect:
      composedOperation?.metadata.risk.effect ??
      (identity.method === 'DELETE' ? 'delete-or-unlink' : 'create-or-action'),
    operationId: definition.id,
    headers: {
      accept: composedOperation?.response?.mediaType ?? definition.response.mediaType,
      ...(body === undefined
        ? {}
        : { 'content-type': definition.request.body?.mediaType ?? JSON_MEDIA_TYPE }),
    },
    ...(body === undefined ? {} : { body }),
    signal,
  };
}
export const compileUnsortedRequest = compileUnsortedResolutionRequest;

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

function emptyMutationResult(operationId: OperationId, status: number): ResultEnvelope {
  return errorResult(
    operationId,
    executorError(
      ERROR_CODES.UNKNOWN_OUTCOME,
      'after-reconciliation',
      status,
      'empty-mutation-response',
    ),
  );
}

export function parseUnsortedResolutionResponse(
  operationId: unknown,
  response: BoundedHttpResponse,
  expectedUid?: string,
): ResultEnvelope {
  const definition = unsortedResolutionOperationDefinition(operationId);
  const identity = operationIdentityFromId(definition.id);
  const error = responseError(response);
  if (error !== undefined) return errorResult(definition.id, error);
  if (response.status === 204 && identity.method === 'DELETE') {
    return successResult(definition.id);
  }
  if (response.body.byteLength === 0) return emptyMutationResult(definition.id, response.status);
  if (!jsonMediaType(response.headers.get('content-type'))) {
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
  const validator = unsortedResolutionResponseValidators[definition.id];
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
  if (expectedUid !== undefined && isRecord(value) && value['uid'] !== expectedUid) {
    return errorResult(
      definition.id,
      executorError(
        ERROR_CODES.UPSTREAM_FAILURE,
        'never',
        response.status,
        'response-uid-mismatch',
      ),
    );
  }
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
export const parseUnsortedResponse = parseUnsortedResolutionResponse;

export function extractUnsortedResolutionMutationFieldPaths(
  argumentsValue: unknown,
  operation: RegistryOperation,
): readonly string[] {
  if (operation.metadata.id === unsortedLinkId) {
    return Object.freeze([UNSORTED_ACTION_FIELD_PATH]);
  }
  return normalizeMutatedFieldPaths(collectBodyMutatedFieldPaths(argumentsValue));
}

export const unsortedResolutionMutationFieldExtractors: Readonly<
  Record<string, MutationFieldExtractor>
> = Object.freeze({
  [unsortedAcceptId]: extractUnsortedResolutionMutationFieldPaths,
  [unsortedLinkId]: extractUnsortedResolutionMutationFieldPaths,
  [unsortedDeclineId]: extractUnsortedResolutionMutationFieldPaths,
});
export const unsortedMutationFieldExtractors = unsortedResolutionMutationFieldExtractors;
export const mutationFieldExtractors: MutationFieldExtractors =
  unsortedResolutionMutationFieldExtractors;

export function createUnsortedResolutionWorkflowHandlers(
  transport: ExecutorTransport,
  _options?: UnsortedResolutionHandlerOptions,
  composedRegistry?: Registry,
): UnsortedResolutionWorkflowHandlers {
  const handlers: Record<string, CustomWorkflowHandler> = {};
  for (const baseDefinition of definitions) {
    handlers[baseDefinition.id] = async ({
      arguments: argumentsValue,
      accountId,
      signal,
      observer,
    }) => {
      const composedOperation = composedRegistry?.operations[baseDefinition.id];
      const request = compileUnsortedResolutionRequest(
        baseDefinition.id,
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
        const args = assertArguments(argumentsValue);
        return {
          result: parseUnsortedResolutionResponse(
            baseDefinition.id,
            response,
            typeof args['uid'] === 'string' ? args['uid'] : undefined,
          ),
          dispatched,
        };
      } catch (error) {
        if (!dispatched) throw error;
        return {
          result: errorResult(
            baseDefinition.id,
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
export const createUnsortedWorkflowHandlers = createUnsortedResolutionWorkflowHandlers;

export type UnsortedResolutionComposition = {
  readonly registry: Registry;
  readonly customWorkflowHandlers: UnsortedResolutionWorkflowHandlers;
  readonly mutationFieldExtractors: MutationFieldExtractors;
};

export function composeUnsortedResolution(
  registry: Registry,
  transport: ExecutorTransport,
  options?: UnsortedResolutionHandlerOptions,
  overlayInput: unknown = unsortedResolutionOverlayProjection,
): UnsortedResolutionComposition {
  const composedRegistry = composeUnsortedResolutionRegistry(registry, overlayInput);
  return Object.freeze({
    registry: composedRegistry,
    customWorkflowHandlers: createUnsortedResolutionWorkflowHandlers(
      transport,
      options,
      composedRegistry,
    ),
    mutationFieldExtractors: unsortedResolutionMutationFieldExtractors,
  });
}

export const composeUnsorted = composeUnsortedResolution;
export const composeUnsortedResolutionOperations = composeUnsortedResolution;
export const composeUnsortedOperations = composeUnsortedResolution;
export const composeUnsortedResolutionRegistryOperations = composeUnsortedResolutionRegistry;

export const unsortedResolutionSchemas = Object.freeze({
  acceptBody: unsortedAcceptRequestBodySchema,
  declineBody: unsortedDeclineRequestBodySchema,
  acceptResponse: unsortedAcceptResponseSchema,
  linkResponse: unsortedLinkResponseSchema,
  declineResponse: unsortedDeclineResponseSchema,
});
