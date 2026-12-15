import {
  canonicalOperationId,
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
  RegistryParameter,
  RegistryResponseProjection,
  ValidationResult,
} from '../../../registry/types.js';
import { validateJsonValue } from '../../../registry/validator.js';
import type { BoundedHttpResponse, TransportRequest } from '../../../transport/client.js';
import {
  contactResponseProperties,
  contactResponseCustomFieldsSchema,
  contactOverlayProjection,
  contactsCreateBodySchema,
  contactsUpdateBodySchema,
  contactsUpdateByIdBodySchema,
} from './overlay.js';

export const CONTACTS_BATCH_MAX = 50;
export const DEFAULT_CONTACTS_BATCH_MAX = CONTACTS_BATCH_MAX;
export const PROJECT_CONTACTS_BATCH_MAX = CONTACTS_BATCH_MAX;

const MAX_SAFE_ID = Number.MAX_SAFE_INTEGER;
const JSON_MEDIA_TYPE = 'application/json';
const HAL_JSON_MEDIA_TYPE = 'application/hal+json';

export const contactsCreateId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'POST',
  path: '/api/v4/contacts',
});
export const contactsUpdateId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'PATCH',
  path: '/api/v4/contacts',
});
export const contactsUpdateByIdId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'PATCH',
  path: '/api/v4/contacts/{id}',
});

export const contactMutationFieldExtractors: Readonly<Record<string, MutationFieldExtractor>> =
  Object.freeze({
    [contactsCreateId]: collectBodyMutatedFieldPaths,
    [contactsUpdateId]: collectBodyMutatedFieldPaths,
    [contactsUpdateByIdId]: collectBodyMutatedFieldPaths,
  });
export const contactsMutationFieldExtractors = contactMutationFieldExtractors;
export const mutationFieldExtractors: MutationFieldExtractors = contactMutationFieldExtractors;

export const contactCreateId = contactsCreateId;
export const contactUpdateId = contactsUpdateId;
export const contactUpdateByIdId = contactsUpdateByIdId;

export const contactOperationIds = Object.freeze({
  Contacts_create: contactsCreateId,
  Contacts_update: contactsUpdateId,
  Contacts_updateById: contactsUpdateByIdId,
});
export const contactsOperationIds = contactOperationIds;

