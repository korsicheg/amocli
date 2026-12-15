import {
  OperationIdSchema,
  operationIdentityFromId,
  type OperationId,
} from '../../../contracts/operation.js';
import { JsonValueSchema } from '../../../contracts/request.js';
import {
  ERROR_CODES,
  errorResult,
  redactResult,
  successResult,
  type NormalizedError,
  type ResultEnvelope,
} from '../../../contracts/result.js';
import type { RiskClassification } from '../../../contracts/risk.js';
import type { AccountId } from '../../../contracts/account.js';
import {
  collectBodyMutatedFieldPaths,
  normalizeMutatedFieldPaths,
} from '../../../executor/mutated-fields.js';
import {
  errorCodeFromUnknown,
  executorError,
  ExecutorValidationError,
  transportResultError,
} from '../../../executor/errors.js';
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
  ammaAgentsCreateId,
  ammaAgentsDeleteId,
  ammaAgentsMutationOverlayProjection,
  ammaAgentsUpdateId,
  AMMA_AGENT_MCP_HEADER_NAME_MAX_LENGTH,
  AMMA_AGENT_MCP_HEADER_VALUE_MAX_LENGTH,
  AMMA_AGENT_URL_MAX_LENGTH,
  AMMA_AGENTS_CREATE_BATCH_MAX,
} from './overlay.js';
import { ammaAgentResponseSchema, ammaAgentUuidSchema } from '../reads/index.js';

export { ammaAgentResponseSchema, ammaAgentUuidSchema };

export {
  AMMA_AGENTS_PATH,
  AMMA_AGENT_BY_ID_PATH,
  AMMA_AGENT_CREATE_PATH,
  AMMA_AGENTS_CREATE_PATH,
  AMMA_AGENT_DELETE_PATH,
  AMMA_AGENT_DELETE_BY_ID_PATH,
  AMMA_AGENTS_DELETE_PATH,
  AMMA_AGENTS_DELETE_BY_ID_PATH,
  AMMA_AGENT_UPDATE_PATH,
  AMMA_AGENT_UPDATE_BY_ID_PATH,
  AMMA_AGENTS_UPDATE_PATH,
  AMMA_AGENTS_UPDATE_BY_ID_PATH,
  AMMA_AGENTS_CREATE_BATCH_MAX,
  AMMA_AGENT_MCP_HEADER_NAME_MAX_LENGTH,
  AMMA_AGENT_MCP_HEADER_VALUE_MAX_LENGTH,
  AMMA_AGENT_URL_MAX_LENGTH,
  AmmaAgent_create,
  AmmaAgent_delete,
  AmmaAgent_update,
  AmmaAgents_create,
  AmmaAgents_delete,
  AmmaAgents_update,
  ammaAgentCreate,
  ammaAgentCreateId,
  ammaAgentCreateOperationId,
  ammaAgentDelete,
  ammaAgentDeleteId,
  ammaAgentDeleteOperationId,
  ammaAgentUpdate,
  ammaAgentUpdateId,
  ammaAgentUpdateOperationId,
  ammaAgentMutationOperationIds,
  ammaAgentWriteOperationIds,
  ammaAgentsCreateId,
  ammaAgentsCreateOperationId,
  ammaAgentsCreateRequestBodySchema,
  ammaAgentsDeleteId,
  ammaAgentsDeleteOperationId,
  ammaAgentsMutationOperationIds,
  ammaAgentsMutationOverlay,
  ammaAgentsMutationOverlayOperations,
  ammaAgentsMutationOverlayProjection,
  ammaAgentsOperationIds,
  ammaAgentsUpdateId,
  ammaAgentsUpdateOperationId,
  ammaAgentsWriteOperationIds,
  ammaAgentsWriteOverlay,
  ammaAgentsWriteOverlayProjection,
  ammaAgentCreateItemSchema,
  ammaAgentMcpHeadersSchema,
  ammaAgentMcpRequestSchema,
  ammaAgentMcpTransportRequestSchema,
  ammaAgentMcpUrlSchema,
  ammaAgentAvatarUrlSchema,
  ammaAgentDescriptionRequestSchema,
  ammaAgentAiInstructionsRequestSchema,
  ammaAgentModelSizeRequestSchema,
  ammaAgentNameRequestSchema,
  ammaAgentSystemPromptRequestSchema,
  ammaAgentUpdateBodySchema,
  ammaAgentUpdateRequestBodySchema,
  ammaAgentsCreateBodySchema,
  ammaAgentCreateBodySchema,
  ammaAgentsUpdateBodySchema,
} from './overlay.js';

const JSON_MEDIA_TYPE = 'application/json';
const UUID_PATTERN =
  '^[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}$';
const MAX_SAFE_ID = Number.MAX_SAFE_INTEGER;
const EMPTY_OBJECT_SCHEMA: JsonSchema = {
  type: 'object',
  properties: {},
  required: [],
  additionalProperties: false,
  maxProperties: 0,
};

