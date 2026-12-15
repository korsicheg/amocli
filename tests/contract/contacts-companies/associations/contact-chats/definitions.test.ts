import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createSingleAccountConfig } from '../../../../../src/account/index.js';
import { createMemoryAuditSink } from '../../../../../src/audit/index.js';
import { createOperationExecutor } from '../../../../../src/executor/index.js';
import type { ExecutorTransport } from '../../../../../src/executor/types.js';
import {
  contactChatsAvailability,
  contactChatsLinkId,
  contactChatsListId,
  contactChatsMutationFieldExtractors,
  contactChatsOperationDefinitions,
  composeContactChats,
  CONTACT_CHATS_API_MAX_ITEMS,
  CONTACT_CHATS_BATCH_MAX,
  normalizeContactChatsOverlay,
} from '../../../../../src/operations/contacts-companies/associations/contact-chats/index.js';
import { contactChatOverlayProjection } from '../../../../../src/operations/contacts-companies/associations/contact-chats/overlay.js';
import { generatedRegistry } from '../../../../../src/registry/generated/registry.js';
import { validateOperationInput } from '../../../../../src/registry/build.js';
import { normalizeOverlay } from '../../../../../src/registry/overlay.js';
import { validateRegistry } from '../../../../../src/registry/validate.js';
import type { BoundedHttpResponse } from '../../../../../src/transport/client.js';

const account = createSingleAccountConfig({ accountId: '12345', subdomain: 'example' });
const chatId = 'd7a2842c-d926-43bc-a090-21ab410b8acb';
const secondChatId = '61aca544-27dd-4601-9f9e-67e3cbbba2e0';
const overlay = JSON.parse(
  readFileSync(
    resolve(
      process.cwd(),
      'specs/overlays/contacts-companies/associations/contact-chats/overlay.json',
    ),
    'utf8',
  ),
) as unknown;

function response(value: unknown, status = 200): BoundedHttpResponse {
  const body =
    value === undefined ? new Uint8Array() : new TextEncoder().encode(JSON.stringify(value));
  return {
    status,
    statusText: status === 200 ? 'OK' : 'Bad Request',
    headers: new Headers({ 'content-type': 'application/json' }),
    url: 'https://example.amocrm.com/api/v4/contacts/chats',
    body,
    attempts: 1,
    text: () => new TextDecoder().decode(body),
    json: () => {
      if (value === undefined) throw new Error('empty response');
      return value;
    },
  };
}