export type ContactOperationDefinition = {
  readonly id: OperationId;
  readonly request: {
    readonly parameters: readonly RegistryParameter[];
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

export type ContactResponseValidator = (value: unknown) => ValidationResult;
export type ContactWorkflowHandlers = Readonly<Record<string, CustomWorkflowHandler>>;
export type ContactsWorkflowHandlers = ContactWorkflowHandlers;
export type ContactHandlerOptions = { readonly maxBatchSize?: number };
export type ContactsHandlerOptions = ContactHandlerOptions;

const positiveIdSchema: JsonSchema = {
  type: 'integer',
  format: 'int64',
  minimum: 1,
  maximum: MAX_SAFE_ID,
};

const responseItemProperties: Readonly<Record<string, JsonSchema>> = {
  ...contactResponseProperties,
  custom_fields_values: contactResponseCustomFieldsSchema,
};

const createResponseItemSchema: JsonSchema = {
  type: 'object',
  properties: responseItemProperties,
  required: ['id'],
  additionalProperties: true,
};

const updateResponseItemSchema: JsonSchema = {
  type: 'object',
  properties: responseItemProperties,
  required: ['id', 'updated_at'],
  additionalProperties: true,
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

function jsonBody(schema: JsonSchema): ContactOperationDefinition['request']['body'] {
  return {
    required: true,
    mediaType: JSON_MEDIA_TYPE,
    schema,
    rawBodyUnwrapped: false,
  };
}

function inputSchemaFor(
  definition: Pick<ContactOperationDefinition, 'request'>,
  bodySchema: JsonSchema,
): JsonSchema {
  const properties: Record<string, JsonSchema> = { body: bodySchema };
  const required: string[] = ['body'];
  for (const parameter of definition.request.parameters) {
    if (parameter.location !== 'path') continue;
    properties[parameter.name] = parameter.schema;
    if (parameter.required) required.push(parameter.name);
  }
  return objectSchema(properties, required);
}

function halContactResponse(itemSchema: JsonSchema): RegistryResponseProjection {
  return {
    mediaType: HAL_JSON_MEDIA_TYPE,
    schema: {
      type: 'object',
      properties: {
        _embedded: {
          type: 'object',
          properties: {
            contacts: {
              type: 'array',
              minItems: 1,
              items: itemSchema,
            },
          },
          required: ['contacts'],
          additionalProperties: true,
        },
        _links: { type: 'object', additionalProperties: true },
      },
      required: ['_embedded'],
      additionalProperties: true,
    },
  };
}

function entityContactResponse(itemSchema: JsonSchema): RegistryResponseProjection {
  return {
    mediaType: HAL_JSON_MEDIA_TYPE,
    schema: itemSchema,
  };
}

const definitions: readonly ContactOperationDefinition[] = [
  {
    id: contactsCreateId,
    request: {
      parameters: [],
      body: jsonBody(contactsCreateBodySchema),
      inputSchema: objectSchema({ body: contactsCreateBodySchema }, ['body']),
    },
    response: halContactResponse(createResponseItemSchema),
  },
  {
    id: contactsUpdateId,
    request: {
      parameters: [],
      body: jsonBody(contactsUpdateBodySchema),
      inputSchema: objectSchema({ body: contactsUpdateBodySchema }, ['body']),
    },
    response: halContactResponse(updateResponseItemSchema),
  },
  {
    id: contactsUpdateByIdId,
    request: {
      parameters: [
        {
          name: 'id',
          location: 'path',
          required: true,
          repeated: false,
          nullable: false,
          schema: positiveIdSchema,
        },
      ],
      body: jsonBody(contactsUpdateByIdBodySchema),
      inputSchema: objectSchema({ body: contactsUpdateByIdBodySchema, id: positiveIdSchema }, [
        'body',
        'id',
      ]),
    },
    response: entityContactResponse(updateResponseItemSchema),
  },
];

function keyed<T extends { readonly id: string }>(
  items: readonly T[],
): Readonly<Record<string, T>> {
  const result: Record<string, T> = {};
  for (const item of items) result[item.id] = item;
  return Object.freeze(result);
}

export const contactOperationDefinitions = keyed(definitions);
export const contactsOperationDefinitions = contactOperationDefinitions;
export const contactMutationOperationDefinitions = contactOperationDefinitions;

export const contactArgumentSchemas = Object.freeze(
  Object.fromEntries(
    definitions.map((definition) => [definition.id, definition.request.inputSchema]),
  ),
) as Readonly<Record<string, JsonSchema>>;
export const contactsArgumentSchemas = contactArgumentSchemas;

export const contactResponseValidators = Object.freeze(
  Object.fromEntries(
    definitions.map((definition) => [
      definition.id,
      (value: unknown) => validateJsonValue(value, definition.response.schema),
    ]),
  ),
) as Readonly<Record<string, ContactResponseValidator>>;
export const contactsResponseValidators = contactResponseValidators;

export function contactOperationDefinition(operationId: unknown): ContactOperationDefinition {
  const parsed = OperationIdSchema.safeParse(operationId);
  if (!parsed.success) throw new TypeError('contact operation ID is invalid');
  const definition = contactOperationDefinitions[parsed.data];
  if (definition === undefined) {
    throw new TypeError(`contact operation is not defined: ${parsed.data}`);
  }
  return definition;
}

export const contactsOperationDefinition = contactOperationDefinition;

function definitionPath(definition: ContactOperationDefinition): string {
  return operationIdentityFromId(definition.id).path;
}

export function composeContactOperation(
  operation: RegistryOperation,
  definition: ContactOperationDefinition,
): RegistryOperation {
  if (operation.metadata.id !== definition.id) {
    throw new Error(`contact operation definition does not match ${operation.metadata.id}`);
  }
  const identity = operationIdentityFromId(definition.id);
  if (
    operation.metadata.family !== 'contacts' ||
    operation.metadata.method !== identity.method ||
    operation.metadata.path !== definitionPath(definition)
  ) {
    throw new Error(`contact operation has incompatible metadata: ${definition.id}`);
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

function overlayBodySchema(overlay: NormalizedOverlay, operationId: OperationId): JsonSchema {
  const schema = overlay.operations[operationId]?.requestBodySchema;
  if (schema === undefined)
    throw new Error(`contact overlay request body is missing: ${operationId}`);
  return schema;
}

export function normalizeContactOverlay(
  input: unknown = contactOverlayProjection,
): NormalizedOverlay {
  const normalized = normalizeOverlay(input, 't12a-contacts');
  const actual = Object.keys(normalized.operations).sort();
  const expected = definitions.map((definition) => definition.id).sort();
  if (actual.length !== expected.length || actual.some((id, index) => id !== expected[index])) {
    throw new Error('contact overlay must contain exactly the operations');
  }
  for (const operationId of expected) {
    if (normalized.operations[operationId]?.requestBodySchema === undefined) {
      throw new Error(`contact overlay request body is missing: ${operationId}`);
    }
  }
  return normalized;
}

const defaultContactOverlay = normalizeContactOverlay();

function definitionWithOverlay(
  definition: ContactOperationDefinition,
  overlay: NormalizedOverlay,
): ContactOperationDefinition {
  const schema = overlayBodySchema(overlay, definition.id);
  return {
    ...definition,
    request: {
      ...definition.request,
      body: { ...definition.request.body, schema },
      inputSchema: inputSchemaFor(definition, schema),
    },
  };
}

export function composeContactRegistry(
  registry: Registry,
  overlayInput: unknown = contactOverlayProjection,
): Registry {
  const overlay = normalizeContactOverlay(overlayInput);
  const operations: Record<string, RegistryOperation> = { ...registry.operations };
  for (const definition of definitions.map((item) => definitionWithOverlay(item, overlay))) {
    const operation = operations[definition.id];
    if (operation === undefined) throw new Error(`contact operation is missing: ${definition.id}`);
    operations[definition.id] = composeContactOperation(operation, definition);
  }
  return { ...registry, operations };
}

export const composeContactsRegistry = composeContactRegistry;
export const composeContactMutationsRegistry = composeContactRegistry;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function assertArguments(value: unknown): Record<string, unknown> {
  if (!isRecord(value)) throw new TypeError('contact arguments are invalid');
  return value;
}

function assertSafeId(value: unknown, name: string): number {
  if (
    typeof value !== 'number' ||
    !Number.isSafeInteger(value) ||
    value < 1 ||
    value > MAX_SAFE_ID
  ) {
    throw new TypeError(`contact ${name} must be a positive safe integer`);
  }
  return value;
}

function compilePath(
  definition: ContactOperationDefinition,
  args: Record<string, unknown>,
): string {
  let path = definitionPath(definition);
  for (const parameter of definition.request.parameters) {
    if (parameter.location !== 'path') continue;
    if (!Object.hasOwn(args, parameter.name) || args[parameter.name] === undefined) {
      throw new TypeError(`contact path parameter ${parameter.name} is missing`);
    }
    path = path.replaceAll(
      `{${parameter.name}}`,
      encodeURIComponent(String(assertSafeId(args[parameter.name], parameter.name))),
    );
  }
  if (path.includes('{') || path.includes('}')) throw new TypeError('contact path is unresolved');
  return path;
}

function serializeBody(value: unknown): string {
  let serialized: string | undefined;
  try {
    serialized = JSON.stringify(value);
  } catch {
    throw new TypeError('contact request body cannot be serialized');
  }
  if (serialized === undefined) throw new TypeError('contact request body cannot be serialized');
  return serialized;
}

export function compileContactRequest(
  operationId: unknown,
  argumentsValue: unknown,
  accountId: AccountId,
  signal: AbortSignal,
  composedOperation?: RegistryOperation,
): TransportRequest {
  const definition = contactOperationDefinition(operationId);
  const inputSchema = composedOperation?.request.inputSchema ?? definition.request.inputSchema;
  const requestBody = composedOperation?.request.body ?? definition.request.body;
  const validation = validateJsonValue(argumentsValue, inputSchema);
  if (!validation.success) throw new TypeError('contact arguments are invalid');
  if (requestBody === null) throw new TypeError('contact request body is missing');
  const args = assertArguments(argumentsValue);
  if (!Object.hasOwn(args, 'body') || args['body'] === undefined) {
    throw new TypeError('contact request body is missing');
  }
  const method =
    composedOperation?.metadata.method ?? operationIdentityFromId(definition.id).method;
  if (method !== 'POST' && method !== 'PATCH') {
    throw new TypeError('contact operation method is not callable');
  }
  return {
    accountId,
    method,
    path: compilePath(definition, args),
    effect:
      composedOperation?.metadata.risk.effect ??
      (method === 'POST' ? 'create-or-action' : 'update'),
    operationId: definition.id,
    headers: {
      accept: composedOperation?.response?.mediaType ?? definition.response.mediaType,
      'content-type': requestBody.mediaType,
    },
    body: serializeBody(args['body']),
    signal,
  };
}

function mediaTypeMatches(actual: string | null, expected: string): boolean {
  if (actual === null) return false;
  const normalize = (value: string): string => value.split(';', 1)[0]?.trim().toLowerCase() ?? '';
  return normalize(actual) === normalize(expected);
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

export type ContactResponseCorrelation = {
  readonly count?: number;
  readonly requestIds?: readonly (string | undefined)[];
  readonly entityIds?: readonly number[];
};

function responseContacts(value: unknown): readonly Record<string, unknown>[] {
  if (!isRecord(value)) return [];
  const embedded = value['_embedded'];
  if (!isRecord(embedded) || !Array.isArray(embedded['contacts'])) return [];
  return embedded['contacts'].filter(isRecord);
}

function assertUnique(values: readonly (string | number)[], label: string): void {
  if (new Set(values).size !== values.length) throw new Error(`${label} are not unique`);
}

function requestIdOrdinal(value: string): number | undefined {
  if (!/^\d+$/u.test(value)) return undefined;
  const ordinal = Number(value);
  return Number.isSafeInteger(ordinal) ? ordinal : undefined;
}

function requestIdSlotKey(requestId: string | undefined, index: number): string {
  return requestId === undefined ? `missing:${index}` : `provided:${requestId}`;
}

function resolveRequestIdSlot(value: string, slots: readonly (string | undefined)[]): string {
  const exactIndex = slots.findIndex((requestId) => requestId === value);
  if (exactIndex >= 0) return requestIdSlotKey(slots[exactIndex], exactIndex);
  const ordinal = requestIdOrdinal(value);
  if (ordinal !== undefined && slots[ordinal] === undefined) {
    return requestIdSlotKey(undefined, ordinal);
  }
  throw new Error('contact response request IDs do not match the submitted batch');
}

function assertResponseCorrelation(
  value: unknown,
  correlation: ContactResponseCorrelation | undefined,
  single: boolean,
): void {
  if (single) {
    if (!isRecord(value)) throw new Error('contact single-update response is not an entity');
    if (correlation?.count !== undefined && correlation.count !== 1) {
      throw new Error('contact single-update response count does not match the submitted target');
    }
    if (correlation?.requestIds !== undefined && correlation.requestIds.length !== 0) {
      throw new Error('contact single-update request ID correlation is not applicable');
    }
    if (correlation?.entityIds !== undefined) {
      if (correlation.entityIds.length !== 1 || value['id'] !== correlation.entityIds[0]) {
        throw new Error('contact single-update response ID does not match the submitted target');
      }
    }
    return;
  }

  const items = responseContacts(value);
  const responseIds = items
    .map((item) => item['id'])
    .filter((item): item is number => typeof item === 'number');
  assertUnique(responseIds, 'contact response IDs');
  const expectedCount =
    correlation?.count ?? correlation?.requestIds?.length ?? correlation?.entityIds?.length;
  if (expectedCount !== undefined && items.length !== expectedCount) {
    throw new Error('contact response item count does not match the submitted batch');
  }
  const requestIdSlots =
    correlation?.requestIds !== undefined ||
    (correlation?.entityIds === undefined && correlation?.count !== undefined)
      ? Array.from({ length: expectedCount ?? 0 }, (_, index) => correlation?.requestIds?.[index])
      : undefined;
  if (requestIdSlots !== undefined) {
    const expectedSlotKeys = requestIdSlots.map(requestIdSlotKey);
    assertUnique(expectedSlotKeys, 'contact request IDs');
    const actualSlotKeys: string[] = [];
    let missingResponseCount = 0;
    for (const item of items) {
      const requestId = item['request_id'];
      if (typeof requestId !== 'string') {
        missingResponseCount += 1;
        continue;
      }
      actualSlotKeys.push(resolveRequestIdSlot(requestId, requestIdSlots));
    }
    assertUnique(actualSlotKeys, 'contact response request IDs');
    const unmatchedMissingSlots = expectedSlotKeys.filter(
      (slot) => slot.startsWith('missing:') && !actualSlotKeys.includes(slot),
    );
    if (missingResponseCount !== unmatchedMissingSlots.length) {
      throw new Error('contact response request ID fallback is ambiguous');
    }
    if (missingResponseCount > 1) {
      throw new Error('contact response request ID fallback is ambiguous');
    }
    actualSlotKeys.push(...unmatchedMissingSlots);
    if (
      actualSlotKeys.length !== expectedSlotKeys.length ||
      expectedSlotKeys.some((slot) => !actualSlotKeys.includes(slot))
    ) {
      throw new Error('contact response request IDs do not match the submitted batch');
    }
  }
  if (correlation?.entityIds !== undefined) {
    if (
      responseIds.length !== items.length ||
      responseIds.length !== correlation.entityIds.length ||
      new Set(correlation.entityIds).size !== correlation.entityIds.length ||
      responseIds.some((id) => !correlation.entityIds?.includes(id))
    ) {
      throw new Error('contact response entity IDs do not match the submitted target');
    }
  }
}

function requestCorrelation(
  operationId: OperationId,
  argumentsValue: unknown,
): ContactResponseCorrelation | undefined {
  if (!isRecord(argumentsValue)) return undefined;
  const identity = operationIdentityFromId(operationId);
  const body = argumentsValue['body'];
  if (identity.method === 'POST' && Array.isArray(body)) {
    const requestIds = body.filter(isRecord).map((item) => {
      const requestId = item['request_id'];
      return typeof requestId === 'string' ? requestId : undefined;
    });
    return { count: body.length, requestIds };
  }
  if (identity.method !== 'PATCH') return undefined;
  if (Array.isArray(body)) {
    const entityIds = body
      .filter(isRecord)
      .map((item) => item['id'])
      .filter((item): item is number => typeof item === 'number');
    return { count: body.length, entityIds };
  }
  if (identity.path.endsWith('/{id}') && typeof argumentsValue['id'] === 'number') {
    return { count: 1, entityIds: [argumentsValue['id']] };
  }
  return undefined;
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

export function parseContactResponse(
  operationId: unknown,
  response: BoundedHttpResponse,
  correlation?: ContactResponseCorrelation,
): ResultEnvelope {
  const definition = contactOperationDefinition(operationId);
  const identity = operationIdentityFromId(definition.id);
  const single = identity.path.endsWith('/{id}');
  const error = responseError(response);
  if (error !== undefined) return errorResult(definition.id, error);
  if (response.body.byteLength === 0) {
    return invalidMutationResponse(definition.id, response, 'empty-mutation-response');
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
  const validation = contactResponseValidators[definition.id]?.(value);
  if (validation === undefined || !validation.success) {
    return invalidMutationResponse(definition.id, response, 'response-schema-invalid');
  }
  try {
    assertResponseCorrelation(value, correlation, single);
  } catch {
    return invalidMutationResponse(definition.id, response, 'response-correlation-invalid');
  }
  const parsed = JsonValueSchema.safeParse(value);
  if (!parsed.success) {
    return invalidMutationResponse(definition.id, response, 'response-value-invalid');
  }
  return successResult(definition.id, parsed.data);
}

function validatedMaxBatchSize(options: ContactHandlerOptions | undefined): number {
  const value = options?.maxBatchSize ?? DEFAULT_CONTACTS_BATCH_MAX;
  if (!Number.isSafeInteger(value) || value < 1 || value > PROJECT_CONTACTS_BATCH_MAX) {
    throw new TypeError(`contact batch max must be between 1 and ${PROJECT_CONTACTS_BATCH_MAX}`);
  }
  return value;
}

export function createContactWorkflowHandlers(
  transport: ExecutorTransport,
  options?: ContactHandlerOptions,
  composedRegistry?: Registry,
): ContactWorkflowHandlers {
  const maximum = validatedMaxBatchSize(options);
  const handlers: Record<string, CustomWorkflowHandler> = {};
  for (const definition of definitions) {
    handlers[definition.id] = async ({
      arguments: argumentsValue,
      accountId,
      signal,
      observer,
    }) => {
      const args = assertArguments(argumentsValue);
      if (Array.isArray(args['body']) && args['body'].length > maximum) {
        throw new TypeError(`contact batch contains more than ${maximum} items`);
      }
      const composedOperation = composedRegistry?.operations[definition.id];
      const request = compileContactRequest(
        definition.id,
        argumentsValue,
        accountId,
        signal,
        composedOperation,
      );
      const responseCorrelation = requestCorrelation(definition.id, argumentsValue);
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
          result: parseContactResponse(definition.id, response, responseCorrelation),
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

export const createContactsWorkflowHandlers = createContactWorkflowHandlers;
export const createContactMutationWorkflowHandlers = createContactWorkflowHandlers;

export type ContactComposition = {
  readonly registry: Registry;
  readonly customWorkflowHandlers: ContactWorkflowHandlers;
  readonly mutationFieldExtractors: MutationFieldExtractors;
};
export type ContactsComposition = ContactComposition;

export function composeContacts(
  registry: Registry,
  transport: ExecutorTransport,
  options?: ContactHandlerOptions,
  overlayInput: unknown = contactOverlayProjection,
): ContactComposition {
  const composedRegistry = composeContactRegistry(registry, overlayInput);
  return Object.freeze({
    registry: composedRegistry,
    customWorkflowHandlers: createContactWorkflowHandlers(transport, options, composedRegistry),
    mutationFieldExtractors: contactMutationFieldExtractors,
  });
}

export const composeContactMutations = composeContacts;
export const composeContactsMutations = composeContacts;
export const composeContact = composeContacts;

export const contactOverlay = defaultContactOverlay;