export type AmmaAgentsMutationOriginPolicyInput = {
  readonly allowedMcpOrigins?: readonly string[];
  readonly allowedAvatarOrigins?: readonly string[];
};
export type AmmaAgentsOriginPolicyInput = AmmaAgentsMutationOriginPolicyInput;
export type AmmaAgentsMutationOriginPolicy = {
  readonly allowedMcpOrigins: readonly string[];
  readonly allowedAvatarOrigins: readonly string[];
};
export type AmmaAgentsOriginPolicy = AmmaAgentsMutationOriginPolicy;
export type AmmaAgentsMutationHandlerOptions = AmmaAgentsMutationOriginPolicyInput;
export type AmmaAgentsWriteHandlerOptions = AmmaAgentsMutationHandlerOptions;

export type AmmaAgentsMutationOperationDefinition = {
  readonly id: OperationId;
  readonly request: {
    readonly parameters: readonly RegistryParameter[];
    readonly body: RegistryRequestBody | null;
    readonly inputSchema: JsonSchema;
  };
  readonly response: RegistryResponseProjection;
};
export type AmmaAgentsWriteOperationDefinition = AmmaAgentsMutationOperationDefinition;
export type AmmaAgentMutationOperationDefinition = AmmaAgentsMutationOperationDefinition;
export type AmmaAgentsMutationResponseValidator = (value: unknown) => ValidationResult;
export type AmmaAgentsWriteResponseValidator = AmmaAgentsMutationResponseValidator;
export type AmmaAgentsMutationWorkflowHandlers = Readonly<Record<string, CustomWorkflowHandler>>;
export type AmmaAgentsWriteWorkflowHandlers = AmmaAgentsMutationWorkflowHandlers;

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

function nullable(schema: JsonSchema): JsonSchema {
  return { anyOf: [schema, { type: 'null' }] };
}

const halLinkSchema = objectSchema(
  { href: nullable({ type: 'string', maxLength: AMMA_AGENT_URL_MAX_LENGTH }) },
  ['href'],
  true,
);
const halLinksSchema: JsonSchema = {
  type: 'object',
  maxProperties: 64,
  propertyNames: { type: 'string', maxLength: 256 },
  additionalProperties: halLinkSchema,
};
const createdAgentsResponseSchema: JsonSchema = objectSchema(
  {
    _embedded: objectSchema(
      {
        agents: {
          type: 'array',
          minItems: 1,
          maxItems: AMMA_AGENTS_CREATE_BATCH_MAX,
          items: ammaAgentResponseSchema,
        },
      },
      ['agents'],
      false,
      1,
    ),
    _links: nullable(halLinksSchema),
    _total_items: { type: 'integer', minimum: 0, maximum: MAX_SAFE_ID },
  },
  ['_embedded'],
  false,
  3,
);
const updatedAgentResponseSchema = ammaAgentResponseSchema;
const deletedAgentResponseSchema = EMPTY_OBJECT_SCHEMA;

export const ammaAgentsCreateResponseSchema = createdAgentsResponseSchema;
export const ammaAgentsUpdateResponseSchema = updatedAgentResponseSchema;
export const ammaAgentsDeleteResponseSchema = deletedAgentResponseSchema;
export const ammaAgentsMutationResponseSchema = updatedAgentResponseSchema;

const createResponse: RegistryResponseProjection = {
  mediaType: JSON_MEDIA_TYPE,
  schema: createdAgentsResponseSchema,
};
const updateResponse: RegistryResponseProjection = {
  mediaType: JSON_MEDIA_TYPE,
  schema: updatedAgentResponseSchema,
};
const deleteResponse: RegistryResponseProjection = {
  mediaType: JSON_MEDIA_TYPE,
  schema: deletedAgentResponseSchema,
};

const createRisk: RiskClassification = Object.freeze({
  effect: 'create-or-action',
  level: 'high',
  reversible: true,
  blastRadius: 'account',
  externalEffect: 'may-contact-recipient',
  confirmation: 'always',
});
const updateRisk: RiskClassification = Object.freeze({
  effect: 'update',
  level: 'high',
  reversible: true,
  blastRadius: 'account',
  externalEffect: 'may-contact-recipient',
  confirmation: 'always',
});
const deleteRisk: RiskClassification = Object.freeze({
  effect: 'delete-or-unlink',
  level: 'high',
  reversible: false,
  blastRadius: 'account',
  externalEffect: 'may-contact-recipient',
  confirmation: 'always',
});
export const ammaAgentsCreateRisk = createRisk;
export const ammaAgentsUpdateRisk = updateRisk;
export const ammaAgentsDeleteRisk = deleteRisk;
export const ammaAgentCreateRisk = createRisk;
export const ammaAgentUpdateRisk = updateRisk;
export const ammaAgentDeleteRisk = deleteRisk;

function jsonBody(schema: JsonSchema): RegistryRequestBody {
  return {
    required: true,
    mediaType: JSON_MEDIA_TYPE,
    schema,
    rawBodyUnwrapped: false,
  };
}

function pathParameter(): RegistryParameter {
  return {
    name: 'id',
    location: 'path',
    required: true,
    repeated: false,
    nullable: false,
    schema: ammaAgentUuidSchema,
  };
}

function inputSchema(
  properties: Readonly<Record<string, JsonSchema>>,
  required: readonly string[],
): JsonSchema {
  return objectSchema(properties, required, false, required.length);
}

