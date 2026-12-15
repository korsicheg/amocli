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
  WIDGETS_MAX_ARRAY_ITEMS,
  WIDGETS_MAX_CODE_LENGTH,
  WIDGETS_MAX_DEPTH,
  WIDGETS_MAX_LINK_PROPERTIES,
  WIDGETS_MAX_OBJECT_PROPERTIES,
  WIDGETS_MAX_PROPERTY_NAME_LENGTH,
  WIDGETS_MAX_SETTINGS_TEMPLATE_ITEMS,
  WIDGETS_MAX_TEXT_LENGTH,
  widgetsCodeSchema,
  widgetsGetByCodeId,
  widgetsInstallId,
  widgetsListId,
  widgetsLimitSchema,
  widgetsOverlayProjection,
  widgetsPageSchema,
  widgetsOpaqueObjectSchema,
  widgetsUninstallId,
} from './overlay.js';

export {
  WIDGETS_COLLECTION_MAX,
  WIDGETS_MAX_ARRAY_ITEMS,
  WIDGETS_MAX_CODE_LENGTH,
  WIDGETS_MAX_DEPTH,
  WIDGETS_MAX_RESPONSE_ITEMS,
  WIDGETS_PATH,
  WIDGETS_MAX_LINK_PROPERTIES,
  WIDGETS_MAX_LIST_LIMIT,
  WIDGETS_MAX_OBJECT_PROPERTIES,
  WIDGETS_MAX_PAGE,
  WIDGETS_MAX_PROPERTY_NAME_LENGTH,
  WIDGETS_MAX_SETTINGS_TEMPLATE_ITEMS,
  WIDGETS_MAX_TEXT_LENGTH,
  Widgets_getByCode,
  Widgets_install,
  Widgets_list,
  Widgets_uninstall,
  widgetGetByCodeId,
  widgetInstallId,
  widgetListId,
  widgetOperationIds,
  widgetOverlay,
  widgetOverlayOperations,
  widgetOverlayProjection,
  widgetUninstallId,
  widgetsCodeSchema,
  widgetsGetByCodeId,
  widgetsInstallBodySchema,
  widgetsInstallRequestBodySchema,
  widgetsInstallId,
  widgetsListId,
  widgetsLimitSchema,
  widgetsOperationIds,
  widgetsOverlayOperations,
  widgetsOverlayProjection,
  widgetsPageSchema,
  widgetsOpaqueObjectSchema,
  widgetsUninstallId,
} from './overlay.js';

const MAX_SAFE_ID = Number.MAX_SAFE_INTEGER;
const MAX_INT32 = 2_147_483_647;
const MAX_WIDGET_VALUE_NODES = 20_000;
const JSON_MEDIA_TYPE = 'application/json';

export const widgetsPositiveIdSchema: JsonSchema = {
  type: 'integer',
  format: 'int64',
  minimum: 1,
  maximum: MAX_SAFE_ID,
};

export const widgetsVersionSchema: JsonSchema = {
  anyOf: [
    { type: 'string', maxLength: WIDGETS_MAX_TEXT_LENGTH },
    { type: 'integer', format: 'int32', minimum: -2_147_483_648, maximum: MAX_INT32 },
    { type: 'null' },
  ],
};

export const widgetsRatingSchema: JsonSchema = {
  anyOf: [
    { type: 'string', maxLength: WIDGETS_MAX_TEXT_LENGTH },
    { type: 'number' },
    { type: 'null' },
  ],
};

export const widgetsClientUuidSchema: JsonSchema = {
  anyOf: [{ type: 'string', maxLength: WIDGETS_MAX_CODE_LENGTH }, { type: 'null' }],
};

