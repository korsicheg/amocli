import { canonicalOperationId, type OperationId } from '../../../contracts/operation.js';
import type { JsonSchema } from '../../../registry/types.js';

export const AMMA_AGENTS_PATH = '/api/v4/amma/agents' as const;
export const AMMA_AGENT_BY_ID_PATH = '/api/v4/amma/agents/{id}' as const;
export const AMMA_AGENTS_CREATE_PATH = AMMA_AGENTS_PATH;
export const AMMA_AGENT_CREATE_PATH = AMMA_AGENTS_CREATE_PATH;
export const AMMA_AGENT_UPDATE_PATH = AMMA_AGENT_BY_ID_PATH;
export const AMMA_AGENT_UPDATE_BY_ID_PATH = AMMA_AGENT_UPDATE_PATH;
export const AMMA_AGENTS_UPDATE_PATH = AMMA_AGENT_UPDATE_PATH;
export const AMMA_AGENTS_UPDATE_BY_ID_PATH = AMMA_AGENT_UPDATE_PATH;
export const AMMA_AGENT_DELETE_PATH = AMMA_AGENT_BY_ID_PATH;
export const AMMA_AGENT_DELETE_BY_ID_PATH = AMMA_AGENT_DELETE_PATH;
export const AMMA_AGENTS_DELETE_PATH = AMMA_AGENT_DELETE_PATH;
export const AMMA_AGENTS_DELETE_BY_ID_PATH = AMMA_AGENT_DELETE_PATH;

export const AMMA_AGENTS_CREATE_BATCH_MAX = 2;
export const AMMA_AGENT_NAME_MAX_LENGTH = 255;
export const AMMA_AGENT_DESCRIPTION_MAX_LENGTH = 1024;
export const AMMA_AGENT_AI_INSTRUCTIONS_MAX_LENGTH = 1024;
export const AMMA_AGENT_SYSTEM_PROMPT_MAX_LENGTH = 10_000;
export const AMMA_AGENT_URL_MAX_LENGTH = 2048;
export const AMMA_AGENT_MCP_HEADER_NAME_MAX_LENGTH = 128;
export const AMMA_AGENT_MCP_HEADER_VALUE_MAX_LENGTH = 1024;

const httpsUrlSyntax: JsonSchema = {
  type: 'string',
  minLength: 1,
  maxLength: AMMA_AGENT_URL_MAX_LENGTH,
  pattern: '^https://[^\\s]+$',
};
const nameSchema: JsonSchema = {
  type: 'string',
  minLength: 1,
  maxLength: AMMA_AGENT_NAME_MAX_LENGTH,
};
const descriptionSchema: JsonSchema = {
  type: 'string',
  minLength: 1,
  maxLength: AMMA_AGENT_DESCRIPTION_MAX_LENGTH,
};
const aiInstructionsSchema: JsonSchema = {
  type: 'string',
  maxLength: AMMA_AGENT_AI_INSTRUCTIONS_MAX_LENGTH,
};
const systemPromptSchema: JsonSchema = {
  type: 'string',
  minLength: 1,
  maxLength: AMMA_AGENT_SYSTEM_PROMPT_MAX_LENGTH,
};
const avatarCreateSchema = httpsUrlSyntax;
const avatarUpdateSchema: JsonSchema = {
  anyOf: [httpsUrlSyntax, { type: 'string', const: '' }],
};
const modelSizeSchema: JsonSchema = { type: 'string', enum: ['S', 'M', 'L'] };
const transportSchema: JsonSchema = { type: 'string', enum: ['streamable-http', 'sse'] };
const mcpHeadersSchema: JsonSchema = {
  type: 'object',
  propertyNames: {
    type: 'string',
    minLength: 1,
    maxLength: AMMA_AGENT_MCP_HEADER_NAME_MAX_LENGTH,
  },
  additionalProperties: {
    type: 'string',
    maxLength: AMMA_AGENT_MCP_HEADER_VALUE_MAX_LENGTH,
  },
};