function definitionsForOverlay(
  overlay: NormalizedOverlay,
): readonly AmmaAgentsMutationOperationDefinition[] {
  const actual = Object.keys(overlay.operations).sort();
  const expected = [ammaAgentsCreateId, ammaAgentsUpdateId, ammaAgentsDeleteId].sort();
  if (actual.length !== expected.length || actual.some((id, index) => id !== expected[index])) {
    throw new Error('Amma agent mutation overlay must contain exactly the operations');
  }
  const createBody = overlay.operations[ammaAgentsCreateId]?.requestBodySchema;
  const updateBody = overlay.operations[ammaAgentsUpdateId]?.requestBodySchema;
  if (
    createBody === undefined ||
    typeof createBody === 'boolean' ||
    updateBody === undefined ||
    typeof updateBody === 'boolean'
  ) {
    throw new Error('Amma agent mutation request body schemas are missing');
  }
  for (const id of expected) {
    if (overlay.operations[id]?.rawBody !== false) {
      throw new Error(`Amma agent mutation overlay RAW_BODY projection is invalid: ${id}`);
    }
  }
  if (overlay.operations[ammaAgentsDeleteId]?.requestBodySchema !== undefined) {
    throw new Error('Amma agent delete must remain bodyless');
  }
  return [
    {
      id: ammaAgentsCreateId,
      request: {
        parameters: [],
        body: jsonBody(createBody),
        inputSchema: inputSchema({ body: createBody }, ['body']),
      },
      response: createResponse,
    },
    {
      id: ammaAgentsUpdateId,
      request: {
        parameters: [pathParameter()],
        body: jsonBody(updateBody),
        inputSchema: inputSchema({ id: ammaAgentUuidSchema, body: updateBody }, ['id', 'body']),
      },
      response: updateResponse,
    },
    {
      id: ammaAgentsDeleteId,
      request: {
        parameters: [pathParameter()],
        body: null,
        inputSchema: inputSchema({ id: ammaAgentUuidSchema }, ['id']),
      },
      response: deleteResponse,
    },
  ];
}

const defaultOverlay = normalizeOverlay(
  ammaAgentsMutationOverlayProjection,
  't23b-amma-agent-mutations',
);
const definitions = definitionsForOverlay(defaultOverlay);

function keyed<T extends { readonly id: string }>(
  items: readonly T[],
): Readonly<Record<string, T>> {
  const result: Record<string, T> = {};
  for (const item of items) result[item.id] = item;
  return Object.freeze(result);
}

export const ammaAgentsMutationOperationDefinitions = keyed(definitions);
export const ammaAgentsWriteOperationDefinitions = ammaAgentsMutationOperationDefinitions;
export const ammaAgentMutationOperationDefinitions = ammaAgentsMutationOperationDefinitions;
export const ammaAgentsOperationDefinitions = ammaAgentsMutationOperationDefinitions;
export const ammaAgentsMutationArgumentSchemas = Object.freeze(
  Object.fromEntries(definitions.map((item) => [item.id, item.request.inputSchema])),
) as Readonly<Record<string, JsonSchema>>;
export const ammaAgentsWriteArgumentSchemas = ammaAgentsMutationArgumentSchemas;
export const ammaAgentsArgumentSchemas = ammaAgentsMutationArgumentSchemas;
export const ammaAgentsMutationResponseValidators = Object.freeze(
  Object.fromEntries(
    definitions.map((item) => [
      item.id,
      (value: unknown) => validateJsonValue(value, item.response.schema),
    ]),
  ),
) as Readonly<Record<string, AmmaAgentsMutationResponseValidator>>;
export const ammaAgentsWriteResponseValidators = ammaAgentsMutationResponseValidators;
export const ammaAgentsResponseValidators = ammaAgentsMutationResponseValidators;

export function ammaAgentsMutationOperationDefinition(
  operationId: unknown,
): AmmaAgentsMutationOperationDefinition {
  const parsed = OperationIdSchema.safeParse(operationId);
  if (!parsed.success) throw new TypeError('Amma agent mutation operation ID is invalid');
  const definition = ammaAgentsMutationOperationDefinitions[parsed.data];
  if (definition === undefined) {
    throw new TypeError(`Amma agent mutation operation is not defined: ${parsed.data}`);
  }
  return definition;
}
export const ammaAgentsWriteOperationDefinition = ammaAgentsMutationOperationDefinition;
export const ammaAgentMutationOperationDefinition = ammaAgentsMutationOperationDefinition;

function definitionPath(definition: AmmaAgentsMutationOperationDefinition): string {
  return operationIdentityFromId(definition.id).path;
}

function hasRequiredAmmaScope(operation: RegistryOperation): boolean {
  const scopes = operation.metadata.auth.requiredScopes;
  return (
    Array.isArray(scopes) &&
    scopes.length === 1 &&
    scopes[0] === 'amma' &&
    operation.metadata.auth.scopeStatus === 'documented' &&
    operation.metadata.auth.mechanism === 'long-lived-token'
  );
}

function expectedRisk(operationId: OperationId): RiskClassification {
  if (operationId === ammaAgentsCreateId) return createRisk;
  if (operationId === ammaAgentsUpdateId) return updateRisk;
  return deleteRisk;
}

