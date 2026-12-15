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
  companiesCreateBodySchema,
  companiesUpdateBodySchema,
  companiesUpdateByIdBodySchema,
  companyOverlayProjection,
  companyResponseCustomFieldsSchema,
  companyResponseProperties,
} from './overlay.js';

export const COMPANIES_BATCH_MAX = 50;
export const DEFAULT_COMPANIES_BATCH_MAX = COMPANIES_BATCH_MAX;
export const PROJECT_COMPANIES_BATCH_MAX = COMPANIES_BATCH_MAX;

const MAX_SAFE_ID = Number.MAX_SAFE_INTEGER;
const JSON_MEDIA_TYPE = 'application/json';
const HAL_JSON_MEDIA_TYPE = 'application/hal+json';
const GENERATED_REQUEST_ID_PREFIX = 'amocli-t12b-';

export const companiesCreateId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'POST',
  path: '/api/v4/companies',
});
export const companiesUpdateId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'PATCH',
  path: '/api/v4/companies',
});
export const companiesUpdateByIdId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'PATCH',
  path: '/api/v4/companies/{id}',
});

export const companyMutationFieldExtractors: Readonly<Record<string, MutationFieldExtractor>> =
  Object.freeze({
    [companiesCreateId]: collectBodyMutatedFieldPaths,
    [companiesUpdateId]: collectBodyMutatedFieldPaths,
    [companiesUpdateByIdId]: collectBodyMutatedFieldPaths,
  });
export const companiesMutationFieldExtractors = companyMutationFieldExtractors;
export const mutationFieldExtractors: MutationFieldExtractors = companyMutationFieldExtractors;

export const companyCreateId = companiesCreateId;
export const companyUpdateId = companiesUpdateId;
export const companyUpdateByIdId = companiesUpdateByIdId;

export const companyOperationIds = Object.freeze({
  Companies_create: companiesCreateId,
  Companies_update: companiesUpdateId,
  Companies_updateById: companiesUpdateByIdId,
});
export const companiesOperationIds = companyOperationIds;

