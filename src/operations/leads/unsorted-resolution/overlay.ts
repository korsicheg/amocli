import { canonicalOperationId } from '../../../contracts/operation.js';
import type { JsonSchema } from '../../../registry/types.js';

const MAX_SAFE_ID = Number.MAX_SAFE_INTEGER;
const MAX_UID_LENGTH = 128;

export const unsortedAcceptId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'POST',
  path: '/api/v4/leads/unsorted/{uid}/accept',
});
export const unsortedLinkId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'POST',
  path: '/api/v4/leads/unsorted/{uid}/link',
});
export const unsortedDeclineId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'DELETE',
  path: '/api/v4/leads/unsorted/{uid}/decline',
});

export const unsortedLeadsAcceptId = unsortedAcceptId;
export const unsortedLeadsDeclineId = unsortedDeclineId;

const uidSchema: JsonSchema = {
  type: 'string',
  minLength: 1,
  maxLength: MAX_UID_LENGTH,
};
const integerIdSchema: JsonSchema = {
  type: 'integer',
  format: 'int64',
  minimum: 0,
  maximum: MAX_SAFE_ID,
};
const categorySchema: JsonSchema = {
  type: 'string',
  enum: ['sip', 'forms', 'chats', 'mail'],
};
const timestampSchema: JsonSchema = {
  type: 'integer',
  format: 'int64',
  minimum: 0,
  maximum: MAX_SAFE_ID,
};

function objectSchema(
  properties: Readonly<Record<string, JsonSchema>>,
  required: readonly string[] = [],
  additionalProperties = false,
): JsonSchema {
  return { type: 'object', properties, required, additionalProperties };
}

const entityReferenceSchema: JsonSchema = {
  type: 'object',
  additionalProperties: true,
};
const embeddedResolutionSchema = objectSchema(
  {
    leads: { type: 'array', items: entityReferenceSchema },
    contacts: { type: 'array', items: entityReferenceSchema },
    companies: { type: 'array', items: entityReferenceSchema },
  },
  [],
  true,
);

export const unsortedAcceptRequestBodySchema: JsonSchema = objectSchema({
  status_id: integerIdSchema,
  user_id: integerIdSchema,
});

export const unsortedDeclineRequestBodySchema: JsonSchema = objectSchema({
  user_id: integerIdSchema,
});

export const unsortedAcceptResponseSchema: JsonSchema = objectSchema(
  {
    uid: uidSchema,
    category: categorySchema,
    pipeline_id: integerIdSchema,
    created_at: timestampSchema,
    _embedded: embeddedResolutionSchema,
    _links: { type: 'object', additionalProperties: true },
  },
  ['uid', 'category', 'pipeline_id', 'created_at'],
  true,
);

export const unsortedLinkResponseSchema: JsonSchema = objectSchema(
  {
    uid: uidSchema,
    _embedded: embeddedResolutionSchema,
    _links: { type: 'object', additionalProperties: true },
  },
  ['uid'],
  true,
);

export const unsortedDeclineResponseSchema = unsortedAcceptResponseSchema;
export const unsortedResolutionResponseSchema = unsortedAcceptResponseSchema;

export const unsortedResolutionOverlayProjection = {
  schema_version: 1,
  operations: {
    [unsortedAcceptId]: {
      requestBodySchema: unsortedAcceptRequestBodySchema,
    },
    [unsortedLinkId]: {},
    [unsortedDeclineId]: {
      requestBodySchema: unsortedDeclineRequestBodySchema,
    },
  },
} as const;

export const unsortedResolutionOverlay = unsortedResolutionOverlayProjection;

export {
  categorySchema,
  embeddedResolutionSchema,
  entityReferenceSchema,
  integerIdSchema,
  timestampSchema,
  uidSchema,
};
