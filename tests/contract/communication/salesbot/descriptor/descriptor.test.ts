import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createSingleAccountConfig } from '../../../../../src/account/index.js';
import { canonicalOperationId } from '../../../../../src/contracts/index.js';
import { createOperationExecutor } from '../../../../../src/executor/index.js';
import type { ExecutorTransport } from '../../../../../src/executor/types.js';
import {
  composeSalesbotRegistry,
  normalizeSalesbotOverlay,
  salesbotDeferredEvidence,
  salesbotDescriptor,
  salesbotDescriptorIds,
  salesbotDescriptors,
  salesbotEvidence,
  salesbotFamilyId,
  salesbotOperationDefinitions,
  salesbotOverlayProjection,
  salesbotRunId,
} from '../../../../../src/operations/communication/salesbot/descriptor/index.js';
import { generatedRegistry } from '../../../../../src/registry/generated/registry.js';
import { normalizeOverlay } from '../../../../../src/registry/overlay.js';
import { validateRegistry } from '../../../../../src/registry/validate.js';

const overlay = JSON.parse(
  readFileSync(
    new URL(
      '../../../../../specs/overlays/communication/salesbot/descriptor/operations.json',
      import.meta.url,
    ),
    'utf8',
  ),
) as unknown;

const composed = composeSalesbotRegistry(generatedRegistry);

describe('Salesbot evidence descriptor', () => {
  it('records the deferred legacy route and non-callable family descriptor without callable definitions', () => {
    expect(salesbotOperationDefinitions).toEqual({});
    expect(salesbotDescriptorIds).toEqual([salesbotFamilyId]);
    expect(salesbotDescriptors).toEqual([
      {
        id: canonicalOperationId({
          product: 'amocrm',
          service: 'crm',
          method: 'ANY',
          path: '@family/salesbot',
        }),
        status: 'descriptor',
        dispatchable: false,
        note: 'Family-summary ANY is coverage metadata, a non-dispatch descriptor, not an HTTP operation.',
      },
    ]);
    expect(salesbotDescriptor(salesbotFamilyId)).toEqual(salesbotDescriptors[0]);
    expect(salesbotDeferredEvidence).toEqual([
      { id: salesbotRunId, sourceOperationId: 'Salesbot_run', status: 'deferred' },
    ]);
    expect(salesbotEvidence.family).toBe('salesbot');
    expect(salesbotOverlayProjection).toEqual(overlay);
    expect(normalizeSalesbotOverlay()).toEqual(normalizeOverlay(overlay, 't20a-salesbot'));
    expect(composed.families.find((item) => item.id === salesbotFamilyId)).toMatchObject({
      family: 'salesbot',
      method: 'ANY',
      path: '@family/salesbot',
      scope: 'included',
      availability: 'documented',
      implementation: 'descriptor',
      verification: 'schema-tested',
    });
    expect(generatedRegistry.families.find((item) => item.id === salesbotFamilyId)).toMatchObject({
      implementation: 'missing',
      verification: 'untested',
    });
    expect(composed.operations[salesbotRunId]).toBe(generatedRegistry.operations[salesbotRunId]);
    expect(() => validateRegistry(composed)).not.toThrow();
  });

  it('rejects overlay corrections that would introduce a callable Salesbot operation', () => {
    expect(() => normalizeSalesbotOverlay({ schema_version: 1, operations: {} })).not.toThrow();
    expect(() =>
      normalizeSalesbotOverlay({
        schema_version: 1,
        operations: { [salesbotRunId]: { rawBody: false } },
      }),
    ).toThrow('salesbot overlay must contain no callable operation corrections');
  });

  it('does not dispatch the deferred legacy run even with valid arguments, policy, and confirmation', async () => {
    let transportCalls = 0;
    const transport: ExecutorTransport = {
      request: () => {
        transportCalls += 1;
        return Promise.reject(new Error('deferred Salesbot operation must not dispatch'));
      },
    };
    const executor = createOperationExecutor({
      account: createSingleAccountConfig({ accountId: '12345', subdomain: 'example' }),
      registry: composed,
      transport,
      mutationFieldExtractors: { [salesbotRunId]: () => ['/@action'] },
    });

    const result = await executor.execute({
      operationId: salesbotRunId,
      confirmationProvided: true,
      arguments: {
        body: [{ bot_id: 1, entity_id: 2, entity_type: 1 }],
      },
    });

    expect(result).toMatchObject({
      outcome: 'error',
      error: {
        code: 'FEATURE_UNAVAILABLE',
        retryability: 'never',
        details: { reason: 'operation-out-of-scope' },
      },
    });
    expect(transportCalls).toBe(0);
  });
});
