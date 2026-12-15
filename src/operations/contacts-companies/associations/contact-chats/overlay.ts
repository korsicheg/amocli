const MAX_SAFE_ID = Number.MAX_SAFE_INTEGER;
const API_MAX_ITEMS = 250;
const MAX_REQUEST_ID_LENGTH = 128;
const CHAT_UUID_PATTERN =
  '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';

const positiveId = {
  type: 'integer',
  format: 'int64',
  minimum: 1,
  maximum: MAX_SAFE_ID,
} as const;

const chatIdentifier = {
  type: 'string',
  minLength: 36,
  maxLength: 36,
  pattern: CHAT_UUID_PATTERN,
} as const;

const requestId = {
  type: 'string',
  minLength: 1,
  maxLength: MAX_REQUEST_ID_LENGTH,
} as const;

const chatLinkItem = {
  type: 'object',
  properties: {
    chat_id: chatIdentifier,
    contact_id: positiveId,
    request_id: requestId,
  },
  required: ['chat_id', 'contact_id'],
  additionalProperties: false,
} as const;

export const contactChatLinkBodySchema = {
  type: 'array',
  minItems: 1,
  maxItems: API_MAX_ITEMS,
  items: chatLinkItem,
} as const;

export const contactChatLinksResponseSchema = {
  type: 'object',
  properties: {
    _embedded: {
      type: 'object',
      properties: {
        chats: {
          type: 'array',
          minItems: 0,
          maxItems: API_MAX_ITEMS,
          items: chatLinkItem,
        },
      },
      required: ['chats'],
      additionalProperties: true,
    },
    _links: { type: 'object', additionalProperties: true },
  },
  required: ['_embedded'],
  additionalProperties: true,
} as const;

export const contactChatsLinkBodySchema = contactChatLinkBodySchema;
export const contactChatsResponseSchema = contactChatLinksResponseSchema;
export const contactChatResponseSchema = contactChatLinksResponseSchema;

export const contactChatOverlayProjection = {
  schema_version: 1,
  batch_limits: {
    api_max_items: 250,
    recommended_default_items: 50,
  },
  source_metadata: {
    local_schema: {
      path: 'https://github.com/Hexlet/amocrm-api/blob/5a24b11242c66c5b64e4a0d1c107a45ee9dfbab3/tsp-output/schema/openapi.yaml',
      revision: '5a24b11242c66c5b64e4a0d1c107a45ee9dfbab3',
      operation_ids: ['ContactChats_list', 'ContactChats_link'],
      route: '/api/v4/contacts/chats',
    },
    sdk_behavior: {
      source:
        'https://github.com/amocrm/amocrm-api-php/tree/a0072fec651b84500c6767f98bbab6d1c8df9ce4',
      filter_fields: ['contact_id', 'chat_id'],
      chat_identifier: 'UUID string in the checked-in SDK example',
      association_only:
        'The CRM endpoint links a chat identifier to a contact and does not send a message',
    },
  },
  composition: {
    consumer: 'operation registry',
    registry: 'composeContactChatsRegistry',
    handlers: 'createContactChatsWorkflowHandlers',
  },
  operations: {
    '["amocrm","crm","GET","/api/v4/contacts/chats"]': {
      rawBody: false,
    },
    '["amocrm","crm","POST","/api/v4/contacts/chats"]': {
      rawBody: false,
      requestBodySchema: contactChatLinkBodySchema,
    },
  },
} as const;

export const contactChatsOverlayProjection = contactChatOverlayProjection;
export const contactChatsMutationOverlayProjection = contactChatOverlayProjection;
export type ContactChatOverlayProjection = typeof contactChatOverlayProjection;
