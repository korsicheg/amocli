import {
  OperationIdSchema,
  operationIdentityFromId,
  type OperationId,
} from '../../../../contracts/operation.js';
import {
  ERROR_CODES,
  errorResult,
  successResult,
  type NormalizedError,
  type ResultEnvelope,
} from '../../../../contracts/result.js';
import type { AccountId } from '../../../../contracts/account.js';
import { executorError, ExecutorValidationError } from '../../../../executor/errors.js';
import type {
  CustomWorkflowHandler,
  ExecutorTransport,
  MutationFieldExtractor,
  MutationFieldExtractors,
} from '../../../../executor/types.js';
import { normalizeMutatedFieldPaths } from '../../../../executor/mutated-fields.js';
import { normalizeOverlay, type NormalizedOverlay } from '../../../../registry/overlay.js';
import type {
  JsonSchema,
  Registry,
  RegistryOperation,
  RegistryParameter,
  RegistryResponseProjection,
  ValidationResult,
} from '../../../../registry/types.js';
import { validateJsonValue } from '../../../../registry/validator.js';
import type { BoundedHttpResponse, TransportRequest } from '../../../../transport/client.js';
import {
  entityNotesPinActionOperationIds,
  entityNotesPinId,
  entityNotesUnpinId,
  notePinActionInputSchema,
  notePinActionOverlayOperations,
  notePinActionsOverlayProjection,
  notePinActionResponseSchema,
  notePinEntityTypeSchema,
  notePinIdSchema,
  notePinEntityTypes,
} from './overlay.js';

export {
  EntityNotes_pin,
  EntityNotes_unpin,
  entityNotesPinActionOperationIds,
  entityNotesPinId,
  entityNotesUnpinId,
  notePinActionInputSchema,
  notePinActionOverlayOperations,
  notePinActionsOverlayProjection,
  notePinActionResponseSchema,
  notePinEntityTypeSchema,
  notePinIdSchema,
  notePinEntityTypes,
} from './overlay.js';

export const EntityNotes_pinOperationId = entityNotesPinId;
export const EntityNotes_unpinOperationId = entityNotesUnpinId;
export const entityNotesPinOperationId = entityNotesPinId;
export const entityNotesUnpinOperationId = entityNotesUnpinId;
export const notePinActionOperationIds = entityNotesPinActionOperationIds;

export const NOTE_PIN_ACTION_FIELD_PATH = '/action';

const MAX_SAFE_ID = Number.MAX_SAFE_INTEGER;
const JSON_MEDIA_TYPE = 'application/json';

type NotePinActionEntityType = (typeof notePinEntityTypes)[number];

const pathEntityType: RegistryParameter = {
  name: 'entity_type',
  location: 'path',
  required: true,
  repeated: false,
  nullable: false,
  schema: notePinEntityTypeSchema,
};

const pathNoteId: RegistryParameter = {
  name: 'id',
  location: 'path',
  required: true,
  repeated: false,
  nullable: false,
  schema: notePinIdSchema,
};

export type NotePinActionOperationDefinition = {
  readonly id: OperationId;
  readonly request: {
    readonly parameters: readonly RegistryParameter[];
    readonly body: null;
    readonly inputSchema: JsonSchema;
  };
  readonly response: RegistryResponseProjection;
};

export type NotePinActionResponseValidator = (value: unknown) => ValidationResult;
export type NotePinActionWorkflowHandlers = Readonly<Record<string, CustomWorkflowHandler>>;
export type NotePinActionHandlerOptions = Record<never, never>;

function response(schema: JsonSchema): RegistryResponseProjection {
  return { mediaType: JSON_MEDIA_TYPE, schema };
}

