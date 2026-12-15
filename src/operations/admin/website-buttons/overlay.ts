import { canonicalOperationId, type OperationId } from '../../../contracts/operation.js';
import type { JsonSchema } from '../../../registry/types.js';

export const WEBSITE_BUTTONS_PATH = '/api/v4/website_buttons';
export const WEBSITE_BUTTONS_BY_SOURCE_ID_PATH = `${WEBSITE_BUTTONS_PATH}/{source_id}`;
export const WEBSITE_BUTTONS_ONLINE_CHAT_PATH = `${WEBSITE_BUTTONS_BY_SOURCE_ID_PATH}/online_chat`;

export const WEBSITE_BUTTONS_MAX_PAGE = 2_147_483_647;
export const WEBSITE_BUTTONS_MAX_LIST_LIMIT = 250;
export const WEBSITE_BUTTONS_MAX_RESPONSE_ITEMS = WEBSITE_BUTTONS_MAX_LIST_LIMIT;
export const WEBSITE_BUTTONS_MAX_TEXT_LENGTH = 4096;
export const WEBSITE_BUTTONS_MAX_URL_LENGTH = WEBSITE_BUTTONS_MAX_TEXT_LENGTH;
export const WEBSITE_BUTTONS_MAX_DOMAIN_LENGTH = 253;
export const WEBSITE_BUTTONS_MAX_TRUSTED_WEBSITES = 250;
export const WEBSITE_BUTTONS_MAX_LINK_PROPERTIES = 64;
export const WEBSITE_BUTTONS_MAX_OPAQUE_PROPERTIES = 128;
export const WEBSITE_BUTTONS_MAX_OPAQUE_DEPTH = 8;
export const WEBSITE_BUTTONS_MAX_SCRIPT_LENGTH = 65_536;

const MAX_SAFE_ID = Number.MAX_SAFE_INTEGER;

export const websiteButtonsPageSchema: JsonSchema = {
  type: 'integer',
  format: 'int32',
  minimum: 1,
  maximum: WEBSITE_BUTTONS_MAX_PAGE,
};

export const websiteButtonsLimitSchema: JsonSchema = {
  type: 'integer',
  format: 'int32',
  minimum: 1,
  maximum: WEBSITE_BUTTONS_MAX_LIST_LIMIT,
};

export const websiteButtonsSourceIdSchema: JsonSchema = {
  type: 'integer',
  format: 'int64',
  minimum: 1,
  maximum: MAX_SAFE_ID,
};

export const websiteButtonsTextSchema: JsonSchema = {
  type: 'string',
  maxLength: WEBSITE_BUTTONS_MAX_TEXT_LENGTH,
};

export const websiteButtonsQueryWithSchema: JsonSchema = {
  type: 'string',
  maxLength: WEBSITE_BUTTONS_MAX_TEXT_LENGTH,
};

export const websiteButtonsTrustedWebsiteSchema: JsonSchema = {
  type: 'string',
  minLength: 3,
  maxLength: WEBSITE_BUTTONS_MAX_DOMAIN_LENGTH,
  pattern:
    '^(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\\.)+[A-Za-z](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\\.?$',
};

export const websiteButtonsCreateBodySchema: JsonSchema = {
  type: 'object',
  properties: {
    pipeline_id: websiteButtonsSourceIdSchema,
    trusted_websites: {
      type: 'array',
      maxItems: WEBSITE_BUTTONS_MAX_TRUSTED_WEBSITES,
      items: websiteButtonsTrustedWebsiteSchema,
    },
    is_used_in_app: { type: 'boolean' },
  },
  required: ['pipeline_id'],
  additionalProperties: false,
  maxProperties: 3,
};

export const websiteButtonsUpdateBodySchema: JsonSchema = {
  type: 'object',
  properties: {
    trusted_websites: {
      type: 'object',
      properties: {
        add: {
          type: 'array',
          maxItems: WEBSITE_BUTTONS_MAX_TRUSTED_WEBSITES,
          items: websiteButtonsTrustedWebsiteSchema,
        },
      },
      required: ['add'],
      additionalProperties: false,
      maxProperties: 1,
    },
  },
  required: ['trusted_websites'],
  additionalProperties: false,
  maxProperties: 1,
};