export function composeAmmaAgentsMutationOperation(
  operation: RegistryOperation,
  definition: AmmaAgentsMutationOperationDefinition,
): RegistryOperation {
  if (operation.metadata.id !== definition.id) {
    throw new Error(`Amma agent mutation definition does not match ${operation.metadata.id}`);
  }
  const identity = operationIdentityFromId(definition.id);
  const sourceRisk = operation.metadata.risk;
  const risk = expectedRisk(definition.id);
  if (
    !operation.dispatchable ||
    identity.product !== 'amocrm' ||
    identity.service !== 'amma' ||
    identity.method !== operation.metadata.method ||
    operation.metadata.product !== 'amocrm' ||
    operation.metadata.service !== 'amma' ||
    operation.metadata.family !== 'ai-agents' ||
    operation.metadata.method !== identity.method ||
    operation.metadata.path !== definitionPath(definition) ||
    operation.metadata.scope !== 'included' ||
    operation.metadata.availability !== 'feature-gated' ||
    operation.metadata.auth.serviceOrigin !== 'account-subdomain' ||
    operation.metadata.auth.credentialAudience !== 'crm-service' ||
    operation.routing.serviceOrigin !== 'account-subdomain' ||
    operation.routing.credentialAudience !== 'crm-service' ||
    !hasRequiredAmmaScope(operation) ||
    sourceRisk.effect !== risk.effect ||
    sourceRisk.level !== 'high' ||
    sourceRisk.blastRadius !== 'account' ||
    sourceRisk.confirmation !== 'required' ||
    sourceRisk.reversible !== risk.reversible ||
    sourceRisk.externalEffect !== 'account-configuration-change'
  ) {
    throw new Error(`Amma agent mutation risk or path is not owned: ${definition.id}`);
  }
  return {
    ...operation,
    metadata: {
      ...operation.metadata,
      implementation: 'custom-workflow',
      verification: 'wire-tested',
      risk,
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
export const composeAmmaAgentMutationOperation = composeAmmaAgentsMutationOperation;
export const composeAmmaAgentsWriteOperation = composeAmmaAgentsMutationOperation;

export function normalizeAmmaAgentsMutationOverlay(
  input: unknown = ammaAgentsMutationOverlayProjection,
): NormalizedOverlay {
  const normalized = normalizeOverlay(input, 't23b-amma-agent-mutations');
  definitionsForOverlay(normalized);
  return normalized;
}
export const normalizeAmmaAgentsWriteOverlay = normalizeAmmaAgentsMutationOverlay;
export const normalizeAmmaAgentMutationOverlay = normalizeAmmaAgentsMutationOverlay;

export function composeAmmaAgentsMutationRegistry(
  registry: Registry,
  overlayInput: unknown = ammaAgentsMutationOverlayProjection,
): Registry {
  const overlay = normalizeAmmaAgentsMutationOverlay(overlayInput);
  const operations: Record<string, RegistryOperation> = { ...registry.operations };
  for (const definition of definitionsForOverlay(overlay)) {
    const operation = operations[definition.id];
    if (operation === undefined) {
      throw new Error(`Amma agent mutation operation is missing: ${definition.id}`);
    }
    operations[definition.id] = composeAmmaAgentsMutationOperation(operation, definition);
  }
  return { ...registry, operations };
}
export const composeAmmaAgentsWriteRegistry = composeAmmaAgentsMutationRegistry;
export const composeAmmaAgentMutationRegistry = composeAmmaAgentsMutationRegistry;

function isRecord(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Reflect.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function assertArguments(value: unknown, schema: JsonSchema): Record<string, unknown> {
  if (!validateJsonValue(value, schema).success || !isRecord(value)) {
    throw new ExecutorValidationError('Amma agent mutation arguments are invalid');
  }
  return value;
}

function assertUuid(value: unknown, label: string): string {
  if (
    typeof value !== 'string' ||
    value.length !== 36 ||
    !new RegExp(UUID_PATTERN, 'u').test(value)
  ) {
    throw new ExecutorValidationError(`Amma agent ${label} must be a UUID string`);
  }
  return value;
}

function serializeBody(value: unknown): string {
  try {
    const serialized = JSON.stringify(value);
    if (serialized === undefined) throw new Error('undefined');
    return serialized;
  } catch {
    throw new ExecutorValidationError('Amma agent request body cannot be serialized');
  }
}

function hasExplicitPort(value: string): boolean {
  const authority = value.match(/^https:\/\/([^/?#]*)/iu)?.[1];
  if (authority === undefined) return false;
  const host = authority.slice(authority.lastIndexOf('@') + 1);
  if (host.startsWith('[')) {
    const end = host.indexOf(']');
    return end >= 0 && host.slice(end + 1).startsWith(':');
  }
  return /:\d+$/u.test(host);
}

function ipv4Address(value: string): readonly number[] | undefined {
  const parts = value.split('.');
  if (parts.length !== 4 || parts.some((part) => !/^\d{1,3}$/u.test(part))) return undefined;
  const numbers = parts.map((part) => Number.parseInt(part, 10));
  return numbers.every((part) => part >= 0 && part <= 255) ? numbers : undefined;
}

function privateIpv4(value: readonly number[]): boolean {
  const [first, second, third] = value;
  if (first === undefined || second === undefined || third === undefined) return true;
  return (
    first === 0 ||
    first === 10 ||
    (first === 100 && second >= 64 && second <= 127) ||
    first === 127 ||
    (first === 169 && second === 254) ||
    (first === 172 && second >= 16 && second <= 31) ||
    (first === 192 && second === 168) ||
    (first === 192 && second === 0 && (third === 0 || third === 2)) ||
    (first === 198 && second >= 18 && second <= 19) ||
    (first === 198 && second === 51 && third === 100) ||
    (first === 203 && second === 0 && third === 113) ||
    first >= 224
  );
}

function privateOrLocalHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/u, '');
  if (host === 'localhost' || host.endsWith('.localhost')) return true;
  if (
    host === 'local' ||
    host === 'internal' ||
    host === 'lan' ||
    host === 'home.arpa' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localdomain') ||
    host.endsWith('.lan') ||
    host.endsWith('.home.arpa') ||
    host.endsWith('.nip.io') ||
    host.endsWith('.sslip.io') ||
    host.endsWith('.xip.io') ||
    host.endsWith('.localtest.me') ||
    host.endsWith('.lvh.me')
  ) {
    return true;
  }
  const firstAddress = ipv4Address(host);
  if (firstAddress !== undefined && privateIpv4(firstAddress)) return true;
  return !host.includes('.');
}

function parsePublicHttpsUrl(value: unknown, label: string): URL {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.length > AMMA_AGENT_URL_MAX_LENGTH ||
    /\s/u.test(value) ||
    [...value].some((character) => (character.codePointAt(0) ?? 0) <= 0x1f)
  ) {
    throw new ExecutorValidationError(`${label} is invalid`);
  }
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new ExecutorValidationError(`${label} is invalid`);
  }
  if (
    url.protocol !== 'https:' ||
    url.username !== '' ||
    url.password !== '' ||
    url.hostname === '' ||
    url.hash !== '' ||
    hasExplicitPort(value)
  ) {
    throw new ExecutorValidationError(
      `${label} must be a public HTTPS URL without credentials or a port`,
    );
  }
  const hostname = url.hostname.replace(/^\[|\]$/gu, '');
  const ipv4 = ipv4Address(hostname);
  if (ipv4 !== undefined || hostname.includes(':')) {
    throw new ExecutorValidationError(`${label} cannot target an IP address`);
  }
  if (privateOrLocalHostname(hostname)) {
    throw new ExecutorValidationError(`${label} cannot target a private or local hostname`);
  }
  return url;
}

function normalizeOrigin(value: unknown, label: string): string {
  const url = parsePublicHttpsUrl(value, label);
  if (url.pathname !== '/' || url.search !== '' || url.hash !== '') {
    throw new ExecutorValidationError(`${label} must be an exact HTTPS origin`);
  }
  return url.origin;
}

function originValues(value: unknown, label: string): readonly string[] {
  if (value === undefined) return Object.freeze([]);
  if (!Array.isArray(value)) throw new ExecutorValidationError(`${label} are invalid`);
  const origins = value.map((item) => normalizeOrigin(item, label));
  return Object.freeze([...new Set(origins)].sort());
}

export function normalizeAmmaAgentsOriginPolicy(
  input: AmmaAgentsMutationOriginPolicyInput = {},
): AmmaAgentsMutationOriginPolicy {
  return Object.freeze({
    allowedMcpOrigins: originValues(input.allowedMcpOrigins, 'MCP origin allowlist'),
    allowedAvatarOrigins: originValues(input.allowedAvatarOrigins, 'avatar origin allowlist'),
  });
}
export const normalizeAmmaOriginPolicy = normalizeAmmaAgentsOriginPolicy;

function assertAllowlistedUrl(
  value: unknown,
  label: string,
  allowedOrigins: readonly string[],
): string {
  const url = parsePublicHttpsUrl(value, label);
  if (!allowedOrigins.includes(url.origin)) {
    throw new ExecutorValidationError(`${label} is not in the configured HTTPS origin allowlist`);
  }
  return url.href;
}

export function isAmmaAgentUrlAllowed(
  value: unknown,
  kind: 'mcp' | 'avatar',
  input: AmmaAgentsMutationOriginPolicyInput = {},
): boolean {
  try {
    const policy = normalizeAmmaAgentsOriginPolicy(input);
    const origins = kind === 'mcp' ? policy.allowedMcpOrigins : policy.allowedAvatarOrigins;
    const url = parsePublicHttpsUrl(value, `${kind} URL`);
    return origins.includes(url.origin);
  } catch {
    return false;
  }
}

function assertHeaderMap(value: unknown): void {
  if (!isRecord(value)) throw new ExecutorValidationError('MCP headers are invalid');
  for (const [name, headerValue] of Object.entries(value)) {
    if (
      name.length === 0 ||
      name.length > AMMA_AGENT_MCP_HEADER_NAME_MAX_LENGTH ||
      !/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/u.test(name) ||
      typeof headerValue !== 'string' ||
      headerValue.length > AMMA_AGENT_MCP_HEADER_VALUE_MAX_LENGTH ||
      [...headerValue].some(
        (character) => (character.codePointAt(0) ?? 0) <= 0x1f || character === '\u007f',
      )
    ) {
      throw new ExecutorValidationError('MCP headers are invalid');
    }
  }
}

function headerSecretValues(argumentsValue: Record<string, unknown>): readonly string[] {
  const body = argumentsValue['body'];
  const items = Array.isArray(body) ? body : [body];
  const secrets = new Set<string>();
  for (const item of items) {
    if (!isRecord(item)) continue;
    const mcp = item['mcp'];
    if (!isRecord(mcp) || mcp['headers'] === undefined) continue;
    const headers = mcp['headers'];
    if (!isRecord(headers)) continue;
    for (const value of Object.values(headers)) {
      if (typeof value !== 'string' || value.length === 0) continue;
      if (value.length < 8) {
        throw new ExecutorValidationError('MCP header values cannot be safely redacted');
      }
      secrets.add(value);
    }
  }
  if (secrets.size > 64) {
    throw new ExecutorValidationError('MCP header values exceed the safe redaction limit');
  }
  return Object.freeze([...secrets]);
}

function assertMcp(value: unknown, policy: AmmaAgentsMutationOriginPolicy): void {
  if (!isRecord(value)) throw new ExecutorValidationError('MCP configuration is invalid');
  assertAllowlistedUrl(value['url'], 'MCP URL', policy.allowedMcpOrigins);
  if (value['headers'] !== undefined) assertHeaderMap(value['headers']);
}

function assertAgentUrls(
  value: Record<string, unknown>,
  policy: AmmaAgentsMutationOriginPolicy,
): void {
  assertMcp(value['mcp'], policy);
  if (value['avatar'] !== undefined && value['avatar'] !== '') {
    assertAllowlistedUrl(value['avatar'], 'avatar URL', policy.allowedAvatarOrigins);
  }
}

function assertCreateUrls(
  body: unknown,
  policy: AmmaAgentsMutationOriginPolicy,
): asserts body is readonly Record<string, unknown>[] {
  if (!Array.isArray(body)) throw new ExecutorValidationError('Amma agent create body is invalid');
  for (const item of body) {
    if (!isRecord(item)) throw new ExecutorValidationError('Amma agent create item is invalid');
    assertAgentUrls(item, policy);
  }
}

function assertUpdateUrls(
  body: unknown,
  policy: AmmaAgentsMutationOriginPolicy,
): asserts body is Record<string, unknown> {
  if (!isRecord(body)) throw new ExecutorValidationError('Amma agent update body is invalid');
  if (body['mcp'] !== undefined) assertMcp(body['mcp'], policy);
  if (body['avatar'] !== undefined && body['avatar'] !== '') {
    assertAllowlistedUrl(body['avatar'], 'avatar URL', policy.allowedAvatarOrigins);
  }
}

function compilePath(
  definition: AmmaAgentsMutationOperationDefinition,
  args: Record<string, unknown>,
): string {
  let path = definitionPath(definition);
  for (const parameter of definition.request.parameters) {
    if (parameter.location !== 'path') continue;
    const id = assertUuid(args[parameter.name], 'path parameter');
    path = path.replaceAll(`{${parameter.name}}`, encodeURIComponent(id));
  }
  if (path.includes('{') || path.includes('}')) {
    throw new ExecutorValidationError('Amma agent mutation path is unresolved');
  }
  return path;
}

function effectiveDefinition(
  definition: AmmaAgentsMutationOperationDefinition,
  composedOperation: RegistryOperation | undefined,
): AmmaAgentsMutationOperationDefinition {
  if (composedOperation === undefined) return definition;
  return {
    ...definition,
    request: {
      ...definition.request,
      body: composedOperation.request.body,
      inputSchema: composedOperation.request.inputSchema,
    },
    response: composedOperation.response ?? definition.response,
  };
}

export function compileAmmaAgentsMutationRequest(
  operationId: unknown,
  argumentsValue: unknown,
  accountId: AccountId,
  signal: AbortSignal,
  composedOperation?: RegistryOperation,
  policyInput: AmmaAgentsMutationOriginPolicyInput = {},
): TransportRequest {
  const baseDefinition = ammaAgentsMutationOperationDefinition(operationId);
  const definition = effectiveDefinition(baseDefinition, composedOperation);
  const args = assertArguments(argumentsValue, definition.request.inputSchema);
  const identity = operationIdentityFromId(definition.id);
  const policy = normalizeAmmaAgentsOriginPolicy(policyInput);
  if (identity.method === 'POST') assertCreateUrls(args['body'], policy);
  else if (identity.method === 'PATCH') assertUpdateUrls(args['body'], policy);
  headerSecretValues(args);
  const body = definition.request.body === null ? undefined : serializeBody(args['body']);
  return {
    accountId,
    method:
      identity.method === 'POST' || identity.method === 'PATCH' || identity.method === 'DELETE'
        ? identity.method
        : (() => {
            throw new ExecutorValidationError('Amma agent mutation method is not callable');
          })(),
    path: compilePath(definition, args),
    effect:
      composedOperation?.metadata.risk.effect ??
      (identity.method === 'POST'
        ? 'create-or-action'
        : identity.method === 'PATCH'
          ? 'update'
          : 'delete-or-unlink'),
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
export const compileAmmaAgentsWriteRequest = compileAmmaAgentsMutationRequest;
export const compileAmmaAgentMutationRequest = compileAmmaAgentsMutationRequest;

export const AMMA_AGENT_MCP_REPLACEMENT_FIELD_PATH = '/body/mcp';
export const AMMA_AGENT_MCP_HEADER_REMOVAL_FIELD_PATH = '/body/mcp/headers';
export const AMMA_AGENT_DELETE_ACTION_FIELD_PATH = '/action';

export function extractAmmaAgentsMutationFieldPaths(
  argumentsValue: unknown,
  operation: RegistryOperation,
): readonly string[] {
  if (operation.metadata.id === ammaAgentsDeleteId) {
    return normalizeMutatedFieldPaths([AMMA_AGENT_DELETE_ACTION_FIELD_PATH]);
  }
  const fields = [...collectBodyMutatedFieldPaths(argumentsValue)];
  const args = isRecord(argumentsValue) ? argumentsValue : undefined;
  const body = args?.['body'];
  if (operation.metadata.id === ammaAgentsUpdateId && isRecord(body) && body['mcp'] !== undefined) {
    fields.push(AMMA_AGENT_MCP_REPLACEMENT_FIELD_PATH, AMMA_AGENT_MCP_HEADER_REMOVAL_FIELD_PATH);
  }
  return normalizeMutatedFieldPaths(fields);
}
export const extractAmmaAgentMutationFieldPaths = extractAmmaAgentsMutationFieldPaths;
export const ammaAgentsMutationFieldExtractors: Readonly<Record<string, MutationFieldExtractor>> =
  Object.freeze({
    [ammaAgentsCreateId]: extractAmmaAgentsMutationFieldPaths,
    [ammaAgentsUpdateId]: extractAmmaAgentsMutationFieldPaths,
    [ammaAgentsDeleteId]: extractAmmaAgentsMutationFieldPaths,
  });
export const ammaAgentsWriteMutationFieldExtractors = ammaAgentsMutationFieldExtractors;
export const ammaAgentMutationFieldExtractors = ammaAgentsMutationFieldExtractors;
export const mutationFieldExtractors: MutationFieldExtractors = ammaAgentsMutationFieldExtractors;

export type AmmaAgentsMutationResponseCorrelation =
  | { readonly kind: 'create'; readonly count: number }
  | { readonly kind: 'update'; readonly id: string };
export type AmmaAgentsWriteResponseCorrelation = AmmaAgentsMutationResponseCorrelation;

function jsonMediaType(value: string | null): boolean {
  return value !== null && value.toLowerCase().split(';', 1)[0]?.trim() === JSON_MEDIA_TYPE;
}

function responseError(method: string, response: BoundedHttpResponse): NormalizedError | undefined {
  if (method === 'DELETE' && response.status === 204) return undefined;
  if (method === 'POST' && response.status === 201) return undefined;
  if (method === 'PATCH' && response.status === 200) return undefined;
  if (response.status >= 200 && response.status < 300) {
    return executorError(
      ERROR_CODES.UNKNOWN_OUTCOME,
      'after-reconciliation',
      response.status,
      'response-status-invalid',
    );
  }
  if (response.status >= 300 && response.status < 400) {
    return executorError(
      ERROR_CODES.UNKNOWN_OUTCOME,
      'after-reconciliation',
      response.status,
      'response-status-invalid',
    );
  }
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
  if (response.status === 404) {
    return executorError(
      ERROR_CODES.UPSTREAM_FAILURE,
      'never',
      response.status,
      'upstream-not-found',
    );
  }
  if (response.status === 408 || (response.status >= 500 && response.status <= 599)) {
    return executorError(
      ERROR_CODES.UNKNOWN_OUTCOME,
      'after-reconciliation',
      response.status,
      'upstream-ambiguous-status',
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

function responseAgents(value: unknown): readonly Record<string, unknown>[] {
  if (!isRecord(value)) return [];
  const embedded = value['_embedded'];
  if (!isRecord(embedded) || !Array.isArray(embedded['agents'])) return [];
  return embedded['agents'].filter(isRecord);
}

function responseId(value: unknown): string | undefined {
  return isRecord(value) && typeof value['id'] === 'string' ? value['id'] : undefined;
}

function assertCreateCorrelation(value: unknown, count: number): void {
  const agents = responseAgents(value);
  if (agents.length !== count)
    throw new Error('Amma agent response count does not match the submitted batch');
  const ids = agents.map((agent) => responseId(agent));
  if (ids.some((id) => id === undefined || !new RegExp(UUID_PATTERN, 'u').test(id))) {
    throw new Error('Amma agent response IDs are invalid');
  }
  const normalizedIds = ids.map((id) => id?.toLowerCase());
  if (new Set(normalizedIds).size !== normalizedIds.length) {
    throw new Error('Amma agent response IDs are not unique');
  }
}

function assertUpdateCorrelation(value: unknown, id: string): void {
  const actual = responseId(value);
  if (actual === undefined || actual.toLowerCase() !== id.toLowerCase()) {
    throw new Error('Amma agent response ID does not match the submitted target');
  }
}

export function parseAmmaAgentsMutationResponse(
  operationId: unknown,
  response: BoundedHttpResponse,
  correlation?: AmmaAgentsMutationResponseCorrelation,
): ResultEnvelope {
  const definition = ammaAgentsMutationOperationDefinition(operationId);
  const method = operationIdentityFromId(definition.id).method;
  const error = responseError(method, response);
  if (error !== undefined) return errorResult(definition.id, error);
  if (method === 'DELETE') {
    return response.status === 204 && response.body.byteLength === 0
      ? successResult(definition.id)
      : invalidMutationResponse(definition.id, response, 'delete-response-invalid');
  }
  if (response.body.byteLength === 0)
    return invalidMutationResponse(definition.id, response, 'response-body-empty');
  if (!jsonMediaType(response.headers.get('content-type'))) {
    return invalidMutationResponse(definition.id, response, 'response-media-type-invalid');
  }
  let value: unknown;
  try {
    value = response.json();
  } catch {
    return invalidMutationResponse(definition.id, response, 'response-json-invalid');
  }
  const validator = ammaAgentsMutationResponseValidators[definition.id];
  if (validator === undefined || !validator(value).success) {
    return invalidMutationResponse(definition.id, response, 'response-schema-invalid');
  }
  try {
    if (correlation?.kind === 'create') assertCreateCorrelation(value, correlation.count);
    if (correlation?.kind === 'update') assertUpdateCorrelation(value, correlation.id);
  } catch {
    return invalidMutationResponse(definition.id, response, 'response-correlation-invalid');
  }
  const parsed = JsonValueSchema.safeParse(value);
  return parsed.success
    ? successResult(definition.id, parsed.data)
    : invalidMutationResponse(definition.id, response, 'response-value-invalid');
}
export const parseAmmaAgentsWriteResponse = parseAmmaAgentsMutationResponse;
export const parseAmmaAgentMutationResponse = parseAmmaAgentsMutationResponse;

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

export function createAmmaAgentsMutationWorkflowHandlers(
  transport: ExecutorTransport,
  options: AmmaAgentsMutationHandlerOptions = {},
  composedRegistry?: Registry,
): AmmaAgentsMutationWorkflowHandlers {
  const policy = normalizeAmmaAgentsOriginPolicy(options);
  const handlers: Record<string, CustomWorkflowHandler> = {};
  for (const baseDefinition of definitions) {
    handlers[baseDefinition.id] = async ({
      arguments: argumentsValue,
      accountId,
      signal,
      observer,
    }) => {
      const composedOperation = composedRegistry?.operations[baseDefinition.id];
      const definition = effectiveDefinition(baseDefinition, composedOperation);
      const args = assertArguments(argumentsValue, definition.request.inputSchema);
      const identity = operationIdentityFromId(baseDefinition.id);
      const correlation: AmmaAgentsMutationResponseCorrelation | undefined =
        identity.method === 'POST'
          ? {
              kind: 'create',
              count: Array.isArray(args['body']) ? args['body'].length : 0,
            }
          : identity.method === 'PATCH'
            ? { kind: 'update', id: assertUuid(args['id'], 'requested ID') }
            : undefined;
      const secrets = headerSecretValues(args);
      const request = compileAmmaAgentsMutationRequest(
        baseDefinition.id,
        args,
        accountId,
        signal,
        composedOperation,
        policy,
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
        const result = parseAmmaAgentsMutationResponse(baseDefinition.id, upstream, correlation);
        return {
          result: redactResult(result, { recognizedSecrets: secrets }),
          dispatched: true,
        };
      } catch (error) {
        if (!dispatched) throw error;
        return {
          result: errorResult(baseDefinition.id, transportMutationFailure(error)),
          dispatched: true,
        };
      }
    };
  }
  return Object.freeze(handlers);
}
export const createAmmaAgentsWriteWorkflowHandlers = createAmmaAgentsMutationWorkflowHandlers;
export const createAmmaAgentMutationWorkflowHandlers = createAmmaAgentsMutationWorkflowHandlers;

export type AmmaAgentsMutationComposition = {
  readonly registry: Registry;
  readonly customWorkflowHandlers: AmmaAgentsMutationWorkflowHandlers;
  readonly mutationFieldExtractors: MutationFieldExtractors;
};
export type AmmaAgentsWriteComposition = AmmaAgentsMutationComposition;

export function composeAmmaAgentsMutation(
  registry: Registry,
  transport: ExecutorTransport,
  options: AmmaAgentsMutationHandlerOptions = {},
  overlayInput: unknown = ammaAgentsMutationOverlayProjection,
): AmmaAgentsMutationComposition {
  const composedRegistry = composeAmmaAgentsMutationRegistry(registry, overlayInput);
  return Object.freeze({
    registry: composedRegistry,
    customWorkflowHandlers: createAmmaAgentsMutationWorkflowHandlers(
      transport,
      options,
      composedRegistry,
    ),
    mutationFieldExtractors: ammaAgentsMutationFieldExtractors,
  });
}
export const composeAmmaAgentsWrite = composeAmmaAgentsMutation;
export const composeAmmaAgentMutation = composeAmmaAgentsMutation;