describe('contact-chat association definitions', () => {
  it('composes exactly the two evidenced operations and consumes the overlay', () => {
    expect(Object.keys(contactChatsOperationDefinitions)).toEqual([
      contactChatsListId,
      contactChatsLinkId,
    ]);
    expect(
      validateRegistry(
        composeContactChats(generatedRegistry, {
          request: () => Promise.reject(new Error('unused transport')),
        }).registry,
      ),
    ).toBeUndefined();
    expect(normalizeContactChatsOverlay()).toEqual(normalizeOverlay(overlay, 't12d-contact-chats'));
    expect(contactChatOverlayProjection).toEqual(overlay);
    expect(contactChatsAvailability).toEqual({
      ContactChats_list: 'documented',
      ContactChats_link: 'documented',
    });
    const composition = composeContactChats(generatedRegistry, {
      request: () => Promise.reject(new Error('unused transport')),
    });
    for (const operationId of [contactChatsListId, contactChatsLinkId]) {
      expect(composition.registry.operations[operationId]?.metadata).toMatchObject({
        family: 'entity-links',
        availability: 'documented',
        implementation: 'custom-workflow',
        verification: 'wire-tested',
      });
    }
    expect(composition.registry.operations[contactChatsLinkId]?.metadata.risk).toEqual({
      effect: 'create-or-action',
      level: 'medium',
      reversible: true,
      blastRadius: 'batch-or-account',
      externalEffect: 'association-change',
      confirmation: 'conditional',
    });
    expect(composition.registry.operations[contactChatsLinkId]?.request.body?.schema).toEqual(
      overlay &&
        (overlay as { operations: Record<string, { requestBodySchema?: unknown }> }).operations[
          contactChatsLinkId
        ]?.requestBodySchema,
    );
    expect(Object.keys(contactChatsMutationFieldExtractors)).toEqual([contactChatsLinkId]);
  });

  it('accepts only positive CRM IDs, UUID chat identifiers, direct SDK filter fields, and bounded roots', () => {
    const composition = composeContactChats(generatedRegistry, {
      request: () => Promise.reject(new Error('unused transport')),
    });
    expect(
      validateOperationInput(composition.registry, contactChatsListId, {
        contact_id: 18738957,
        chat_id: chatId,
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composition.registry, contactChatsListId, {
        filter: { contact_id: 18738957 },
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composition.registry, contactChatsListId, { contact_id: 0 }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composition.registry, contactChatsListId, { chat_id: 'chat-1' })
        .success,
    ).toBe(false);
    expect(
      validateOperationInput(composition.registry, contactChatsListId, {
        contact_id: Number.MAX_SAFE_INTEGER + 1,
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composition.registry, contactChatsLinkId, {
        body: [
          { contact_id: 18738957, chat_id: chatId, request_id: 'link-1' },
          { contact_id: 18742731, chat_id: secondChatId },
        ],
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composition.registry, contactChatsLinkId, {
        body: [{ contact_id: 18738957, chat_id: chatId, extra: true }],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composition.registry, contactChatsLinkId, {
        body: [{ contact_id: 18738957, chat_id: 'not-a-uuid' }],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composition.registry, contactChatsLinkId, {
        body: Array.from({ length: CONTACT_CHATS_API_MAX_ITEMS }, () => ({
          contact_id: 18738957,
          chat_id: chatId,
        })),
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composition.registry, contactChatsLinkId, {
        body: Array.from({ length: CONTACT_CHATS_API_MAX_ITEMS + 1 }, () => ({
          contact_id: 18738957,
          chat_id: chatId,
        })),
      }).success,
    ).toBe(false);
    expect(CONTACT_CHATS_BATCH_MAX).toBe(50);
  });

  it('requires association policy confirmation, exposes body fields, and distinguishes known from unknown outcomes', async () => {
    let dispatches = 0;
    const transport: ExecutorTransport = {
      request: (_request, observer) => {
        dispatches += 1;
        observer?.onDispatch();
        return dispatches === 1
          ? Promise.resolve(response({ title: 'invalid association' }, 400))
          : Promise.reject(new Error('connection lost after dispatch'));
      },
    };
    const audit = createMemoryAuditSink();
    const composition = composeContactChats(generatedRegistry, transport);
    const executor = createOperationExecutor({
      account,
      registry: composition.registry,
      mutationFieldExtractors: composition.mutationFieldExtractors,
      transport,
      customWorkflowHandlers: composition.customWorkflowHandlers,
      audit,
      now: () => 0,
      createCorrelationId: () => 't12d-contact-chats',
    });
    const argumentsValue = { body: [{ contact_id: 18738957, chat_id: chatId }] };
    const denied = await executor.execute({
      operationId: contactChatsLinkId,
      arguments: argumentsValue,
    });
    expect(denied).toMatchObject({
      outcome: 'error',
      error: { code: 'POLICY_DENIED', details: { reason: 'confirmation-required' } },
    });
    expect(dispatches).toBe(0);
    const known = await executor.execute({
      operationId: contactChatsLinkId,
      confirmationProvided: true,
      arguments: argumentsValue,
    });
    expect(known).toMatchObject({
      outcome: 'error',
      error: { code: 'VALIDATION_ERROR', status: 400 },
    });
    const unknown = await executor.execute({
      operationId: contactChatsLinkId,
      confirmationProvided: true,
      arguments: argumentsValue,
    });
    expect(unknown).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', retryability: 'after-reconciliation' },
    });
    expect(dispatches).toBe(2);
    expect(audit.events()).toHaveLength(3);
    expect(audit.events()[0]).toMatchObject({ outcome: 'denied', itemCount: 0 });
    expect(audit.events()[1]).toMatchObject({ outcome: 'failed', itemCount: 1 });
    expect(audit.events()[2]).toMatchObject({ outcome: 'dispatched', itemCount: 1 });
  });
});
