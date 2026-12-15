import { canonicalOperationId, type OperationId } from '../../../contracts/operation.js';
import type { JsonSchema } from '../../../registry/types.js';

export const SHORT_LINKS_PATH = '/api/v4/short_links';
export const SHORT_LINKS_MAX_BATCH_SIZE = 250;
export const SHORT_LINKS_BATCH_MAX = SHORT_LINKS_MAX_BATCH_SIZE;
export const SHORT_LINKS_MAX_URL_LENGTH = 2048;
export const SHORT_LINKS_MAX_RESPONSE_ITEMS = SHORT_LINKS_MAX_BATCH_SIZE;
export const SHORT_LINKS_MAX_RESPONSE_LENGTH = SHORT_LINKS_MAX_URL_LENGTH;
export const SHORT_LINKS_MAX_OBJECT_PROPERTIES = 8;
export const SHORT_LINKS_MAX_LINK_PROPERTIES = 4;

const maxSafeId = Number.MAX_SAFE_INTEGER;
const shortLinksTextSchema: JsonSchema = {
  type: 'string',
  minLength: 1,
  maxLength: SHORT_LINKS_MAX_URL_LENGTH,
};
const shortLinksResponseTextSchema: JsonSchema = {
  type: 'string',
  maxLength: SHORT_LINKS_MAX_RESPONSE_LENGTH,
};

export const shortLinksPositiveIdSchema: JsonSchema = {
  type: 'integer',
  format: 'int64',
  minimum: 1,
  maximum: maxSafeId,
};
export const shortLinksEntityTypeSchema: JsonSchema = {
  type: 'string',
  enum: ['contacts'],
};

export const shortLinksMetadataSchema: JsonSchema = {
  type: 'object',
  properties: {
    entity_type: shortLinksEntityTypeSchema,
    entity_id: shortLinksPositiveIdSchema,
  },
  required: ['entity_type', 'entity_id'],
  additionalProperties: false,
  maxProperties: 2,
};

export const shortLinksCreateItemSchema: JsonSchema = {
  type: 'object',
  properties: {
    url: shortLinksTextSchema,
    metadata: shortLinksMetadataSchema,
  },
  required: ['url', 'metadata'],
  additionalProperties: false,
  maxProperties: 2,
};

export const shortLinksCreateBodySchema: JsonSchema = {
  type: 'array',
  minItems: 1,
  maxItems: SHORT_LINKS_MAX_BATCH_SIZE,
  items: shortLinksCreateItemSchema,
};
export const shortLinkCreateBodySchema = shortLinksCreateBodySchema;
export const shortLinksRequestBodySchema = shortLinksCreateBodySchema;

const shortLinksHalLinkSchema: JsonSchema = {
  type: 'object',
  properties: { href: shortLinksResponseTextSchema },
  required: ['href'],
  additionalProperties: false,
  maxProperties: 1,
};
const shortLinksLinksSchema: JsonSchema = {
  type: 'object',
  properties: { self: shortLinksHalLinkSchema },
  required: [],
  additionalProperties: false,
  maxProperties: SHORT_LINKS_MAX_LINK_PROPERTIES,
};

export const shortLinksResponseItemSchema: JsonSchema = {
  type: 'object',
  properties: {
    url: shortLinksResponseTextSchema,
    account_id: shortLinksPositiveIdSchema,
    metadata: shortLinksMetadataSchema,
  },
  required: ['url', 'account_id', 'metadata'],
  additionalProperties: false,
  maxProperties: 3,
};

export const shortLinksResponseSchema: JsonSchema = {
  type: 'object',
  properties: {
    _links: shortLinksLinksSchema,
    _embedded: {
      type: 'object',
      properties: {
        short_links: {
          type: 'array',
          minItems: 1,
          maxItems: SHORT_LINKS_MAX_RESPONSE_ITEMS,
          items: shortLinksResponseItemSchema,
        },
      },
      required: ['short_links'],
      additionalProperties: false,
      maxProperties: 1,
    },
  },
  required: ['_embedded'],
  additionalProperties: false,
  maxProperties: 2,
};
export const shortLinkResponseSchema = shortLinksResponseSchema;

export const shortLinksCreateId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'POST',
  path: SHORT_LINKS_PATH,
});
export const ShortLinks_create = shortLinksCreateId;
export const shortLinkCreateId = shortLinksCreateId;
export const shortLinksCreateOperationId = shortLinksCreateId;
export const shortLinkCreateOperationId = shortLinksCreateId;

export const shortLinksOperationIds = Object.freeze({
  ShortLinks_create: shortLinksCreateId,
});
export const shortLinkOperationIds = shortLinksOperationIds;

export type ShortLinksOverlayOperation = {
  readonly id: OperationId;
  readonly rawBody: false;
  readonly requestBodySchema: JsonSchema;
};

