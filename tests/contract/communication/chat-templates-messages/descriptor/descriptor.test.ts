import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createSingleAccountConfig } from '../../../../../src/account/index.js';
import { canonicalOperationId, ERROR_CODES } from '../../../../../src/contracts/index.js';
import { createOperationExecutor } from '../../../../../src/executor/index.js';
import type { ExecutorTransport } from '../../../../../src/executor/types.js';
import {
  chatTemplatesMessagesArgumentSchemas,
  chatTemplatesMessagesDescriptor,
  chatTemplatesMessagesDescriptorIds,
  chatTemplatesMessagesDescriptors,
  chatTemplatesMessagesFamilyId,
  chatTemplatesMessagesMutationFieldExtractors,
  chatTemplatesMessagesNonCallableIds,
  chatTemplatesMessagesOperationDefinitions,
  chatTemplatesMessagesOperationIds,
  chatTemplatesMessagesOverlayProjection,
  chatTemplatesMessagesResponseValidators,
  composeChatTemplatesMessagesRegistry,
  normalizeChatTemplatesMessagesOverlay,
} from '../../../../../src/operations/communication/chat-templates-messages/descriptor/index.js';
import { generatedRegistry } from '../../../../../src/registry/generated/registry.js';
import { normalizeOverlay } from '../../../../../src/registry/overlay.js';
import { validateRegistry } from '../../../../../src/registry/validate.js';

const overlay = JSON.parse(
  readFileSync(
    new URL(
      '../../../../../specs/overlays/communication/chat-templates-messages/operations.json',
      import.meta.url,
    ),
    'utf8',
  ),
) as unknown;

const composed = composeChatTemplatesMessagesRegistry(generatedRegistry);

describe('chat templates and messages descriptor', () => {
  it('records only the exact non-callable family descriptor with empty callable exports', () => {
    const familyId = canonicalOperationId({
      product: 'amocrm',
      service: 'crm',
      method: 'ANY',
      path: '@family/chat-templates-messages',
    });

    expect(familyId).toBe(chatTemplatesMessagesFamilyId);
    expect(chatTemplatesMessagesOperationIds).toEqual({});
    expect(chatTemplatesMessagesOperationDefinitions).toEqual({});
    expect(chatTemplatesMessagesArgumentSchemas).toEqual({});
    expect(chatTemplatesMessagesResponseValidators).toEqual({});
    expect(chatTemplatesMessagesMutationFieldExtractors).toEqual({});
    expect(chatTemplatesMessagesNonCallableIds).toEqual([chatTemplatesMessagesFamilyId]);
    expect(chatTemplatesMessagesDescriptorIds).toEqual([chatTemplatesMessagesFamilyId]);
    expect(chatTemplatesMessagesDescriptors).toEqual([
      {
        id: chatTemplatesMessagesFamilyId,
        status: 'descriptor',
        dispatchable: false,
        note: 'The family has no local operation rows; this ANY descriptor is inventory-only and no HTTP request may be dispatched.',
      },
    ]);
    expect(chatTemplatesMessagesDescriptor(chatTemplatesMessagesFamilyId)).toEqual(
      chatTemplatesMessagesDescriptors[0],
    );
    expect(chatTemplatesMessagesOverlayProjection).toEqual(overlay);
    expect(normalizeChatTemplatesMessagesOverlay()).toEqual(
      normalizeOverlay(overlay, 't20c-chat-templates-messages'),
    );
    expect(
      Object.values(composed.operations).filter(
        (operation) => operation.metadata.family === 'chat-templates-messages',
      ),
    ).toEqual([]);
    expect(
      composed.families.find((item) => item.id === chatTemplatesMessagesFamilyId),
    ).toMatchObject({
      product: 'amocrm',
      service: 'crm',
      family: 'chat-templates-messages',
      method: 'ANY',
      path: '@family/chat-templates-messages',
      scope: 'included',
      availability: 'documented',
      implementation: 'descriptor',
      verification: 'schema-tested',
    });
    expect(
      generatedRegistry.families.find((item) => item.id === chatTemplatesMessagesFamilyId),
    ).toMatchObject({
      implementation: 'missing',
      verification: 'untested',
    });
    expect(validateRegistry(composed)).toBeUndefined();
  });

  it('rejects overlay corrections that would introduce a callable operation', () => {
    expect(() =>
      normalizeChatTemplatesMessagesOverlay({ schema_version: 1, operations: {} }),
    ).not.toThrow();
    expect(() =>
      normalizeChatTemplatesMessagesOverlay({
        schema_version: 1,
        operations: { [chatTemplatesMessagesFamilyId]: { rawBody: false } },
      }),
    ).toThrow('chat-templates-messages overlay must contain no callable operation corrections');
  });

  it('does not dispatch the inventory-only family descriptor', async () => {
    let transportCalls = 0;
    const transport: ExecutorTransport = {
      request: () => {
        transportCalls += 1;
        return Promise.reject(new Error('family descriptor must not dispatch'));
      },
    };
    const executor = createOperationExecutor({
      account: createSingleAccountConfig({ accountId: '12345', subdomain: 'example' }),
      registry: composed,
      transport,
    });

    const result = await executor.execute({
      operationId: chatTemplatesMessagesFamilyId,
      arguments: {},
    });

    expect(result).toMatchObject({
      outcome: 'error',
      error: {
        code: ERROR_CODES.VALIDATION_ERROR,
        details: { reason: 'unknown-operation' },
      },
    });
    expect(transportCalls).toBe(0);
  });
});
