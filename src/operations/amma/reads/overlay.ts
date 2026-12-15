import { canonicalOperationId, type OperationId } from '../../../contracts/operation.js';
import type { JsonSchema } from '../../../registry/types.js';

export const AMMA_AGENTS_PATH = '/api/v4/amma/agents' as const;
export const AMMA_AGENT_BY_ID_PATH = '/api/v4/amma/agents/{id}' as const;
export const AMMA_AGENTS_LIST_PATH = AMMA_AGENTS_PATH;
export const AMMA_AGENTS_GET_BY_ID_PATH = AMMA_AGENT_BY_ID_PATH;
export const AMMA_AGENT_GET_BY_ID_PATH = AMMA_AGENT_BY_ID_PATH;

export const ammaAgentsReadOperationIds = Object.freeze({
  AmmaAgents_list: canonicalOperationId({
    product: 'amocrm',
    service: 'amma',
    method: 'GET',
    path: AMMA_AGENTS_PATH,
  }),
  AmmaAgents_getById: canonicalOperationId({
    product: 'amocrm',
    service: 'amma',
    method: 'GET',
    path: AMMA_AGENT_BY_ID_PATH,
  }),
});

export const ammaAgentsListId = ammaAgentsReadOperationIds.AmmaAgents_list;
export const ammaAgentsGetByIdId = ammaAgentsReadOperationIds.AmmaAgents_getById;
export const ammaAgentListId = ammaAgentsListId;
export const ammaAgentGetByIdId = ammaAgentsGetByIdId;
export const ammaAgentsListOperationId = ammaAgentsListId;
export const ammaAgentsGetByIdOperationId = ammaAgentsGetByIdId;
export const ammaAgentListOperationId = ammaAgentListId;
export const ammaAgentGetByIdOperationId = ammaAgentGetByIdId;
export const AmmaAgents_list = ammaAgentsListId;
export const AmmaAgents_getById = ammaAgentsGetByIdId;

export const ammaAgentsOperationIds = ammaAgentsReadOperationIds;
export const ammaAgentOperationIds = ammaAgentsReadOperationIds;
export const ammaAgentsReadOperationIdsMap = ammaAgentsReadOperationIds;
export const ammaAgentReadOperationIds = ammaAgentsReadOperationIds;
export const ammaAgentsReadOverlayOperationIds = ammaAgentsReadOperationIds;
export const ammaAgentReadOverlayOperationIds = ammaAgentsReadOperationIds;
export const ammaAgentsOverlayOperationIds = ammaAgentsReadOperationIds;
export const ammaAgentOverlayOperationIds = ammaAgentsReadOperationIds;

export type AmmaAgentsReadOverlayOperation = {
  readonly id: OperationId;
  readonly rawBody: false;
  readonly requestBodySchema?: JsonSchema;
};
export type AmmaAgentReadOverlayOperation = AmmaAgentsReadOverlayOperation;

export const ammaAgentsReadOverlayOperations: Readonly<
  Record<string, AmmaAgentsReadOverlayOperation>
> = Object.freeze({
  [ammaAgentsListId]: { id: ammaAgentsListId, rawBody: false },
  [ammaAgentsGetByIdId]: { id: ammaAgentsGetByIdId, rawBody: false },
});

export const ammaAgentReadOverlayOperations = ammaAgentsReadOverlayOperations;
export const ammaAgentsOverlayOperations = ammaAgentsReadOverlayOperations;
export const ammaAgentOverlayOperations = ammaAgentsReadOverlayOperations;

export const ammaAgentsReadOverlayProjection = {
  schema_version: 1,
  source_metadata: {
    official_sources: [
      {
        url: 'https://www.amocrm.ru/developers/content/amma/amma-agents-api',
        role: 'official Amma agents API methods, query, response and status semantics',
      },
      {
        url: 'https://www.amocrm.ru/developers/content/amma/amma-capabilities',
        role: 'official Amma capability, MCP transport and credential-boundary semantics',
      },
    ],
    source_snapshot: {
      path: 'specs/overlays/amma/reads/official-source-snapshot.json',
      sha256: 'dfd468a72f55630ce4d8e692d37b6077d8bbf248a4483b8ee4953e71b4580726',
      captured_on: '2026-09-14',
      redacted: true,
    },
    request_behavior: {
      list_method: 'GET',
      list_path: AMMA_AGENTS_PATH,
      list_query: {
        page: { minimum: 1, default: 1 },
        limit: { minimum: 1, maximum: 50, default: 50 },
      },
      get_method: 'GET',
      get_path: AMMA_AGENT_BY_ID_PATH,
      get_path_parameter: 'UUID string',
      body: 'none',
    },
    response_behavior: {
      documented_success_status: 200,
      documented_empty_list_status: 204,
      documented_media_type: 'application/json',
      list_shape: 'HAL collection with _embedded.agents',
      get_shape: 'bare agent object',
      list_excluded_fields: ['system_prompt', 'ai_instructions', 'created_by'],
      unexpected_mcp_headers: 'rejected and never exposed; only mcp.has_headers is modeled',
      nullable_or_missing_noncritical_fields: true,
    },
    auth: {
      service: 'amma',
      service_origin: 'account-subdomain',
      credential_audience: 'crm-service',
      required_scopes: ['amma'],
      mechanism: 'access-token-bearer through the existing account CRM transport',
    },
    feature_gate: {
      availability: 'feature-gated',
      account_unavailable_status: 402,
      missing_scope_status: 403,
      mapping: 'FEATURE_UNAVAILABLE',
    },
    errors: {
      validation_statuses: [400, 422],
      authentication_statuses: [401],
      get_not_found_status: 404,
      safe_retry_statuses: [408, 429, 500, 502, 503, 504],
      retry: 'safe GET reads only',
    },
    composition: {
      consumer: 'operation registry',
      registry: 'composeAmmaAgentsReadRegistry',
      handlers: 'createAmmaAgentsReadWorkflowHandlers',
      runtime: 'runtime-composition',
      public_mcp_url: 'supplied by the caller; not hosted here',
      global_inventory: 'not modified; runtime composition tracked separately',
    },
  },
  operations: {
    [ammaAgentsListId]: { rawBody: false },
    [ammaAgentsGetByIdId]: { rawBody: false },
  },
} as const;

export const ammaAgentReadOverlayProjection = ammaAgentsReadOverlayProjection;
export const ammaAgentsOverlayProjection = ammaAgentsReadOverlayProjection;
export const ammaAgentOverlayProjection = ammaAgentsReadOverlayProjection;

export const ammaAgentsReadOverlay = Object.freeze({
  schemaVersion: 1 as const,
  source: 'specs/overlays/amma/reads/operations.json',
  operations: ammaAgentsReadOverlayOperations,
});
export const ammaAgentReadOverlay = ammaAgentsReadOverlay;
export const ammaAgentsOverlay = ammaAgentsReadOverlay;
export const ammaAgentOverlay = ammaAgentsReadOverlay;