export type CompanyOperationDefinition = {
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

export type CompanyResponseValidator = (value: unknown) => ValidationResult;
export type CompanyWorkflowHandlers = Readonly<Record<string, CustomWorkflowHandler>>;
export type CompaniesWorkflowHandlers = CompanyWorkflowHandlers;
export type CompanyHandlerOptions = { readonly maxBatchSize?: number };
export type CompaniesHandlerOptions = CompanyHandlerOptions;

const positiveIdSchema: JsonSchema = {
  type: 'integer',
  format: 'int64',
  minimum: 1,
  maximum: MAX_SAFE_ID,
};

const responseItemProperties: Readonly<Record<string, JsonSchema>> = {
  ...companyResponseProperties,
  custom_fields_values: companyResponseCustomFieldsSchema,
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

function jsonBody(schema: JsonSchema): CompanyOperationDefinition['request']['body'] {
  return {
    required: true,
    mediaType: JSON_MEDIA_TYPE,
    schema,
    rawBodyUnwrapped: false,
  };
}

function inputSchemaFor(
  definition: Pick<CompanyOperationDefinition, 'request'>,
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

function halCompanyResponse(itemSchema: JsonSchema): RegistryResponseProjection {
  return {
    mediaType: HAL_JSON_MEDIA_TYPE,
    schema: {
      type: 'object',
      properties: {
        _embedded: {
          type: 'object',
          properties: {
            companies: {
              type: 'array',
              minItems: 1,
              items: itemSchema,
            },
          },
          required: ['companies'],
          additionalProperties: true,
        },
        _links: { type: 'object', additionalProperties: true },
      },
      required: ['_embedded'],
      additionalProperties: true,
    },
  };
}

function entityCompanyResponse(itemSchema: JsonSchema): RegistryResponseProjection {
  return {
    mediaType: HAL_JSON_MEDIA_TYPE,
    schema: itemSchema,
  };
}

const definitions: readonly CompanyOperationDefinition[] = [
  {
    id: companiesCreateId,
    request: {
      parameters: [],
      body: jsonBody(companiesCreateBodySchema),
      inputSchema: objectSchema({ body: companiesCreateBodySchema }, ['body']),
    },
    response: halCompanyResponse(createResponseItemSchema),
  },
  {
    id: companiesUpdateId,
    request: {
      parameters: [],
      body: jsonBody(companiesUpdateBodySchema),
      inputSchema: objectSchema({ body: companiesUpdateBodySchema }, ['body']),
    },
    response: halCompanyResponse(updateResponseItemSchema),
  },
  {
    id: companiesUpdateByIdId,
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
      body: jsonBody(companiesUpdateByIdBodySchema),
      inputSchema: objectSchema({ body: companiesUpdateByIdBodySchema, id: positiveIdSchema }, [
        'body',
        'id',
      ]),
    },
    response: entityCompanyResponse(updateResponseItemSchema),
  },
];

function keyed<T extends { readonly id: string }>(
  items: readonly T[],
): Readonly<Record<string, T>> {
  const result: Record<string, T> = {};
  for (const item of items) result[item.id] = item;
  return Object.freeze(result);
}

export const companyOperationDefinitions = keyed(definitions);
export const companiesOperationDefinitions = companyOperationDefinitions;
export const companyMutationOperationDefinitions = companyOperationDefinitions;

export const companyArgumentSchemas = Object.freeze(
  Object.fromEntries(
    definitions.map((definition) => [definition.id, definition.request.inputSchema]),
  ),
) as Readonly<Record<string, JsonSchema>>;
export const companiesArgumentSchemas = companyArgumentSchemas;

export const companyResponseValidators = Object.freeze(
  Object.fromEntries(
    definitions.map((definition) => [
      definition.id,
      (value: unknown) => validateJsonValue(value, definition.response.schema),
    ]),
  ),
) as Readonly<Record<string, CompanyResponseValidator>>;
export const companiesResponseValidators = companyResponseValidators;

export function companyOperationDefinition(operationId: unknown): CompanyOperationDefinition {
  const parsed = OperationIdSchema.safeParse(operationId);
  if (!parsed.success) throw new TypeError('company operation ID is invalid');
  const definition = companyOperationDefinitions[parsed.data];
  if (definition === undefined) {
    throw new TypeError(`company operation is not defined: ${parsed.data}`);
  }
  return definition;
}

export const companiesOperationDefinition = companyOperationDefinition;

function definitionPath(definition: CompanyOperationDefinition): string {
  return operationIdentityFromId(definition.id).path;
}

export function composeCompanyOperation(
  operation: RegistryOperation,
  definition: CompanyOperationDefinition,
): RegistryOperation {
  if (operation.metadata.id !== definition.id) {
    throw new Error(`company operation definition does not match ${operation.metadata.id}`);
  }
  const identity = operationIdentityFromId(definition.id);
  if (
    operation.metadata.family !== 'companies' ||
    operation.metadata.method !== identity.method ||
    operation.metadata.path !== definitionPath(definition)
  ) {
    throw new Error(`company operation has incompatible metadata: ${definition.id}`);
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
  if (schema === undefined) {
    throw new Error(`company overlay request body is missing: ${operationId}`);
  }
  return schema;
}

export function normalizeCompanyOverlay(
  input: unknown = companyOverlayProjection,
): NormalizedOverlay {
  const normalized = normalizeOverlay(input, 't12b-companies');
  const actual = Object.keys(normalized.operations).sort();
  const expected = definitions.map((definition) => definition.id).sort();
  if (actual.length !== expected.length || actual.some((id, index) => id !== expected[index])) {
    throw new Error('company overlay must contain exactly the operations');
  }
  for (const operationId of expected) {
    if (normalized.operations[operationId]?.requestBodySchema === undefined) {
      throw new Error(`company overlay request body is missing: ${operationId}`);
    }
  }
  return normalized;
}

const defaultCompanyOverlay = normalizeCompanyOverlay();

function definitionWithOverlay(
  definition: CompanyOperationDefinition,
  overlay: NormalizedOverlay,
): CompanyOperationDefinition {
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

export function composeCompanyRegistry(
  registry: Registry,
  overlayInput: unknown = companyOverlayProjection,
): Registry {
  const overlay = normalizeCompanyOverlay(overlayInput);
  const operations: Record<string, RegistryOperation> = { ...registry.operations };
  for (const definition of definitions.map((item) => definitionWithOverlay(item, overlay))) {
    const operation = operations[definition.id];
    if (operation === undefined) throw new Error(`company operation is missing: ${definition.id}`);
    operations[definition.id] = composeCompanyOperation(operation, definition);
  }
  return { ...registry, operations };
}

export const composeCompaniesRegistry = composeCompanyRegistry;
export const composeCompanyMutationsRegistry = composeCompanyRegistry;
export const composeCompaniesMutationsRegistry = composeCompanyRegistry;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function assertArguments(value: unknown): Record<string, unknown> {
  if (!isRecord(value)) throw new TypeError('company arguments are invalid');
  return value;
}

function assertSafeId(value: unknown, name: string): number {
  if (
    typeof value !== 'number' ||
    !Number.isSafeInteger(value) ||
    value < 1 ||
    value > MAX_SAFE_ID
  ) {
    throw new TypeError(`company ${name} must be a positive safe integer`);
  }
  return value;
}

function compilePath(
  definition: CompanyOperationDefinition,
  args: Record<string, unknown>,
): string {
  let path = definitionPath(definition);
  for (const parameter of definition.request.parameters) {
    if (parameter.location !== 'path') continue;
    if (!Object.hasOwn(args, parameter.name) || args[parameter.name] === undefined) {
      throw new TypeError(`company path parameter ${parameter.name} is missing`);
    }
    path = path.replaceAll(
      `{${parameter.name}}`,
      encodeURIComponent(String(assertSafeId(args[parameter.name], parameter.name))),
    );
  }
  if (path.includes('{') || path.includes('}')) throw new TypeError('company path is unresolved');
  return path;
}

function serializeBody(value: unknown): string {
  let serialized: string | undefined;
  try {
    serialized = JSON.stringify(value);
  } catch {
    throw new TypeError('company request body cannot be serialized');
  }
  if (serialized === undefined) throw new TypeError('company request body cannot be serialized');
  return serialized;
}

function correlateCompanyArguments(
  argumentsValue: unknown,
  schema: JsonSchema,
): {
  readonly arguments: Record<string, unknown>;
  readonly requestIds: readonly CompanyRequestIdCorrelation[];
} {
  const validation = validateJsonValue(argumentsValue, schema);
  if (!validation.success) throw new TypeError('company arguments are invalid');
  const args = assertArguments(argumentsValue);
  const body = args['body'];
  if (!Array.isArray(body)) throw new TypeError('company request body is invalid');

  const requestIds: CompanyRequestIdCorrelation[] = [];
  const seen = new Set<string>();
  const correlatedBody = body.map((item, index) => {
    if (!isRecord(item)) throw new TypeError('company request item is invalid');
    const provided = item['request_id'] !== undefined;
    const requestId = provided ? item['request_id'] : `${GENERATED_REQUEST_ID_PREFIX}${index + 1}`;
    if (typeof requestId !== 'string' || requestId.length === 0) {
      throw new TypeError('company request_id is invalid');
    }
    if (seen.has(requestId)) throw new TypeError('company request_id values must be unique');
    seen.add(requestId);
    requestIds.push({ requestId, provided });
    return provided ? item : { ...item, request_id: requestId };
  });

  return { arguments: { ...args, body: correlatedBody }, requestIds };
}

export function compileCompanyRequest(
  operationId: unknown,
  argumentsValue: unknown,
  accountId: AccountId,
  signal: AbortSignal,
  composedOperation?: RegistryOperation,
): TransportRequest {
  const definition = companyOperationDefinition(operationId);
  const inputSchema = composedOperation?.request.inputSchema ?? definition.request.inputSchema;
  const requestBody = composedOperation?.request.body ?? definition.request.body;
  if (requestBody === null) throw new TypeError('company request body is missing');
  const method =
    composedOperation?.metadata.method ?? operationIdentityFromId(definition.id).method;
  if (method !== 'POST' && method !== 'PATCH') {
    throw new TypeError('company operation method is not callable');
  }
  const correlated =
    method === 'POST'
      ? correlateCompanyArguments(argumentsValue, inputSchema)
      : (() => {
          const validation = validateJsonValue(argumentsValue, inputSchema);
          if (!validation.success) throw new TypeError('company arguments are invalid');
          const args = assertArguments(argumentsValue);
          if (!Object.hasOwn(args, 'body') || args['body'] === undefined) {
            throw new TypeError('company request body is missing');
          }
          return { arguments: args, requestIds: [] as readonly CompanyRequestIdCorrelation[] };
        })();
  const args = correlated.arguments;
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

export type CompanyRequestIdCorrelation = {
  readonly requestId: string;
  readonly provided: boolean;
};

export type CompanyResponseCorrelation = {
  readonly count?: number;
  readonly requestIds?: readonly (CompanyRequestIdCorrelation | string | undefined)[];
  readonly entityIds?: readonly number[];
};

function responseCompanies(value: unknown): readonly Record<string, unknown>[] {
  if (!isRecord(value)) return [];
  const embedded = value['_embedded'];
  if (!isRecord(embedded) || !Array.isArray(embedded['companies'])) return [];
  return embedded['companies'].filter(isRecord);
}

function assertUnique(values: readonly (string | number)[], label: string): void {
  if (new Set(values).size !== values.length) throw new Error(`${label} are not unique`);
}

function submittedRequestId(
  value: CompanyRequestIdCorrelation | string | undefined,
  position: number,
): CompanyRequestIdCorrelation {
  if (typeof value === 'string') return { requestId: value, provided: true };
  if (value === undefined) {
    return {
      requestId: `${GENERATED_REQUEST_ID_PREFIX}${position + 1}`,
      provided: false,
    };
  }
  if (
    typeof value.requestId !== 'string' ||
    value.requestId.length === 0 ||
    typeof value.provided !== 'boolean'
  ) {
    throw new Error('company request ID correlation is invalid');
  }
  if (!value.provided && value.requestId !== `${GENERATED_REQUEST_ID_PREFIX}${position + 1}`) {
    throw new Error('company generated request ID correlation is invalid');
  }
  return value;
}

function companyRequestIdOrdinal(value: string): number | undefined {
  if (!/^\d+$/u.test(value)) return undefined;
  const ordinal = Number(value);
  return Number.isSafeInteger(ordinal) ? ordinal : undefined;
}

function resolveCompanyRequestId(
  value: unknown,
  slots: readonly CompanyRequestIdCorrelation[],
): string {
  if (typeof value !== 'string') throw new Error('company response request ID is missing');
  const exact = slots.find((slot) => slot.requestId === value);
  if (exact !== undefined) return exact.requestId;
  const ordinal = companyRequestIdOrdinal(value);
  if (ordinal !== undefined && slots[ordinal] !== undefined && !slots[ordinal].provided) {
    return slots[ordinal].requestId;
  }
  throw new Error('company response request IDs do not match the submitted batch');
}

function pairKey(entityId: number, requestId: string): string {
  return `${entityId}\u0000${requestId}`;
}

function assertResponseCorrelation(
  value: unknown,
  correlation: CompanyResponseCorrelation | undefined,
  requireRequestIds: boolean,
  single: boolean,
): void {
  if (single) {
    if (!isRecord(value)) throw new Error('company single-update response is not an entity');
    if (correlation?.count !== undefined && correlation.count !== 1) {
      throw new Error('company single-update response count does not match the submitted target');
    }
    if (correlation?.requestIds !== undefined && correlation.requestIds.length !== 0) {
      throw new Error('company single-update request ID correlation is not applicable');
    }
    if (correlation?.entityIds !== undefined) {
      if (correlation.entityIds.length !== 1 || value['id'] !== correlation.entityIds[0]) {
        throw new Error('company single-update response ID does not match the submitted target');
      }
    }
    return;
  }

  const items = responseCompanies(value);
  const responseIds = items
    .map((item) => item['id'])
    .filter((item): item is number => typeof item === 'number');
  assertUnique(responseIds, 'company response IDs');
  const expectedCount =
    correlation?.count ?? correlation?.requestIds?.length ?? correlation?.entityIds?.length;
  if (expectedCount !== undefined && items.length !== expectedCount) {
    throw new Error('company response item count does not match the submitted batch');
  }

  if (correlation?.entityIds !== undefined) {
    assertUnique(correlation.entityIds, 'company submitted entity IDs');
    if (
      responseIds.length !== items.length ||
      responseIds.length !== correlation.entityIds.length ||
      responseIds.some((id) => !correlation.entityIds?.includes(id))
    ) {
      throw new Error('company response entity IDs do not match the submitted set');
    }
  }

  const requestIdsRequired = correlation?.requestIds !== undefined || requireRequestIds;
  if (!requestIdsRequired) return;
  if (correlation === undefined) throw new Error('company request ID correlation is missing');
  const expectedRequestIds = Array.from({ length: expectedCount ?? 0 }, (_, position) =>
    submittedRequestId(correlation.requestIds?.[position], position),
  );
  assertUnique(
    expectedRequestIds.map(({ requestId }) => requestId),
    'company request IDs',
  );
  const responseRequestIds = items.map((item) =>
    resolveCompanyRequestId(item['request_id'], expectedRequestIds),
  );
  assertUnique(responseRequestIds, 'company response request IDs');
  if (
    responseRequestIds.length !== expectedRequestIds.length ||
    expectedRequestIds.some(({ requestId }) => !responseRequestIds.includes(requestId))
  ) {
    throw new Error('company response request IDs do not match the submitted set');
  }
  if (correlation.entityIds !== undefined) {
    if (correlation.entityIds.length !== expectedRequestIds.length) {
      throw new Error('company ID/request ID correlation lengths do not match');
    }
    const expectedPairs = new Set(
      correlation.entityIds.map((entityId, index) =>
        pairKey(entityId, expectedRequestIds[index]!.requestId),
      ),
    );
    const actualPairs = new Set(
      items.map((item, index) => pairKey(responseIds[index]!, responseRequestIds[index]!)),
    );
    if (
      expectedPairs.size !== actualPairs.size ||
      [...expectedPairs].some((pair) => !actualPairs.has(pair))
    ) {
      throw new Error('company response ID/request ID pairs do not match the submitted batch');
    }
  }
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

export function parseCompanyResponse(
  operationId: unknown,
  response: BoundedHttpResponse,
  correlation?: CompanyResponseCorrelation,
): ResultEnvelope {
  const definition = companyOperationDefinition(operationId);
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
  const validation = companyResponseValidators[definition.id]?.(value);
  if (validation === undefined || !validation.success) {
    return invalidMutationResponse(definition.id, response, 'response-schema-invalid');
  }
  try {
    assertResponseCorrelation(value, correlation, identity.method === 'POST', single);
  } catch {
    return invalidMutationResponse(definition.id, response, 'response-correlation-invalid');
  }
  const parsed = JsonValueSchema.safeParse(value);
  if (!parsed.success) {
    return invalidMutationResponse(definition.id, response, 'response-value-invalid');
  }
  return successResult(definition.id, parsed.data);
}

function companyRequestCorrelation(
  operationId: OperationId,
  argumentsValue: unknown,
): CompanyResponseCorrelation | undefined {
  if (!isRecord(argumentsValue)) return undefined;
  const identity = operationIdentityFromId(operationId);
  const body = argumentsValue['body'];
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

function validatedMaxBatchSize(options: CompanyHandlerOptions | undefined): number {
  const value = options?.maxBatchSize ?? DEFAULT_COMPANIES_BATCH_MAX;
  if (!Number.isSafeInteger(value) || value < 1 || value > PROJECT_COMPANIES_BATCH_MAX) {
    throw new TypeError(`company batch max must be between 1 and ${PROJECT_COMPANIES_BATCH_MAX}`);
  }
  return value;
}

export function createCompanyWorkflowHandlers(
  transport: ExecutorTransport,
  options?: CompanyHandlerOptions,
  composedRegistry?: Registry,
): CompanyWorkflowHandlers {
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
        throw new TypeError(`company batch contains more than ${maximum} items`);
      }
      const composedOperation = composedRegistry?.operations[definition.id];
      const identity = operationIdentityFromId(definition.id);
      const correlated =
        identity.method === 'POST'
          ? correlateCompanyArguments(
              argumentsValue,
              composedOperation?.request.inputSchema ?? definition.request.inputSchema,
            )
          : undefined;
      const effectiveArguments = correlated?.arguments ?? argumentsValue;
      const request = compileCompanyRequest(
        definition.id,
        effectiveArguments,
        accountId,
        signal,
        composedOperation,
      );
      const responseCorrelation =
        correlated === undefined
          ? companyRequestCorrelation(definition.id, effectiveArguments)
          : {
              count: correlated.requestIds.length,
              requestIds: correlated.requestIds.map((item) => ({ ...item })),
            };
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
          result: parseCompanyResponse(definition.id, response, responseCorrelation),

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

export const createCompaniesWorkflowHandlers = createCompanyWorkflowHandlers;
export const createCompanyMutationWorkflowHandlers = createCompanyWorkflowHandlers;
export const createCompaniesMutationWorkflowHandlers = createCompanyWorkflowHandlers;

export type CompanyComposition = {
  readonly registry: Registry;
  readonly customWorkflowHandlers: CompanyWorkflowHandlers;
  readonly mutationFieldExtractors: MutationFieldExtractors;
};
export type CompaniesComposition = CompanyComposition;

export function composeCompanies(
  registry: Registry,
  transport: ExecutorTransport,
  options?: CompanyHandlerOptions,
  overlayInput: unknown = companyOverlayProjection,
): CompanyComposition {
  const composedRegistry = composeCompanyRegistry(registry, overlayInput);
  return Object.freeze({
    registry: composedRegistry,
    customWorkflowHandlers: createCompanyWorkflowHandlers(transport, options, composedRegistry),
    mutationFieldExtractors: companyMutationFieldExtractors,
  });
}

export const composeCompanyMutations = composeCompanies;
export const composeCompaniesMutations = composeCompanies;
export const composeCompany = composeCompanies;

export const companyOverlay = defaultCompanyOverlay;
