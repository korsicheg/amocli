import { canonicalOperationId, type OperationId } from '../../../contracts/operation.js';
import type { JsonSchema } from '../../../registry/types.js';

export const WEBHOOK_MAX_DESTINATION_LENGTH = 2048;
export const WEBHOOK_MAX_EVENTS = 31;
export const WEBHOOK_MAX_SORT = 2_147_483_647;
export const WEBHOOK_MIN_SORT = -2_147_483_648;

export const WEBHOOK_EVENT_KEYS = Object.freeze([
  'responsible_lead',
  'responsible_contact',
  'responsible_company',
  'responsible_customer',
  'responsible_task',
  'restore_lead',
  'restore_contact',
  'restore_company',
  'add_lead',
  'add_contact',
  'add_company',
  'add_customer',
  'add_talk',
  'add_task',
  'update_lead',
  'update_contact',
  'update_company',
  'update_customer',
  'update_talk',
  'update_task',
  'delete_lead',
  'delete_contact',
  'delete_company',
  'delete_customer',
  'delete_task',
  'status_lead',
  'note_lead',
  'note_contact',
  'note_company',
  'note_customer',
  'add_chat_template_review',
] as const);

export type WebhookEvent = (typeof WEBHOOK_EVENT_KEYS)[number];
export const webhookEventKeys = WEBHOOK_EVENT_KEYS;
export const webhookEvents = WEBHOOK_EVENT_KEYS;

const destinationSyntaxSchema: JsonSchema = {
  type: 'string',
  minLength: 1,
  maxLength: WEBHOOK_MAX_DESTINATION_LENGTH,
  pattern: '^https://[^\\s#]+$',
};

const eventSchema: JsonSchema = {
  type: 'string',
  enum: [...WEBHOOK_EVENT_KEYS],
};

const settingsSchema: JsonSchema = {
  type: 'array',
  minItems: 1,
  maxItems: WEBHOOK_MAX_EVENTS,
  uniqueItems: true,
  items: eventSchema,
};

const filterSchema: JsonSchema = {
  type: 'object',
  properties: { destination: destinationSyntaxSchema },
  required: [],
  additionalProperties: false,
};

export const webhookSubscribeBodySchema: JsonSchema = {
  type: 'object',
  properties: {
    destination: destinationSyntaxSchema,
    settings: settingsSchema,
    sort: {
      type: 'integer',
      format: 'int32',
      minimum: WEBHOOK_MIN_SORT,
      maximum: WEBHOOK_MAX_SORT,
    },
  },
  required: ['destination', 'settings'],
  additionalProperties: false,
};

export const webhookUnsubscribeBodySchema: JsonSchema = {
  type: 'object',
  properties: { destination: destinationSyntaxSchema },
  required: ['destination'],
  additionalProperties: false,
};

export const webhooksSubscribeBodySchema = webhookSubscribeBodySchema;
export const webhooksUnsubscribeBodySchema = webhookUnsubscribeBodySchema;

export const webhooksListFilterSchema = filterSchema;
export const webhooksDestinationSchema = destinationSyntaxSchema;
export const webhooksSettingsSchema = settingsSchema;

export const webhooksListId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'GET',
  path: '/api/v4/webhooks',
});
export const webhooksSubscribeId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'POST',
  path: '/api/v4/webhooks',
});
export const webhooksUnsubscribeId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'DELETE',
  path: '/api/v4/webhooks',
});

export const webhookListId = webhooksListId;
export const webhookSubscribeId = webhooksSubscribeId;
export const webhookUnsubscribeId = webhooksUnsubscribeId;
export const Webhooks_list = webhooksListId;
export const Webhooks_subscribe = webhooksSubscribeId;
export const Webhooks_unsubscribe = webhooksUnsubscribeId;

export const webhookOperationIds = Object.freeze({
  Webhooks_list: webhooksListId,
  Webhooks_subscribe: webhooksSubscribeId,
  Webhooks_unsubscribe: webhooksUnsubscribeId,
});
export const webhooksOperationIds = webhookOperationIds;

export type WebhookOverlayOperation = {
  readonly id: OperationId;
  readonly rawBody: false;
  readonly requestBodySchema?: JsonSchema;
};

export const webhookOverlayOperations: Readonly<Record<string, WebhookOverlayOperation>> =
  Object.freeze({
    [webhooksListId]: { id: webhooksListId, rawBody: false },
    [webhooksSubscribeId]: {
      id: webhooksSubscribeId,
      rawBody: false,
      requestBodySchema: webhookSubscribeBodySchema,
    },
    [webhooksUnsubscribeId]: {
      id: webhooksUnsubscribeId,
      rawBody: false,
      requestBodySchema: webhookUnsubscribeBodySchema,
    },
  });

export const webhooksOverlayProjection = {
  schema_version: 1,
  source_metadata: {
    route_schema: {
      path: 'https://github.com/Hexlet/amocrm-api/blob/5a24b11242c66c5b64e4a0d1c107a45ee9dfbab3/tsp-output/schema/openapi.yaml',
      revision: '5a24b11242c66c5b64e4a0d1c107a45ee9dfbab3',
      role: 'exact webhook routes, methods, operation IDs and response extracts',
    },
    official_models: {
      path: 'https://github.com/Hexlet/amocrm-api/blob/5a24b11242c66c5b64e4a0d1c107a45ee9dfbab3/sections/webhooks.tsp',
      role: 'webhook request and response model shapes',
    },
    behavior: {
      destination: 'strict-https-and-configured-callback-allowlist',
      settings: 'closed-official-event-enum',
      unsubscribe: 'destination-wide-and-body-bearing-delete',
      inbound_receiver: false,
    },
    risk: {
      mutations: 'high-risk-account-configuration-change',
      confirmation: 'required',
      retry: 'none',
      unknown_outcome: 'after-dispatch-reconciliation-required',
    },
    composition: {
      consumer: 'operation registry',
      registry: 'composeWebhooksRegistry',
      handlers: 'createWebhookWorkflowHandlers',
    },
  },
  operations: {
    [webhooksListId]: { rawBody: false },
    [webhooksSubscribeId]: { rawBody: false, requestBodySchema: webhookSubscribeBodySchema },
    [webhooksUnsubscribeId]: {
      rawBody: false,
      requestBodySchema: webhookUnsubscribeBodySchema,
    },
  },
} as const;

export const webhookOverlayProjection = webhooksOverlayProjection;
export const webhookOverlay = Object.freeze({
  schemaVersion: 1 as const,
  source: 'specs/overlays/integrations/webhooks/operations.json',
  operations: webhookOverlayOperations,
});
export const webhooksOverlay = webhookOverlay;