export const widgetsSettingsTemplateItemSchema: JsonSchema = {
  type: 'object',
  properties: {
    key: { type: 'string', maxLength: WIDGETS_MAX_TEXT_LENGTH },
    name: { type: 'string', maxLength: WIDGETS_MAX_TEXT_LENGTH },
    type: { type: 'string', maxLength: WIDGETS_MAX_TEXT_LENGTH },
    is_required: { type: 'boolean' },
  },
  required: [],
  additionalProperties: true,
  maxProperties: WIDGETS_MAX_OBJECT_PROPERTIES,
};

export const widgetsSettingsTemplateSchema: JsonSchema = {
  type: 'array',
  maxItems: WIDGETS_MAX_SETTINGS_TEMPLATE_ITEMS,
  items: widgetsSettingsTemplateItemSchema,
};

const widgetsLinksSchema: JsonSchema = {
  type: 'object',
  maxProperties: WIDGETS_MAX_LINK_PROPERTIES,
  additionalProperties: true,
};

export const widgetsSettingsSchema: JsonSchema = {
  anyOf: [widgetsOpaqueObjectSchema, { type: 'null' }],
};

const widgetResponseProperties: Readonly<Record<string, JsonSchema>> = {
  _links: widgetsLinksSchema,
  client_uuid: widgetsClientUuidSchema,
  code: { type: 'string', maxLength: WIDGETS_MAX_CODE_LENGTH },
  id: widgetsPositiveIdSchema,
  is_active_in_account: { type: 'boolean' },
  is_crm_template: { type: 'boolean' },
  is_lead_source: { type: 'boolean' },
  is_work_with_dp: { type: 'boolean' },
  pipeline_id: { anyOf: [widgetsPositiveIdSchema, { type: 'null' }] },
  rating: widgetsRatingSchema,
  settings: widgetsSettingsSchema,
  settings_template: widgetsSettingsTemplateSchema,
  version: widgetsVersionSchema,
};

export const widgetsResponseSchema: JsonSchema = {
  type: 'object',
  properties: widgetResponseProperties,
  required: [],
  additionalProperties: true,
  maxProperties: WIDGETS_MAX_OBJECT_PROPERTIES,
};
export const widgetResponseSchema = widgetsResponseSchema;

const widgetsEmbeddedSchema: JsonSchema = {
  type: 'object',
  properties: {
    widgets: {
      type: 'array',
      minItems: 0,
      maxItems: WIDGETS_MAX_ARRAY_ITEMS,
      items: widgetsResponseSchema,
    },
  },
  required: [],
  additionalProperties: true,
  maxProperties: WIDGETS_MAX_OBJECT_PROPERTIES,
};

export const widgetsListResponseSchema: JsonSchema = {
  type: 'object',
  properties: {
    _embedded: widgetsEmbeddedSchema,
    _links: widgetsLinksSchema,
    _page: widgetsPageSchema,
  },
  required: [],
  additionalProperties: true,
  maxProperties: WIDGETS_MAX_OBJECT_PROPERTIES,
};
export const widgetListResponseSchema = widgetsListResponseSchema;

export const widgetsEmptyResponseSchema: JsonSchema = {
  type: 'object',
  properties: {
    _embedded: widgetsOpaqueObjectSchema,
    _links: widgetsLinksSchema,
  },
  required: [],
  additionalProperties: true,
  maxProperties: WIDGETS_MAX_OBJECT_PROPERTIES,
};
export const widgetEmptyResponseSchema = widgetsEmptyResponseSchema;

const widgetsEntityResponse: RegistryResponseProjection = {
  mediaType: JSON_MEDIA_TYPE,
  schema: widgetsResponseSchema,
};
const widgetsListResponse: RegistryResponseProjection = {
  mediaType: JSON_MEDIA_TYPE,
  schema: widgetsListResponseSchema,
};
const widgetsEmptyResponse: RegistryResponseProjection = {
  mediaType: JSON_MEDIA_TYPE,
  schema: widgetsEmptyResponseSchema,
};
export const widgetsListResponseProjection = widgetsListResponse;
export const widgetsEntityResponseProjection = widgetsEntityResponse;
export const widgetsEmptyResponseProjection = widgetsEmptyResponse;

