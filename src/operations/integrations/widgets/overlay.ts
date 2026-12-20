import { canonicalOperationId, type OperationId } from '../../../contracts/operation.js';
import type { JsonSchema } from '../../../registry/types.js';

export const WIDGETS_PATH = '/api/v4/widgets';
export const WIDGETS_MAX_PAGE = 2_147_483_647;
export const WIDGETS_MAX_LIST_LIMIT = 250;

export const WIDGETS_MAX_CODE_LENGTH = 128;
export const WIDGETS_MAX_TEXT_LENGTH = 4096;
export const WIDGETS_MAX_PROPERTY_NAME_LENGTH = 256;
export const WIDGETS_MAX_OBJECT_PROPERTIES = 128;
export const WIDGETS_MAX_ARRAY_ITEMS = 250;
export const WIDGETS_MAX_SETTINGS_TEMPLATE_ITEMS = 128;
export const WIDGETS_MAX_LINK_PROPERTIES = 64;
export const WIDGETS_MAX_DEPTH = 8;

export const widgetsPageSchema: JsonSchema = {
  type: 'integer',
  format: 'int32',
  minimum: 1,
  maximum: WIDGETS_MAX_PAGE,
};

export const widgetsLimitSchema: JsonSchema = {
  type: 'integer',
  format: 'int32',
  minimum: 1,
  maximum: WIDGETS_MAX_LIST_LIMIT,
};

export const widgetsCodeSchema: JsonSchema = {
  type: 'string',
  minLength: 1,
  maxLength: WIDGETS_MAX_CODE_LENGTH,
};

export const widgetsOpaqueObjectSchema: JsonSchema = {
  type: 'object',
  maxProperties: WIDGETS_MAX_OBJECT_PROPERTIES,
  propertyNames: { type: 'string', maxLength: WIDGETS_MAX_PROPERTY_NAME_LENGTH },
  additionalProperties: true,
  unevaluatedProperties: {},
};

export const widgetsInstallBodySchema: JsonSchema = widgetsOpaqueObjectSchema;

export const widgetsListId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'GET',
  path: WIDGETS_PATH,
});
export const widgetsGetByCodeId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'GET',
  path: '/api/v4/widgets/{widget_code}',
});
export const widgetsInstallId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'POST',
  path: '/api/v4/widgets/{widget_code}',
});
export const widgetsUninstallId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'DELETE',
  path: '/api/v4/widgets/{widget_code}',
});

export const widgetOperationIds = Object.freeze({
  Widgets_list: widgetsListId,
  Widgets_getByCode: widgetsGetByCodeId,
  Widgets_install: widgetsInstallId,
  Widgets_uninstall: widgetsUninstallId,
});

export type WidgetOverlayOperation = {
  readonly id: OperationId;
  readonly rawBody: false;
  readonly requestBodySchema?: JsonSchema;
};

export const widgetsOverlayOperations: Readonly<Record<string, WidgetOverlayOperation>> =
  Object.freeze({
    [widgetsListId]: { id: widgetsListId, rawBody: false },
    [widgetsGetByCodeId]: { id: widgetsGetByCodeId, rawBody: false },
    [widgetsInstallId]: {
      id: widgetsInstallId,
      rawBody: false,
      requestBodySchema: widgetsInstallBodySchema,
    },
    [widgetsUninstallId]: { id: widgetsUninstallId, rawBody: false },
  });

export const widgetsOverlayProjection = {
  schema_version: 1,
  source_metadata: {
    route_schema: {
      path: 'https://github.com/Hexlet/amocrm-api/blob/5a24b11242c66c5b64e4a0d1c107a45ee9dfbab3/tsp-output/schema/openapi.yaml',
      revision: '5a24b11242c66c5b64e4a0d1c107a45ee9dfbab3',
      role: 'exact widget routes, methods, operation IDs and response extracts',
    },
    official_models: {
      path: 'https://github.com/Hexlet/amocrm-api/blob/5a24b11242c66c5b64e4a0d1c107a45ee9dfbab3/sections/widgets.tsp',
      role: 'widget request and response model shapes',
    },
    request_behavior: {
      list: 'page-and-limit query parameters',
      install_body: 'opaque bounded JSON object forwarded without interpretation',
      widget_code: 'bounded path value',
    },
    response_behavior: {
      media_type: 'application/json with HAL-shaped _links and _embedded fields',
      projection: 'bounded widget metadata only',
      runtime_execution: false,
    },
    risk: {
      install: 'high-risk account configuration change',
      uninstall: 'high-risk account configuration change',
      confirmation: 'required for install and uninstall',
      retry: 'safe reads only',
      unknown_outcome: 'after-dispatch reconciliation required',
    },
    composition: {
      consumer: 'operation registry',
      registry: 'composeWidgetsRegistry',
      handlers: 'createWidgetsWorkflowHandlers',
    },
  },
  operations: {
    [widgetsListId]: { rawBody: false },
    [widgetsGetByCodeId]: { rawBody: false },
    [widgetsInstallId]: {
      rawBody: false,
      requestBodySchema: widgetsInstallBodySchema,
    },
    [widgetsUninstallId]: { rawBody: false },
  },
} as const;

export const widgetOverlay = Object.freeze({
  schemaVersion: 1 as const,
  source: 'specs/overlays/integrations/widgets/operations.json',
  operations: widgetsOverlayOperations,
});