function objectSchema(
  properties: Readonly<Record<string, JsonSchema>>,
  required: readonly string[] = [],
  maxProperties?: number,
  minProperties?: number,
): JsonSchema {
  return {
    type: 'object',
    properties,
    required,
    additionalProperties: false,
    ...(maxProperties === undefined ? {} : { maxProperties }),
    ...(minProperties === undefined ? {} : { minProperties }),
  };
}

export const ammaAgentMcpRequestSchema: JsonSchema = objectSchema(
  {
    url: httpsUrlSyntax,
    transport: transportSchema,
    headers: mcpHeadersSchema,
  },
  ['url'],
  3,
);
export const ammaAgentMcpHeadersSchema = mcpHeadersSchema;
export const ammaAgentMcpUrlSchema = httpsUrlSyntax;
export const ammaAgentAvatarUrlSchema = httpsUrlSyntax;
export const ammaAgentNameRequestSchema = nameSchema;
export const ammaAgentDescriptionRequestSchema = descriptionSchema;
export const ammaAgentAiInstructionsRequestSchema = aiInstructionsSchema;
export const ammaAgentSystemPromptRequestSchema = systemPromptSchema;
export const ammaAgentModelSizeRequestSchema = modelSizeSchema;
export const ammaAgentMcpTransportRequestSchema = transportSchema;

export const ammaAgentCreateItemSchema: JsonSchema = objectSchema(
  {
    name: nameSchema,
    description: descriptionSchema,
    ai_instructions: aiInstructionsSchema,
    system_prompt: systemPromptSchema,
    avatar: avatarCreateSchema,
    model_size: modelSizeSchema,
    mcp: ammaAgentMcpRequestSchema,
    is_active: { type: 'boolean' },
  },
  ['name', 'description', 'system_prompt', 'mcp'],
  8,
);
export const ammaAgentsCreateBodySchema: JsonSchema = {
  type: 'array',
  minItems: 1,
  maxItems: AMMA_AGENTS_CREATE_BATCH_MAX,
  items: ammaAgentCreateItemSchema,
};
export const ammaAgentCreateBodySchema = ammaAgentsCreateBodySchema;
export const ammaAgentsCreateRequestBodySchema = ammaAgentsCreateBodySchema;

export const ammaAgentUpdateBodySchema: JsonSchema = objectSchema(
  {
    name: nameSchema,
    description: descriptionSchema,
    ai_instructions: aiInstructionsSchema,
    system_prompt: systemPromptSchema,
    avatar: avatarUpdateSchema,
    model_size: modelSizeSchema,
    mcp: ammaAgentMcpRequestSchema,
    is_active: { type: 'boolean' },
  },
  [],
  8,
  1,
);
export const ammaAgentsUpdateBodySchema = ammaAgentUpdateBodySchema;
export const ammaAgentUpdateRequestBodySchema = ammaAgentUpdateBodySchema;

export const ammaAgentsMutationOperationIds = Object.freeze({
  AmmaAgents_create: canonicalOperationId({
    product: 'amocrm',
    service: 'amma',
    method: 'POST',
    path: AMMA_AGENTS_CREATE_PATH,
  }),
  AmmaAgents_update: canonicalOperationId({
    product: 'amocrm',
    service: 'amma',
    method: 'PATCH',
    path: AMMA_AGENT_UPDATE_PATH,
  }),
  AmmaAgents_delete: canonicalOperationId({
    product: 'amocrm',
    service: 'amma',
    method: 'DELETE',
    path: AMMA_AGENT_DELETE_PATH,
  }),
});