export type WidgetOperationDefinition = {
  readonly id: OperationId;
  readonly request: {
    readonly parameters: readonly RegistryParameter[];
    readonly body: RegistryRequestBody | null;
    readonly inputSchema: JsonSchema;
  };
  readonly response: RegistryResponseProjection;
  readonly risk: RiskClassification;
};
export type WidgetsOperationDefinition = WidgetOperationDefinition;
export type WidgetResponseValidator = (value: unknown) => ValidationResult;
export type WidgetsResponseValidator = WidgetResponseValidator;
export type WidgetWorkflowHandlers = Readonly<Record<string, CustomWorkflowHandler>>;
export type WidgetsWorkflowHandlers = WidgetWorkflowHandlers;
export type WidgetHandlerOptions = Record<never, never>;
export type WidgetsHandlerOptions = WidgetHandlerOptions;

function objectSchema(
  properties: Readonly<Record<string, JsonSchema>>,
  required: readonly string[] = [],
  additionalProperties: JsonSchema = false,
  maxProperties?: number,
): JsonSchema {
  return {
    type: 'object',
    properties,
    required,
    additionalProperties,
    ...(maxProperties === undefined ? {} : { maxProperties }),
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

function keyed<T extends { readonly id: string }>(
  items: readonly T[],
): Readonly<Record<string, T>> {
  const result: Record<string, T> = {};
  for (const item of items) result[item.id] = item;
  return Object.freeze(result);
}

const ownedOperationIds = [widgetsListId, widgetsGetByCodeId, widgetsInstallId, widgetsUninstallId];

const readRisk: RiskClassification = {
  effect: 'read',
  level: 'low',
  reversible: true,
  blastRadius: 'single',
  externalEffect: 'none',
  confirmation: 'never',
};

const installRisk: RiskClassification = {
  effect: 'create-or-action',
  level: 'high',
  reversible: true,
  blastRadius: 'account',
  externalEffect: 'account-configuration-change',
  confirmation: 'required',
};

const uninstallRisk: RiskClassification = {
  effect: 'delete-or-unlink',
  level: 'high',
  reversible: false,
  blastRadius: 'account',
  externalEffect: 'account-configuration-change',
  confirmation: 'required',
};

function definitionsForOverlay(overlay: NormalizedOverlay): readonly WidgetOperationDefinition[] {
  const actual = Object.keys(overlay.operations).sort();
  const expected = ownedOperationIds.slice().sort();
  if (actual.length !== expected.length || actual.some((id, index) => id !== expected[index])) {
    throw new Error('widgets overlay must contain exactly the operations');
  }
  for (const operationId of ownedOperationIds) {
    if (overlay.operations[operationId]?.rawBody !== false) {
      throw new Error(`widgets overlay RAW_BODY projection is invalid: ${operationId}`);
    }
  }
  const installBody = overlay.operations[widgetsInstallId]?.requestBodySchema;
  if (
    !isRecord(installBody) ||
    installBody.type !== 'object' ||
    installBody.maxProperties !== WIDGETS_MAX_OBJECT_PROPERTIES ||
    installBody.additionalProperties !== true
  ) {
    throw new Error('widgets install overlay body schema is not bounded');
  }
  for (const operationId of [widgetsListId, widgetsGetByCodeId, widgetsUninstallId]) {
    if (overlay.operations[operationId]?.requestBodySchema !== undefined) {
      throw new Error(`widgets read or uninstall overlay cannot contain a body: ${operationId}`);
    }
  }
  return [
    {
      id: widgetsListId,
      request: {
        parameters: [
          queryParameter('page', widgetsPageSchema),
          queryParameter('limit', widgetsLimitSchema),
        ],
        body: null,
        inputSchema: objectSchema({ page: widgetsPageSchema, limit: widgetsLimitSchema }),
      },
      response: widgetsListResponse,
      risk: readRisk,
    },
    {
      id: widgetsGetByCodeId,
      request: {
        parameters: [pathParameter('widget_code', widgetsCodeSchema)],
        body: null,
        inputSchema: objectSchema({ widget_code: widgetsCodeSchema }, ['widget_code']),
      },
      response: widgetsEntityResponse,
      risk: readRisk,
    },
    {
      id: widgetsInstallId,
      request: {
        parameters: [pathParameter('widget_code', widgetsCodeSchema)],
        body: jsonBody(installBody),
        inputSchema: objectSchema({ body: installBody, widget_code: widgetsCodeSchema }, [
          'body',
          'widget_code',
        ]),
      },
      response: widgetsEntityResponse,
      risk: installRisk,
    },
    {
      id: widgetsUninstallId,
      request: {
        parameters: [pathParameter('widget_code', widgetsCodeSchema)],
        body: null,
        inputSchema: objectSchema({ widget_code: widgetsCodeSchema }, ['widget_code']),
      },
      response: widgetsEmptyResponse,
      risk: uninstallRisk,
    },
  ];
}

export function normalizeWidgetsOverlay(
  input: unknown = widgetsOverlayProjection,
): NormalizedOverlay {
  const normalized = normalizeOverlay(input, 't19b-widgets');
  definitionsForOverlay(normalized);
  return normalized;
}
export const normalizeWidgetOverlay = normalizeWidgetsOverlay;

const defaultOverlay = normalizeWidgetsOverlay();
const definitions = definitionsForOverlay(defaultOverlay);

export const widgetOperationDefinitions = keyed(definitions);
export const widgetsOperationDefinitions = widgetOperationDefinitions;
export const widgetsReadOperationDefinitions = keyed(
  definitions.filter((definition) => operationIdentityFromId(definition.id).method === 'GET'),
);
export const widgetsMutationOperationDefinitions = keyed(
  definitions.filter((definition) => operationIdentityFromId(definition.id).method !== 'GET'),
);
export const widgetReadOperationDefinitions = widgetsReadOperationDefinitions;
export const widgetMutationOperationDefinitions = widgetsMutationOperationDefinitions;
export const widgetArgumentSchemas = Object.freeze(
  Object.fromEntries(
    definitions.map((definition) => [definition.id, definition.request.inputSchema]),
  ),
) as Readonly<Record<string, JsonSchema>>;
export const widgetsArgumentSchemas = widgetArgumentSchemas;
function validateBoundedWidgetResponse(value: unknown, schema: JsonSchema): ValidationResult {
  const validation = validateJsonValue(value, schema);
  if (!validation.success) return validation;
  try {
    assertBoundedJsonTree(value);
    return validation;
  } catch {
    return {
      success: false,
      issues: [{ path: [], message: 'widget response is too deep or large' }],
    };
  }
}

export const widgetResponseValidators = Object.freeze(
  Object.fromEntries(
    definitions.map((definition) => [
      definition.id,
      (value: unknown) => validateBoundedWidgetResponse(value, definition.response.schema),
    ]),
  ),
) as Readonly<Record<string, WidgetResponseValidator>>;
export const widgetsResponseValidators = widgetResponseValidators;

export function widgetOperationDefinition(operationId: unknown): WidgetOperationDefinition {
  const parsed = OperationIdSchema.safeParse(operationId);
  if (!parsed.success) throw new TypeError('widget operation ID is invalid');
  const definition = widgetOperationDefinitions[parsed.data];
  if (definition === undefined)
    throw new TypeError(`widget operation is not defined: ${parsed.data}`);
  return definition;
}
export const widgetsOperationDefinition = widgetOperationDefinition;

function definitionPath(definition: WidgetOperationDefinition): string {
  return operationIdentityFromId(definition.id).path;
}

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

export function composeWidgetOperation(
  operation: RegistryOperation,
  definition: WidgetOperationDefinition,
): RegistryOperation {
  if (operation.metadata.id !== definition.id) {
    throw new Error(`widget operation definition does not match ${operation.metadata.id}`);
  }
  const identity = operationIdentityFromId(definition.id);
  if (
    !operation.dispatchable ||
    identity.product !== 'amocrm' ||
    identity.service !== 'crm' ||
    operation.metadata.family !== 'widgets' ||
    operation.metadata.method !== identity.method ||
    operation.metadata.path !== definitionPath(definition) ||
    operation.metadata.availability !== 'documented' ||
    operation.metadata.scope !== 'included' ||
    !sameRisk(operation.metadata.risk, definition.risk)
  ) {
    throw new Error(`widget operation risk or path is not owned: ${definition.id}`);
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
export const composeWidgetsOperation = composeWidgetOperation;

export function composeWidgetsRegistry(
  registry: Registry,
  overlayInput: unknown = widgetsOverlayProjection,
): Registry {
  const overlay = normalizeWidgetsOverlay(overlayInput);
  const operations: Record<string, RegistryOperation> = { ...registry.operations };
  for (const definition of definitionsForOverlay(overlay)) {
    const operation = operations[definition.id];
    if (operation === undefined) throw new Error(`widget operation is missing: ${definition.id}`);
    operations[definition.id] = composeWidgetOperation(operation, definition);
  }
  return { ...registry, operations };
}
export const composeWidgetRegistry = composeWidgetsRegistry;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function assertArguments(value: unknown, schema: JsonSchema): Record<string, unknown> {
  if (!validateJsonValue(value, schema).success || !isRecord(value)) {
    throw new ExecutorValidationError('widget arguments are invalid');
  }
  return value;
}

function assertBoundedJsonTree(value: unknown): void {
  let nodes = 0;
  const active = new WeakSet<object>();
  const visit = (current: unknown, depth: number): void => {
    if (current === null || typeof current === 'boolean') return;
    if (typeof current === 'number') {
      if (!Number.isFinite(current))
        throw new ExecutorValidationError('widget body number is invalid');
      return;
    }
    if (typeof current === 'string') {
      if (current.length > WIDGETS_MAX_TEXT_LENGTH) {
        throw new ExecutorValidationError('widget body string is too long');
      }
      return;
    }
    if (current === undefined || typeof current !== 'object') {
      throw new ExecutorValidationError('widget body contains an unsupported value');
    }
    if (depth > WIDGETS_MAX_DEPTH || active.has(current) || ++nodes > MAX_WIDGET_VALUE_NODES) {
      throw new ExecutorValidationError('widget body is too deep or large');
    }
    active.add(current);
    try {
      if (Array.isArray(current)) {
        if (current.length > WIDGETS_MAX_ARRAY_ITEMS) {
          throw new ExecutorValidationError('widget body array is too large');
        }
        for (const item of current) visit(item, depth + 1);
        return;
      }
      if (!isRecord(current)) {
        throw new ExecutorValidationError('widget body object is invalid');
      }
      const prototype = Reflect.getPrototypeOf(current);
      if (prototype !== Object.prototype && prototype !== null) {
        throw new ExecutorValidationError('widget body object is invalid');
      }
      if (Object.keys(current).length > WIDGETS_MAX_OBJECT_PROPERTIES) {
        throw new ExecutorValidationError('widget body object is too large');
      }
      for (const [key, item] of Object.entries(current)) {
        if (
          key === '__proto__' ||
          key === 'prototype' ||
          key === 'constructor' ||
          key.length > WIDGETS_MAX_PROPERTY_NAME_LENGTH
        ) {
          throw new ExecutorValidationError('widget body property name is invalid');
        }
        visit(item, depth + 1);
      }
    } finally {
      active.delete(current);
    }
  };
  visit(value, 0);
}

function scalarQueryValue(value: unknown, name: string): string {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  throw new ExecutorValidationError(`widget query parameter ${name} must be numeric`);
}

function compilePath(definition: WidgetOperationDefinition, args: Record<string, unknown>): string {
  let path = definitionPath(definition);
  for (const parameter of definition.request.parameters) {
    if (parameter.location !== 'path') continue;
    const value = args[parameter.name];
    if (typeof value !== 'string' || value.length === 0 || value.length > WIDGETS_MAX_CODE_LENGTH) {
      throw new ExecutorValidationError(`widget path parameter ${parameter.name} is invalid`);
    }
    path = path.replaceAll(`{${parameter.name}}`, encodeURIComponent(value));
  }
  if (path.includes('{') || path.includes('}')) {
    throw new ExecutorValidationError('widget operation path is unresolved');
  }
  return path;
}

function serializeBody(value: unknown): string {
  try {
    const serialized = JSON.stringify(value);
    if (serialized === undefined) throw new Error('undefined');
    return serialized;
  } catch {
    throw new ExecutorValidationError('widget request body cannot be serialized');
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
export const widgetsReadRetryPolicy = readRetryPolicy;
export const widgetReadRetryPolicy = readRetryPolicy;
export const widgetsRetryPolicy = readRetryPolicy;

export function compileWidgetsRequest(
  operationId: unknown,
  argumentsValue: unknown,
  accountId: AccountId,
  signal: AbortSignal,
  composedOperation?: RegistryOperation,
): TransportRequest {
  const definition = widgetOperationDefinition(operationId);
  const inputSchema = composedOperation?.request.inputSchema ?? definition.request.inputSchema;
  const args = assertArguments(argumentsValue, inputSchema);
  const identity = operationIdentityFromId(definition.id);
  if (identity.method === 'ANY')
    throw new ExecutorValidationError('widget operation is not callable');
  const requestBody = composedOperation?.request.body ?? definition.request.body;
  let body: string | undefined;
  if (requestBody !== null) {
    if (!Object.hasOwn(args, 'body') || args['body'] === undefined) {
      throw new ExecutorValidationError('widget request body is missing');
    }
    assertBoundedJsonTree(args['body']);
    body = serializeBody(args['body']);
  }
  const query = new URLSearchParams();
  for (const parameter of definition.request.parameters) {
    if (parameter.location !== 'query') continue;
    const value = args[parameter.name];
    if (value !== undefined) query.append(parameter.name, scalarQueryValue(value, parameter.name));
  }
  const response = composedOperation?.response ?? definition.response;
  const request: TransportRequest = {
    accountId,
    method: identity.method,
    path: compilePath(definition, args),
    effect: composedOperation?.metadata.risk.effect ?? definition.risk.effect,
    operationId: definition.id,
    headers: {
      accept: response.mediaType,
      ...(body === undefined ? {} : { 'content-type': requestBody?.mediaType ?? JSON_MEDIA_TYPE }),
    },
    signal,
    ...(body === undefined ? {} : { body }),
    ...(query.size === 0 ? {} : { query }),
    ...(identity.method === 'GET' ? { retryPolicy: widgetsReadRetryPolicy } : {}),
  };
  return request;
}
export const compileWidgetRequest = compileWidgetsRequest;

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
  if (!read && response.status >= 300 && response.status <= 399) {
    return executorError(
      ERROR_CODES.UNKNOWN_OUTCOME,
      'after-reconciliation',
      response.status,
      'upstream-status',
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

function responseWidgetCode(value: unknown, expectedWidgetCode: string | undefined): void {
  if (expectedWidgetCode === undefined || !isRecord(value)) return;
  const code = value['code'];
  if (code !== undefined && code !== expectedWidgetCode) {
    throw new Error('widget response code does not match the requested widget');
  }
}

export type WidgetResponseContext = {
  readonly expectedWidgetCode?: string;
};

function expectedCode(context: WidgetResponseContext | string): string | undefined {
  return typeof context === 'string' ? context : context.expectedWidgetCode;
}

export function parseWidgetsResponse(
  operationId: unknown,
  response: BoundedHttpResponse,
  context: WidgetResponseContext | string = {},
): ResultEnvelope {
  const definition = widgetOperationDefinition(operationId);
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
  const validator = widgetResponseValidators[definition.id];
  if (validator === undefined || !validator(value).success) {
    return invalidResponse(definition.id, response, mutation, 'response-schema-invalid');
  }
  try {
    responseWidgetCode(value, expectedCode(context));
  } catch {
    return invalidResponse(definition.id, response, mutation, 'response-correlation-invalid');
  }
  const parsed = JsonValueSchema.safeParse(value);
  if (!parsed.success) {
    return invalidResponse(definition.id, response, mutation, 'response-value-invalid');
  }
  return successResult(definition.id, parsed.data);
}
export const parseWidgetResponse = parseWidgetsResponse;

function readTransportFailure(error: unknown): NormalizedError {
  const rawStatus =
    error instanceof Error ? (error as Error & { status?: unknown }).status : undefined;
  const status =
    typeof rawStatus === 'number' && rawStatus >= 0 && rawStatus <= 599 ? rawStatus : undefined;
  const code = errorCodeFromUnknown(error);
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

function transportMutationFailure(operationId: OperationId): ResultEnvelope {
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

export const widgetsMutationFieldExtractors: Readonly<Record<string, MutationFieldExtractor>> =
  Object.freeze({
    [widgetsInstallId]: collectBodyMutatedFieldPaths,
    [widgetsUninstallId]: () => ['/action'],
  });
export const widgetMutationFieldExtractors = widgetsMutationFieldExtractors;
export const mutationFieldExtractors: MutationFieldExtractors = widgetsMutationFieldExtractors;

export function createWidgetsWorkflowHandlers(
  transport: ExecutorTransport,
  _options?: WidgetHandlerOptions,
  composedRegistry?: Registry,
): WidgetsWorkflowHandlers {
  const handlers: Record<string, CustomWorkflowHandler> = {};
  for (const definition of definitions) {
    handlers[definition.id] = async ({
      arguments: argumentsValue,
      accountId,
      signal,
      observer,
    }) => {
      const composedOperation = composedRegistry?.operations[definition.id];
      const request = compileWidgetsRequest(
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
        const args = isRecord(argumentsValue) ? argumentsValue : {};
        const expectedWidgetCode =
          definition.id === widgetsGetByCodeId || definition.id === widgetsInstallId
            ? typeof args['widget_code'] === 'string'
              ? args['widget_code']
              : undefined
            : undefined;
        return {
          result: parseWidgetsResponse(definition.id, upstream, {
            ...(expectedWidgetCode === undefined ? {} : { expectedWidgetCode }),
          }),
          dispatched,
        };
      } catch (error) {
        if (definition.id === widgetsListId || definition.id === widgetsGetByCodeId) {
          return {
            result: errorResult(definition.id, readTransportFailure(error)),
            dispatched,
          };
        }
        if (!dispatched) throw error;
        return { result: transportMutationFailure(definition.id), dispatched: true };
      }
    };
  }
  return Object.freeze(handlers);
}
export const createWidgetWorkflowHandlers = createWidgetsWorkflowHandlers;

export type WidgetsComposition = {
  readonly registry: Registry;
  readonly customWorkflowHandlers: WidgetsWorkflowHandlers;
  readonly mutationFieldExtractors: MutationFieldExtractors;
};
export type WidgetComposition = WidgetsComposition;

export function composeWidgets(
  registry: Registry,
  transport: ExecutorTransport,
  options?: WidgetHandlerOptions,
  overlayInput: unknown = widgetsOverlayProjection,
): WidgetsComposition {
  const composedRegistry = composeWidgetsRegistry(registry, overlayInput);
  return Object.freeze({
    registry: composedRegistry,
    customWorkflowHandlers: createWidgetsWorkflowHandlers(transport, options, composedRegistry),
    mutationFieldExtractors: widgetsMutationFieldExtractors,
  });
}
export const composeWidget = composeWidgets;
export const composeWidgetsOperations = composeWidgets;
