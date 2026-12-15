import { OperationIdSchema, type OperationId } from '../../../../contracts/operation.js';
import { normalizeOverlay, type NormalizedOverlay } from '../../../../registry/overlay.js';
import type { Registry } from '../../../../registry/types.js';
import {
  CHAT_TEMPLATES_MESSAGES_FAMILY,
  CHAT_TEMPLATES_MESSAGES_FAMILY_PATH,
  chatTemplatesMessagesEvidence,
  chatTemplatesMessagesFamilyId,
  chatTemplatesMessagesOverlayProjection,
} from './overlay.js';

export * from './overlay.js';

export type ChatTemplatesMessagesDescriptor = {
  readonly id: OperationId;
  readonly status: 'descriptor';
  readonly dispatchable: false;
  readonly note: string;
};

export const chatTemplatesMessagesDescriptors: readonly ChatTemplatesMessagesDescriptor[] =
  Object.freeze(chatTemplatesMessagesEvidence.nonCallable);
export const chatTemplatesMessagesNonCallableDescriptors = chatTemplatesMessagesDescriptors;

export const chatTemplatesMessagesOperationDefinitions = Object.freeze({});
export const chatTemplatesMessagesArgumentSchemas = Object.freeze({});
export const chatTemplatesMessagesResponseValidators = Object.freeze({});
export const chatTemplatesMessagesMutationFieldExtractors = Object.freeze({});

export function normalizeChatTemplatesMessagesOverlay(
  input: unknown = chatTemplatesMessagesOverlayProjection,
): NormalizedOverlay {
  const normalized = normalizeOverlay(input, 't20c-chat-templates-messages');
  if (Object.keys(normalized.operations).length !== 0) {
    throw new Error(
      'chat-templates-messages overlay must contain no callable operation corrections',
    );
  }
  return normalized;
}

export const normalizeChatTemplatesMessages = normalizeChatTemplatesMessagesOverlay;

export function chatTemplatesMessagesDescriptor(
  descriptorId: unknown,
): ChatTemplatesMessagesDescriptor {
  const parsed = OperationIdSchema.safeParse(descriptorId);
  if (!parsed.success) throw new TypeError('chat-templates-messages descriptor ID is invalid');
  const descriptor = chatTemplatesMessagesDescriptors.find((item) => item.id === parsed.data);
  if (descriptor === undefined) {
    throw new TypeError(`chat-templates-messages descriptor is not defined: ${parsed.data}`);
  }
  return descriptor;
}

function assertNoLocalOperationRows(registry: Registry): void {
  if (
    Object.values(registry.operations).some(
      (operation) => operation.metadata.family === CHAT_TEMPLATES_MESSAGES_FAMILY,
    )
  ) {
    throw new Error('chat-templates-messages descriptor must contain no local operation rows');
  }
}

export function composeChatTemplatesMessagesRegistry(
  registry: Registry,
  overlayInput: unknown = chatTemplatesMessagesOverlayProjection,
): Registry {
  normalizeChatTemplatesMessagesOverlay(overlayInput);
  assertNoLocalOperationRows(registry);

  const family = registry.families.find((item) => item.id === chatTemplatesMessagesFamilyId);
  if (family === undefined) {
    throw new Error(
      `chat-templates-messages family descriptor is missing: ${chatTemplatesMessagesFamilyId}`,
    );
  }
  if (
    family.product !== 'amocrm' ||
    family.service !== 'crm' ||
    family.family !== CHAT_TEMPLATES_MESSAGES_FAMILY ||
    family.method !== 'ANY' ||
    family.path !== CHAT_TEMPLATES_MESSAGES_FAMILY_PATH ||
    family.scope !== 'included' ||
    family.availability !== 'documented'
  ) {
    throw new Error(
      `chat-templates-messages family descriptor is not authoritative: ${chatTemplatesMessagesFamilyId}`,
    );
  }

  const families = registry.families.map((item) =>
    item.id !== chatTemplatesMessagesFamilyId
      ? item
      : {
          ...item,
          implementation: 'descriptor',
          verification: 'schema-tested',
        },
  );
  return { ...registry, families };
}

export const composeChatTemplatesMessages = composeChatTemplatesMessagesRegistry;