export const ammaAgentsWriteOperationIds = ammaAgentsMutationOperationIds;
export const ammaAgentsOperationIds = ammaAgentsMutationOperationIds;
export const ammaAgentOperationIds = ammaAgentsMutationOperationIds;
export const ammaAgentMutationOperationIds = ammaAgentsMutationOperationIds;
export const ammaAgentWriteOperationIds = ammaAgentsMutationOperationIds;
export const ammaAgentsCreateId = ammaAgentsMutationOperationIds.AmmaAgents_create;
export const ammaAgentsUpdateId = ammaAgentsMutationOperationIds.AmmaAgents_update;
export const ammaAgentsDeleteId = ammaAgentsMutationOperationIds.AmmaAgents_delete;
export const ammaAgentsCreateOperationId = ammaAgentsCreateId;
export const ammaAgentsUpdateOperationId = ammaAgentsUpdateId;
export const ammaAgentsDeleteOperationId = ammaAgentsDeleteId;
export const ammaAgentCreateId = ammaAgentsCreateId;
export const ammaAgentUpdateId = ammaAgentsUpdateId;
export const ammaAgentDeleteId = ammaAgentsDeleteId;
export const ammaAgentCreateOperationId = ammaAgentsCreateId;
export const ammaAgentUpdateOperationId = ammaAgentsUpdateId;
export const ammaAgentDeleteOperationId = ammaAgentsDeleteId;
export const ammaAgentCreate = ammaAgentsCreateId;
export const ammaAgentUpdate = ammaAgentsUpdateId;
export const ammaAgentDelete = ammaAgentsDeleteId;
export const AmmaAgent_create = ammaAgentsCreateId;
export const AmmaAgent_update = ammaAgentsUpdateId;
export const AmmaAgent_delete = ammaAgentsDeleteId;
export const AmmaAgents_create = ammaAgentsCreateId;
export const AmmaAgents_update = ammaAgentsUpdateId;
export const AmmaAgents_delete = ammaAgentsDeleteId;

export type AmmaAgentsMutationOverlayOperation = {
  readonly id: OperationId;
  readonly rawBody: false;
  readonly requestBodySchema?: JsonSchema;
};
export type AmmaAgentsWriteOverlayOperation = AmmaAgentsMutationOverlayOperation;

export const ammaAgentsMutationOverlayOperations: Readonly<
  Record<string, AmmaAgentsMutationOverlayOperation>
> = Object.freeze({
  [ammaAgentsCreateId]: {
    id: ammaAgentsCreateId,
    rawBody: false,
    requestBodySchema: ammaAgentsCreateBodySchema,
  },
  [ammaAgentsUpdateId]: {
    id: ammaAgentsUpdateId,
    rawBody: false,
    requestBodySchema: ammaAgentUpdateBodySchema,
  },
  [ammaAgentsDeleteId]: {
    id: ammaAgentsDeleteId,
    rawBody: false,
  },
});
export const ammaAgentsWriteOverlayOperations = ammaAgentsMutationOverlayOperations;
export const ammaAgentMutationOverlayOperations = ammaAgentsMutationOverlayOperations;