export const websiteButtonsCreateRequestBodySchema = websiteButtonsCreateBodySchema;
export const websiteButtonsUpdateRequestBodySchema = websiteButtonsUpdateBodySchema;

export const websiteButtonsOperationIds = Object.freeze({
  WebsiteButtons_list: canonicalOperationId({
    product: 'amocrm',
    service: 'crm',
    method: 'GET',
    path: WEBSITE_BUTTONS_PATH,
  }),
  WebsiteButtons_getBySourceId: canonicalOperationId({
    product: 'amocrm',
    service: 'crm',
    method: 'GET',
    path: WEBSITE_BUTTONS_BY_SOURCE_ID_PATH,
  }),
  WebsiteButtons_create: canonicalOperationId({
    product: 'amocrm',
    service: 'crm',
    method: 'POST',
    path: WEBSITE_BUTTONS_PATH,
  }),
  WebsiteButtons_update: canonicalOperationId({
    product: 'amocrm',
    service: 'crm',
    method: 'PATCH',
    path: WEBSITE_BUTTONS_BY_SOURCE_ID_PATH,
  }),
  WebsiteButtons_connectOnlineChat: canonicalOperationId({
    product: 'amocrm',
    service: 'crm',
    method: 'POST',
    path: WEBSITE_BUTTONS_ONLINE_CHAT_PATH,
  }),
});

export const websiteButtonsListId = websiteButtonsOperationIds.WebsiteButtons_list;
export const websiteButtonsGetBySourceIdId =
  websiteButtonsOperationIds.WebsiteButtons_getBySourceId;
export const websiteButtonsCreateId = websiteButtonsOperationIds.WebsiteButtons_create;
export const websiteButtonsUpdateId = websiteButtonsOperationIds.WebsiteButtons_update;
export const websiteButtonsConnectOnlineChatId =
  websiteButtonsOperationIds.WebsiteButtons_connectOnlineChat;

export const WebsiteButtons_list = websiteButtonsListId;
export const WebsiteButtons_getBySourceId = websiteButtonsGetBySourceIdId;
export const WebsiteButtons_create = websiteButtonsCreateId;
export const WebsiteButtons_update = websiteButtonsUpdateId;
export const WebsiteButtons_connectOnlineChat = websiteButtonsConnectOnlineChatId;

export const websiteButtonListId = websiteButtonsListId;
export const websiteButtonGetBySourceIdId = websiteButtonsGetBySourceIdId;
export const websiteButtonCreateId = websiteButtonsCreateId;
export const websiteButtonUpdateId = websiteButtonsUpdateId;
export const websiteButtonConnectOnlineChatId = websiteButtonsConnectOnlineChatId;
export const websiteButtonOperationIds = websiteButtonsOperationIds;
export const websiteButtonsReadOperationIds = websiteButtonsOperationIds;
export const websiteButtonsMutationOperationIds = websiteButtonsOperationIds;
export const websiteButtonReadOperationIds = websiteButtonsOperationIds;
export const websiteButtonMutationOperationIds = websiteButtonsOperationIds;

export type WebsiteButtonsOverlayOperation = {
  readonly id: OperationId;
  readonly rawBody: false;
  readonly requestBodySchema?: JsonSchema;
};
export type WebsiteButtonOverlayOperation = WebsiteButtonsOverlayOperation;

export const websiteButtonsOverlayOperations: Readonly<
  Record<string, WebsiteButtonsOverlayOperation>
> = Object.freeze({
  [websiteButtonsListId]: { id: websiteButtonsListId, rawBody: false },
  [websiteButtonsGetBySourceIdId]: { id: websiteButtonsGetBySourceIdId, rawBody: false },
  [websiteButtonsCreateId]: {
    id: websiteButtonsCreateId,
    rawBody: false,
    requestBodySchema: websiteButtonsCreateBodySchema,
  },
  [websiteButtonsUpdateId]: {
    id: websiteButtonsUpdateId,
    rawBody: false,
    requestBodySchema: websiteButtonsUpdateBodySchema,
  },
  [websiteButtonsConnectOnlineChatId]: {
    id: websiteButtonsConnectOnlineChatId,
    rawBody: false,
  },
});