function definitionsForOverlay(
  overlay: NormalizedOverlay,
): readonly NotePinActionOperationDefinition[] {
  for (const operationId of [entityNotesPinId, entityNotesUnpinId]) {
    const correction = overlay.operations[operationId];
    if (correction?.rawBody !== false || correction.requestBodySchema !== undefined) {
      throw new Error(`note-pin-actions overlay body projection is invalid: ${operationId}`);
    }
  }
  return [
    {
      id: entityNotesPinId,
      request: {
        parameters: [pathEntityType, pathNoteId],
        body: null,
        inputSchema: notePinActionInputSchema,
      },
      response: response(notePinActionResponseSchema),
    },
    {
      id: entityNotesUnpinId,
      request: {
        parameters: [pathEntityType, pathNoteId],
        body: null,
        inputSchema: notePinActionInputSchema,
      },
      response: response(notePinActionResponseSchema),
    },
  ];
}

export function normalizeNotePinActionsOverlay(
  input: unknown = notePinActionsOverlayProjection,
): NormalizedOverlay {
  const normalized = normalizeOverlay(input, 't13e-notes-pin-actions');
  const expected = Object.keys(notePinActionOverlayOperations).sort();
  const actual = Object.keys(normalized.operations).sort();
  if (expected.length !== actual.length || expected.some((id, index) => id !== actual[index])) {
    throw new Error('note-pin-actions overlay must contain exactly the two operations');
  }
  for (const operationId of expected) {
    const correction = normalized.operations[operationId];
    if (correction?.rawBody !== false || correction.requestBodySchema !== undefined) {
      throw new Error(`note-pin-actions overlay body projection is invalid: ${operationId}`);
    }
  }
  return normalized;
}

const defaultOverlay = normalizeNotePinActionsOverlay();
const definitions = definitionsForOverlay(defaultOverlay);

function keyed<T extends { readonly id: string }>(
  items: readonly T[],
): Readonly<Record<string, T>> {
  const result: Record<string, T> = {};
  for (const item of items) result[item.id] = item;
  return Object.freeze(result);
}

export const notePinActionOperationDefinitions = keyed(definitions);
export const entityNotesPinActionOperationDefinitions = notePinActionOperationDefinitions;

export const notePinActionArgumentSchemas = Object.freeze(
  Object.fromEntries(
    definitions.map((definition) => [definition.id, definition.request.inputSchema]),
  ),
) as Readonly<Record<string, JsonSchema>>;
export const entityNotesPinActionArgumentSchemas = notePinActionArgumentSchemas;

export const notePinActionResponseValidators = Object.freeze(
  Object.fromEntries(
    definitions.map((definition) => [
      definition.id,
      (value: unknown) => validateJsonValue(value, definition.response.schema),
    ]),
  ),
) as Readonly<Record<string, NotePinActionResponseValidator>>;
export const entityNotesPinActionResponseValidators = notePinActionResponseValidators;

export function notePinActionOperationDefinition(
  operationId: unknown,
): NotePinActionOperationDefinition {
  const parsed = OperationIdSchema.safeParse(operationId);
  if (!parsed.success) throw new TypeError('note-pin-actions operation ID is invalid');
  const definition = notePinActionOperationDefinitions[parsed.data];
  if (definition === undefined) {
    throw new TypeError(`note-pin-actions operation is not defined: ${parsed.data}`);
  }
  return definition;
}

function expectedRisk(): {
  readonly effect: 'create-or-action';
  readonly confirmation: 'conditional';
  readonly level: 'medium';
  readonly reversible: true;
} {
  return {
    effect: 'create-or-action',
    confirmation: 'conditional',
    level: 'medium',
    reversible: true,
  };
}