export const ammaAgentsMutationOverlayProjection = {
  schema_version: 1,
  source_metadata: {
    official_sources: [
      {
        url: 'https://www.amocrm.ru/developers/content/amma/amma-agents-api',
        role: 'official Amma agent create, update and delete methods, fields, statuses and response semantics',
      },
      {
        url: 'https://www.amocrm.ru/developers/content/amma/amma-capabilities',
        role: 'official MCP transport, public HTTPS and credential-boundary semantics',
      },
    ],
    source_snapshot: {
      path: 'specs/overlays/amma/mutations/official-source-snapshot.json',
      sha256: 'b1f1b938010f243f6589aaadcdfe34df4f7e31472d062facf7cca889188cf5d3',
      captured_on: '2026-09-14',
      redacted: true,
    },
    request_behavior: {
      create_method: 'POST',
      create_path: AMMA_AGENTS_CREATE_PATH,
      create_body: 'root array',
      create_batch_max: AMMA_AGENTS_CREATE_BATCH_MAX,
      create_required_fields: ['name', 'description', 'system_prompt', 'mcp.url'],
      create_optional_fields: [
        'ai_instructions',
        'avatar',
        'model_size',
        'is_active',
        'mcp.transport',
        'mcp.headers',
      ],
      update_method: 'PATCH',
      update_path: AMMA_AGENT_UPDATE_PATH,
      update_path_parameter: 'UUID string',
      update_body: 'bare object with at least one mutable property',
      update_mutable_fields: [
        'name',
        'description',
        'ai_instructions',
        'system_prompt',
        'avatar',
        'model_size',
        'mcp',
        'is_active',
      ],
      mcp_replacement: 'full replacement; omitted previous headers are removed',
      delete_method: 'DELETE',
      delete_path: AMMA_AGENT_DELETE_PATH,
      delete_body: 'none',
      no_request_id: true,
    },
    response_behavior: {
      create_status: 201,
      create_shape: 'HAL collection with _embedded.agents',
      update_status: 200,
      update_shape: 'bare detail agent object',
      update_correlation: 'response.id must equal the UUID captured before dispatch',
      delete_status: 204,
      delete_body: 'none',
      create_correlation:
        'item count only; no undocumented request_id is added or required; order-independent',
      mcp_headers: 'accepted only in request input and never modeled in responses',
    },
    security: {
      mcp_and_avatar: 'trusted exact HTTPS origin allowlists; no default allowlist',
      url_baseline: [
        'HTTPS only',
        'no credentials',
        'no explicit port',
        'reject private, loopback, link-local, reserved and local host forms',
      ],
      dispatch_boundary:
        'the adapter never calls MCP or avatar targets; only the account CRM transport is used',
      header_values:
        'secret-capable input; never included in audit metadata, errors, previews or output',
    },
    risk: {
      create: {
        effect: 'create-or-action',
        level: 'high',
        reversible: true,
        blast_radius: 'account',
        external_effect: 'may-contact-recipient',
        confirmation: 'always',
      },
      update: {
        effect: 'update',
        level: 'high',
        reversible: true,
        blast_radius: 'account',
        external_effect: 'may-contact-recipient',
        confirmation: 'always',
      },
      delete: {
        effect: 'delete-or-unlink',
        level: 'high',
        reversible: false,
        blast_radius: 'account',
        external_effect: 'may-contact-recipient',
        confirmation: 'always',
      },
    },
    mutation_safety: {
      retry: 'never',
      dispatch_failure: 'unknown-outcome',
      reconciliation: 'required-before-retry-or-cleanup',
      update_field_extraction: 'mcp replacement includes explicit removal-impact paths',
    },
    composition: {
      consumer: 'operation registry',
      registry: 'composeAmmaAgentsMutationRegistry',
      handlers: 'createAmmaAgentsMutationWorkflowHandlers',
      extractor: 'ammaAgentsMutationFieldExtractors',
      runtime: 'runtime-composition',
      global_inventory: 'not modified; coordinator-owned promotion remains pending',
    },
  },
  operations: {
    [ammaAgentsCreateId]: {
      rawBody: false,
      requestBodySchema: ammaAgentsCreateBodySchema,
    },
    [ammaAgentsUpdateId]: {
      rawBody: false,
      requestBodySchema: ammaAgentUpdateBodySchema,
    },
    [ammaAgentsDeleteId]: { rawBody: false },
  },
} as const;

export const ammaAgentsWriteOverlayProjection = ammaAgentsMutationOverlayProjection;
export const ammaAgentMutationOverlayProjection = ammaAgentsMutationOverlayProjection;
export const ammaAgentWriteOverlayProjection = ammaAgentsMutationOverlayProjection;
export const ammaAgentsMutationOverlay = Object.freeze({
  schemaVersion: 1 as const,
  source: 'specs/overlays/amma/mutations/operations.json',
  operations: ammaAgentsMutationOverlayOperations,
});
export const ammaAgentsWriteOverlay = ammaAgentsMutationOverlay;
export const ammaAgentMutationOverlay = ammaAgentsMutationOverlay;
