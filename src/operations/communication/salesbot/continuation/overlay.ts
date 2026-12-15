import { canonicalOperationId, type OperationId } from '../../../../contracts/operation.js';
import type { JsonSchema } from '../../../../registry/types.js';

export const WIDGET_BOT_CONTINUE_PATH = '/api/v4/{bot_type}/{bot_id}/continue/{continue_id}';
export const WIDGET_BOT_CONTINUE_MAX_OBJECT_PROPERTIES = 64;
export const WIDGET_BOT_CONTINUE_MAX_ARRAY_ITEMS = 250;
export const WIDGET_BOT_CONTINUE_MAX_TEXT_LENGTH = 2048;
export const WIDGET_BOT_CONTINUE_MAX_DEPTH = 2;
const WIDGET_BOT_CONTINUE_SCHEMA_DEPTH = 1;
export const WIDGET_BOT_CONTINUE_BOT_TYPES = ['salesbot', 'marketingbot'] as const;
export type WidgetBotContinueBotType = (typeof WIDGET_BOT_CONTINUE_BOT_TYPES)[number];

export const widgetBotContinueId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'POST',
  path: WIDGET_BOT_CONTINUE_PATH,
});
export const WidgetBotContinue_continue = widgetBotContinueId;
export const widgetBotContinuationId = widgetBotContinueId;
export const widgetBotContinueOperationId = widgetBotContinueId;

export const widgetBotContinueOperationIds = Object.freeze({
  WidgetBotContinue_continue: widgetBotContinueId,
});
export const widgetBotContinuationOperationIds = widgetBotContinueOperationIds;

function boundedJsonValueSchema(depth: number): JsonSchema {
  const scalarValues: readonly JsonSchema[] = [
    { type: 'string', maxLength: WIDGET_BOT_CONTINUE_MAX_TEXT_LENGTH },
    { type: 'number' },
    { type: 'boolean' },
    { type: 'null' },
  ];
  if (depth === 0) return { anyOf: scalarValues };
  const nested = boundedJsonValueSchema(depth - 1);
  return {
    anyOf: [
      ...scalarValues,
      {
        type: 'array',
        maxItems: WIDGET_BOT_CONTINUE_MAX_ARRAY_ITEMS,
        items: nested,
      },
      {
        type: 'object',
        maxProperties: WIDGET_BOT_CONTINUE_MAX_OBJECT_PROPERTIES,
        propertyNames: { type: 'string', maxLength: WIDGET_BOT_CONTINUE_MAX_TEXT_LENGTH },
        additionalProperties: nested,
      },
    ],
  };
}

export const widgetBotContinueDataValueSchema = boundedJsonValueSchema(
  WIDGET_BOT_CONTINUE_SCHEMA_DEPTH,
);
export const widgetBotContinueDataSchema: JsonSchema = {
  type: 'object',
  maxProperties: WIDGET_BOT_CONTINUE_MAX_OBJECT_PROPERTIES,
  propertyNames: { type: 'string', maxLength: WIDGET_BOT_CONTINUE_MAX_TEXT_LENGTH },
  additionalProperties: widgetBotContinueDataValueSchema,
};

export const widgetBotContinueBodySchema: JsonSchema = {
  type: 'object',
  properties: {
    data: widgetBotContinueDataSchema,
  },
  required: [],
  additionalProperties: false,
  maxProperties: 1,
};
export const widgetBotContinuationBodySchema = widgetBotContinueBodySchema;

export const widgetBotContinueEmptyResponseSchema: JsonSchema = {
  type: 'object',
  properties: {
    _embedded: {
      type: 'object',
      maxProperties: WIDGET_BOT_CONTINUE_MAX_OBJECT_PROPERTIES,
      additionalProperties: widgetBotContinueDataValueSchema,
    },
    _links: {
      type: 'object',
      maxProperties: WIDGET_BOT_CONTINUE_MAX_OBJECT_PROPERTIES,
      additionalProperties: widgetBotContinueDataValueSchema,
    },
  },
  required: [],
  additionalProperties: widgetBotContinueDataValueSchema,
  maxProperties: WIDGET_BOT_CONTINUE_MAX_OBJECT_PROPERTIES,
};
export const widgetBotContinuationEmptyResponseSchema = widgetBotContinueEmptyResponseSchema;

export type WidgetBotContinueOverlayOperation = {
  readonly id: OperationId;
  readonly rawBody: false;
  readonly requestBodySchema: JsonSchema;
};

export const widgetBotContinueOverlayOperations: Readonly<
  Record<string, WidgetBotContinueOverlayOperation>
> = Object.freeze({
  [widgetBotContinueId]: {
    id: widgetBotContinueId,
    rawBody: false,
    requestBodySchema: widgetBotContinueBodySchema,
  },
});
export const widgetBotContinuationOverlayOperations = widgetBotContinueOverlayOperations;

export const widgetBotContinueOverlayProjection = {
  schema_version: 1,
  source_metadata: {
    route_schema: {
      path: 'https://github.com/Hexlet/amocrm-api/blob/5a24b11242c66c5b64e4a0d1c107a45ee9dfbab3/tsp-output/schema/openapi.yaml',
      revision: '5a24b11242c66c5b64e4a0d1c107a45ee9dfbab3',
      role: 'exact bot continuation route, method, operation ID and response extract',
    },
    local_model: {
      path: 'https://github.com/Hexlet/amocrm-api/blob/5a24b11242c66c5b64e4a0d1c107a45ee9dfbab3/sections/widgets.tsp',
      revision: '5a24b11242c66c5b64e4a0d1c107a45ee9dfbab3',
      role: 'secondary WidgetContinueRequest data model and bot type enum',
    },
    safety_boundary: {
      data: 'bounded JSON-safe object with bounded depth, strings, arrays and properties',
      execute_handlers: 'rejected; this adapter never requests server-side handler execution',
      origins:
        'no callback or target URL is inferred or fetched; URL-bearing target/callback fields require an explicit allowlist',
    },
    risk: {
      effect: 'external continuation may contact a recipient',
      confirmation: 'always under server-side confirmation classification',
      retry: 'none; mutation 408 and 5xx are UNKNOWN_OUTCOME after reconciliation',
    },
    composition: {
      consumer: 'operation registry',
      registry: 'composeWidgetBotContinueRegistry',
      handlers: 'createWidgetBotContinueWorkflowHandlers',
    },
  },
  operations: {
    [widgetBotContinueId]: {
      rawBody: false,
      requestBodySchema: widgetBotContinueBodySchema,
    },
  },
} as const;

export const widgetBotContinuationOverlayProjection = widgetBotContinueOverlayProjection;
export const widgetBotContinueOverlay = Object.freeze({
  schemaVersion: 1 as const,
  source: 'specs/overlays/communication/salesbot/continuation/operations.json',
  operations: widgetBotContinueOverlayOperations,
});
export const widgetBotContinuationOverlay = widgetBotContinueOverlay;
