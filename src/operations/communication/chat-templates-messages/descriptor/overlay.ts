import { canonicalOperationId, type OperationId } from '../../../../contracts/operation.js';

export const CHAT_TEMPLATES_MESSAGES_FAMILY = 'chat-templates-messages';
export const CHAT_TEMPLATES_MESSAGES_FAMILY_PATH = '@family/chat-templates-messages';

export const chatTemplatesMessagesFamilyId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'ANY',
  path: CHAT_TEMPLATES_MESSAGES_FAMILY_PATH,
});

export const chatTemplatesMessagesOperationIds = Object.freeze({});
export const chatTemplatesMessagesNonCallableIds = Object.freeze([chatTemplatesMessagesFamilyId]);
export const chatTemplatesMessagesDescriptorIds = chatTemplatesMessagesNonCallableIds;
export const chatTemplatesMessagesNonCallableOperationIds = chatTemplatesMessagesNonCallableIds;

export type ChatTemplatesMessagesOverlayOperation = {
  readonly id: OperationId;
  readonly rawBody: false;
};

export const chatTemplatesMessagesOverlayOperations: Readonly<
  Record<string, ChatTemplatesMessagesOverlayOperation>
> = Object.freeze({});

export const chatTemplatesMessagesEvidence = Object.freeze({
  family: CHAT_TEMPLATES_MESSAGES_FAMILY,
  nonCallable: Object.freeze([
    {
      id: chatTemplatesMessagesFamilyId,
      status: 'descriptor',
      dispatchable: false,
      note: 'The family has no local operation rows; this ANY descriptor is inventory-only and no HTTP request may be dispatched.',
    },
  ] as const),
} as const);

export const chatTemplatesMessagesOverlayProjection = {
  schema_version: 1,
  source_metadata: {
    inventory: {
      path: 'specs/inventory/operations.json',
      revision: '82f75806ca6b10298471f0b887a8d0dd5cf240c2',
      role: 'exact family-summary identity, included scope, documented availability and zero local operation-row evidence',
    },
    reconciliation: {
      path: 'specs/upstream/reconciliation.json',
      revision: '82f75806ca6b10298471f0b887a8d0dd5cf240c2',
      role: 'reported Kommo presence reconciled as family-summary-only with no local operation row',
    },
    evidence_limit:
      'Only the @family/chat-templates-messages family descriptor is claimed; no route, request or response schema, callable handler, or HTTP dispatch is asserted.',
  },
  composition: {
    consumer: 'operation registry',
    registry: 'composeChatTemplatesMessagesRegistry',
    handlers: 'none',
    extractors: 'none',
    status: 'descriptor-only; no callable operations',
  },
  operations: {},
} as const;

export const chatTemplatesMessagesOverlay = Object.freeze({
  schemaVersion: 1 as const,
  source: 'specs/overlays/communication/chat-templates-messages/operations.json',
  operations: chatTemplatesMessagesOverlayOperations,
});