export function composeNotePinActionOperation(
  operation: RegistryOperation,
  definition: NotePinActionOperationDefinition,
): RegistryOperation {
  if (operation.metadata.id !== definition.id) {
    throw new Error(`note-pin-actions operation definition does not match ${definition.id}`);
  }
  const identity = operationIdentityFromId(definition.id);
  const risk = expectedRisk();
  if (
    identity.product !== 'amocrm' ||
    identity.service !== 'crm' ||
    identity.method !== 'POST' ||
    identity.path !== operation.metadata.path ||
    operation.metadata.family !== 'notes' ||
    operation.metadata.method !== 'POST' ||
    operation.metadata.risk.effect !== risk.effect ||
    operation.metadata.risk.confirmation !== risk.confirmation ||
    operation.metadata.risk.level !== risk.level ||
    operation.metadata.risk.reversible !== risk.reversible ||
    operation.metadata.risk.blastRadius !== 'single' ||
    operation.metadata.risk.externalEffect !== 'internal-crm-change'
  ) {
    throw new Error(`note-pin-actions operation risk or path is not owned: ${definition.id}`);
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

export function composeNotePinActionsRegistry(
  registry: Registry,
  overlayInput: unknown = notePinActionsOverlayProjection,
): Registry {
  const overlay = normalizeNotePinActionsOverlay(overlayInput);
  const operations: Record<string, RegistryOperation> = { ...registry.operations };
  const definitionsWithOverlay = definitionsForOverlay(overlay);
  for (const definition of definitionsWithOverlay) {
    const operation = operations[definition.id];
    if (operation === undefined) {
      throw new Error(`note-pin-actions operation is missing: ${definition.id}`);
    }
    operations[definition.id] = composeNotePinActionOperation(operation, definition);
  }
  return { ...registry, operations };
}

export const composeEntityNotesPinActionsRegistry = composeNotePinActionsRegistry;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function assertArguments(value: unknown): Record<string, unknown> {
  if (!isRecord(value)) throw new ExecutorValidationError('note-pin-actions arguments are invalid');
  return value;
}

function assertPositiveId(value: unknown, name: string): number {
  if (
    typeof value !== 'number' ||
    !Number.isSafeInteger(value) ||
    value < 1 ||
    value > MAX_SAFE_ID
  ) {
    throw new ExecutorValidationError(`${name} must be a positive safe integer`);
  }
  return value;
}

function assertEntityType(value: unknown): NotePinActionEntityType {
  if (typeof value !== 'string' || !notePinEntityTypes.includes(value as NotePinActionEntityType)) {
    throw new ExecutorValidationError('entity_type must be an allowed entity type');
  }
  return value as NotePinActionEntityType;
}

function compilePath(args: Record<string, unknown>, operationId: OperationId): string {
  let path = operationIdentityFromId(operationId).path;
  const entityType = assertEntityType(args['entity_type']);
  const id = assertPositiveId(args['id'], 'id');
  path = path.replaceAll('{entity_type}', encodeURIComponent(entityType));
  path = path.replaceAll('{id}', encodeURIComponent(String(id)));
  if (path.includes('{') || path.includes('}')) {
    throw new ExecutorValidationError('note-pin-actions path is unresolved');
  }
  return path;
}

export function compileNotePinActionRequest(
  operationId: unknown,
  argumentsValue: unknown,
  accountId: AccountId,
  signal: AbortSignal,
  composedOperation?: RegistryOperation,
): TransportRequest {
  const baseDefinition = notePinActionOperationDefinition(operationId);
  const definition =
    composedOperation === undefined
      ? baseDefinition
      : {
          ...baseDefinition,
          request: {
            ...baseDefinition.request,
            inputSchema: composedOperation.request.inputSchema,
          },
          response: composedOperation.response ?? baseDefinition.response,
        };
  const validation = validateJsonValue(argumentsValue, definition.request.inputSchema);
  if (!validation.success) {
    throw new ExecutorValidationError('note-pin-actions arguments are invalid');
  }
  const args = assertArguments(argumentsValue);
  const identity = operationIdentityFromId(definition.id);
  if (identity.method !== 'POST') {
    throw new ExecutorValidationError('note-pin-actions operation method is not callable');
  }
  return {
    accountId,
    method: 'POST',
    path: compilePath(args, definition.id),
    effect: 'create-or-action',
    operationId: definition.id,
    signal,
    headers: { accept: definition.response.mediaType },
  };
}

export const compileEntityNotesPinActionRequest = compileNotePinActionRequest;

function responseError(response: BoundedHttpResponse): NormalizedError | undefined {
  if (response.status === 204) return undefined;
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
    return executorError(ERROR_CODES.TIMEOUT, 'never', response.status, 'upstream-timeout');
  }
  if (response.status === 429) {
    return executorError(ERROR_CODES.THROTTLED, 'never', response.status, 'upstream-throttled');
  }
  return executorError(
    ERROR_CODES.UPSTREAM_FAILURE,
    'never',
    response.status,
    'response-status-invalid',
  );
}

export function parseNotePinActionResponse(
  operationId: unknown,
  response: BoundedHttpResponse,
): ResultEnvelope {
  const definition = notePinActionOperationDefinition(operationId);
  const error = responseError(response);
  if (error !== undefined) return errorResult(definition.id, error);
  if (response.body.byteLength !== 0) {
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
  return successResult(definition.id);
}

export const parseEntityNotesPinActionResponse = parseNotePinActionResponse;

export function extractNotePinActionMutationFieldPaths(
  _argumentsValue: unknown,
  operation: RegistryOperation,
): readonly string[] {
  if (operation.metadata.id !== entityNotesPinId && operation.metadata.id !== entityNotesUnpinId) {
    throw new ExecutorValidationError('note-pin-actions operation is invalid');
  }
  return normalizeMutatedFieldPaths([NOTE_PIN_ACTION_FIELD_PATH]);
}

export const notePinActionMutationFieldExtractors: Readonly<
  Record<string, MutationFieldExtractor>
> = Object.freeze({
  [entityNotesPinId]: extractNotePinActionMutationFieldPaths,
  [entityNotesUnpinId]: extractNotePinActionMutationFieldPaths,
});
export const entityNotesPinActionMutationFieldExtractors = notePinActionMutationFieldExtractors;
export const mutationFieldExtractors: MutationFieldExtractors =
  notePinActionMutationFieldExtractors;

export function createNotePinActionWorkflowHandlers(
  transport: ExecutorTransport,
  _options?: NotePinActionHandlerOptions,
  composedRegistry?: Registry,
): NotePinActionWorkflowHandlers {
  const handlers: Record<string, CustomWorkflowHandler> = {};
  for (const definition of definitions) {
    handlers[definition.id] = async ({
      arguments: argumentsValue,
      accountId,
      signal,
      observer,
    }) => {
      const composedOperation = composedRegistry?.operations[definition.id];
      const request = compileNotePinActionRequest(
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
        dispatched = true;
        return {
          result: parseNotePinActionResponse(definition.id, response),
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

export const createEntityNotesPinActionWorkflowHandlers = createNotePinActionWorkflowHandlers;

export type NotePinActionComposition = {
  readonly registry: Registry;
  readonly customWorkflowHandlers: NotePinActionWorkflowHandlers;
  readonly mutationFieldExtractors: MutationFieldExtractors;
};

export function composeNotePinActions(
  registry: Registry,
  transport: ExecutorTransport,
  options?: NotePinActionHandlerOptions,
  overlayInput: unknown = notePinActionsOverlayProjection,
): NotePinActionComposition {
  const composedRegistry = composeNotePinActionsRegistry(registry, overlayInput);
  return Object.freeze({
    registry: composedRegistry,
    customWorkflowHandlers: createNotePinActionWorkflowHandlers(
      transport,
      options,
      composedRegistry,
    ),
    mutationFieldExtractors: notePinActionMutationFieldExtractors,
  });
}

export const composeEntityNotesPinActions = composeNotePinActions;
export const composeNotePinActionOperations = composeNotePinActions;

export const notePinActionSchemas = Object.freeze({
  input: notePinActionInputSchema,
  response: notePinActionResponseSchema,
});