export const shortLinksOverlayOperations: Readonly<Record<string, ShortLinksOverlayOperation>> =
  Object.freeze({
    [shortLinksCreateId]: {
      id: shortLinksCreateId,
      rawBody: false,
      requestBodySchema: shortLinksCreateBodySchema,
    },
  });
export const shortLinkOverlayOperations = shortLinksOverlayOperations;

export const shortLinksOverlayProjection = {
  schema_version: 1,
  source_metadata: {
    route_schema: {
      path: 'https://github.com/Hexlet/amocrm-api/blob/5a24b11242c66c5b64e4a0d1c107a45ee9dfbab3/tsp-output/schema/openapi.yaml',
      revision: '5a24b11242c66c5b64e4a0d1c107a45ee9dfbab3',
      role: 'route, method and operation ID donor only; body/response shape is superseded by authoritative short-links evidence',
    },
    official_docs: {
      url: 'https://www.amocrm.ru/developers/content/crm_platform/short_links',
      retrieved_on: '2026-09-14',
      role: 'authoritative current route, batch body, metadata requirements, HAL response and status evidence',
    },
    official_sdk_model: {
      path: 'https://github.com/amocrm/amocrm-api-php/blob/a0072fec651b84500c6767f98bbab6d1c8df9ce4/src/AmoCRM/Models/ShortLinks/ShortLinkModel.php',
      revision: 'a0072fec651b84500c6767f98bbab6d1c8df9ce4',
      role: 'official model serialization and nonempty returned URL/metadata field restrictions',
    },
    official_sdk_service: {
      path: 'https://github.com/amocrm/amocrm-api-php/blob/a0072fec651b84500c6767f98bbab6d1c8df9ce4/src/AmoCRM/EntitiesServices/ShortLinks.php',
      revision: 'a0072fec651b84500c6767f98bbab6d1c8df9ce4',
      role: 'official collection addOne/processAction root-array and _embedded.short_links behavior',
    },
    own_overlay_conflict: {
      pinned_hexlet:
        'object {url} request and {short_link} response are incomplete for this endpoint',
      authoritative_shape:
        'nonempty array of {url, metadata.entity_type, metadata.entity_id} to HAL _embedded.short_links[] items',
      disposition:
        'follow current official docs and official SDK; retain only the pinned route/method donor',
    },
    request_behavior: {
      route: SHORT_LINKS_PATH,
      method: 'POST',
      root: 'nonempty array',
      max_batch_items: SHORT_LINKS_MAX_BATCH_SIZE,
      required_item_fields: ['url', 'metadata'],
      required_metadata_fields: ['entity_type', 'entity_id'],
      entity_type: 'contacts only',
      destination: 'trusted allowlist is composition-time policy and is not a request field',
    },
    response_behavior: {
      documented_success_status: 200,
      documented_media_type: 'application/hal+json',
      required_collection: '_embedded.short_links is nonempty',
      required_item_fields: ['url', 'account_id', 'metadata'],
      correlation:
        'response count, account_id and metadata entity pairs correlate to the submitted batch',
      output: 'bounded _embedded.short_links projection; {} and empty collections are invalid',
    },
    safety_boundary: {
      destination:
        'HTTPS public destinations only; credentials, explicit ports, fragments and private/local hosts are rejected',
      allowlist:
        'the trusted destination origin or exact URL allowlist is normalized and snapshotted at composition',
      network: 'the destination is never opened, resolved, followed or visited by this runtime',
    },
    risk: {
      effect: 'create-or-action',
      external_effect: 'creates-public-link',
      confirmation: 'always',
      retry: 'none; mutation 408 and 5xx are UNKNOWN_OUTCOME after reconciliation',
      invalid_response: 'UNKNOWN_OUTCOME after reconciliation',
    },
    privacy: {
      request: 'the original destination is forwarded only to the configured amoCRM endpoint',
      output:
        'only generated URL, account and correlated metadata are returned; request destinations are not echoed',
      visits: 'no browser, redirect follow, DNS lookup or destination fetch is performed',
    },
    verification: 'schema-tested only; no remote wire verification is claimed',
    composition: {
      consumer: 'operation registry',
      registry: 'composeShortLinksRegistry',
      handlers: 'createShortLinksWorkflowHandlers',
      extractor: 'shortLinksMutationFieldExtractors',
      runtime: 'runtime-composition',
    },
  },
  operations: {
    [shortLinksCreateId]: {
      rawBody: false,
      requestBodySchema: shortLinksCreateBodySchema,
    },
  },
} as const;

export const shortLinkOverlayProjection = shortLinksOverlayProjection;
export const shortLinksOverlay = Object.freeze({
  schemaVersion: 1 as const,
  source: 'specs/overlays/communication/short-links/operations.json',
  operations: shortLinksOverlayOperations,
});
export const shortLinkOverlay = shortLinksOverlay;