export const websiteButtonOverlayOperations = websiteButtonsOverlayOperations;

export const websiteButtonsOverlayProjection = {
  schema_version: 1,
  source_metadata: {
    route_schema: {
      path: 'https://github.com/Hexlet/amocrm-api/blob/5a24b11242c66c5b64e4a0d1c107a45ee9dfbab3/tsp-output/schema/openapi.yaml',
      revision: '5a24b11242c66c5b64e4a0d1c107a45ee9dfbab3',
      role: 'exact website-button routes, methods, operation IDs and response extracts',
    },
    model_schema: {
      path: 'https://github.com/Hexlet/amocrm-api/blob/5a24b11242c66c5b64e4a0d1c107a45ee9dfbab3/sections/sources.tsp',
      role: 'WebsiteButtons request and response models; script is data and is never executed',
    },
    corroboration: {
      path: 'https://github.com/amocrm/amocrm-api-php/blob/a0072fec651b84500c6767f98bbab6d1c8df9ce4/examples/website_buttons_actions.php',
      revision: 'a0072fec651b84500c6767f98bbab6d1c8df9ce4',
      role: 'official SDK examples show trusted_websites as bare domains such as amocrm.ru and kommo.com',
    },
    request_behavior: {
      list: 'with, page and limit query parameters',
      get_by_source_id: 'source_id path parameter and with query parameter',
      create: 'JSON object with required pipeline_id and optional trusted_websites/is_used_in_app',
      update: 'JSON object replacing trusted website additions under trusted_websites.add',
      connect_online_chat: 'bodyless POST targeted by source_id',
      trusted_websites: 'bounded bare domain values; no arbitrary JavaScript execution',
    },
    response_behavior: {
      documented_success_status: 200,
      documented_media_type: 'application/json',
      response_items_max: WEBSITE_BUTTONS_MAX_RESPONSE_ITEMS,
      opaque_max_properties: WEBSITE_BUTTONS_MAX_OPAQUE_PROPERTIES,
      opaque_max_depth: WEBSITE_BUTTONS_MAX_OPAQUE_DEPTH,
      script_max_length: WEBSITE_BUTTONS_MAX_SCRIPT_LENGTH,
      account_binding: 'button account_id must match the configured account when present',
      source_binding: 'button source_id must match the requested source for source-scoped calls',
      runtime_execution: false,
    },
    risk: {
      create: 'high-risk account configuration change',
      update: 'high-risk trusted-domain configuration change',
      connect_online_chat: 'high-risk account/channel configuration change',
      confirmation: 'required for all mutations',
      retry: 'safe reads only',
      unknown_outcome:
        'after-dispatch reconciliation required; mutation responses are never retried',
    },
    authorization: {
      forbidden_status: 403,
      mapping: 'AUTHENTICATION_ERROR',
      reason: 'upstream-rights',
    },
    composition: {
      consumer: 'operation registry',
      registry: 'composeWebsiteButtonsRegistry',
      handlers: 'createWebsiteButtonsWorkflowHandlers',
      extractor: 'websiteButtonsMutationFieldExtractors',
      runtime: 'runtime-composition',
    },
  },
  operations: {
    [websiteButtonsListId]: { rawBody: false },
    [websiteButtonsGetBySourceIdId]: { rawBody: false },
    [websiteButtonsCreateId]: {
      rawBody: false,
      requestBodySchema: websiteButtonsCreateBodySchema,
    },
    [websiteButtonsUpdateId]: {
      rawBody: false,
      requestBodySchema: websiteButtonsUpdateBodySchema,
    },
    [websiteButtonsConnectOnlineChatId]: { rawBody: false },
  },
} as const;
export const websiteButtonOverlayProjection = websiteButtonsOverlayProjection;
export const websiteButtonsOverlay = Object.freeze({
  schemaVersion: 1 as const,
  source: 'specs/overlays/admin/website-buttons/operations.json',
  operations: websiteButtonsOverlayOperations,
});
export const websiteButtonOverlay = websiteButtonsOverlay;
