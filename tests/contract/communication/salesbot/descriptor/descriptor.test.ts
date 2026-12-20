import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createSingleAccountConfig } from '../../../../../src/account/index.js';
import { canonicalOperationId } from '../../../../../src/contracts/index.js';
import { createOperationExecutor } from '../../../../../src/executor/index.js';
import type { ExecutorTransport } from '../../../../../src/executor/types.js';
import {
  composeSalesbotRegistry,
  normalizeSalesbotOverlay,
  salesbotDescriptor,
  salesbotNonCallableIds,
  salesbotDescriptors,
  salesbotEvidence,
  salesbotFamilyId,
  salesbotOperationDefinitions,
  salesbotOverlayProjection,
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
const legacyRunId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'POST',
  path: '/api/v2/salesbot/run',
});

describe('Salesbot evidence descriptor', () => {
  it('retains the non-callable family descriptor without the unsupported legacy route', () => {
    expect(salesbotOperationDefinitions).toEqual({});
    expect(salesbotNonCallableIds).toEqual([salesbotFamilyId]);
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
    expect(composed.operations[legacyRunId]).toBeUndefined();
    expect(generatedRegistry.operations[legacyRunId]).toBeUndefined();
    expect(() => validateRegistry(composed)).not.toThrow();
  });

  it('rejects overlay corrections that would introduce a callable Salesbot operation', () => {
    expect(() => normalizeSalesbotOverlay({ schema_version: 1, operations: {} })).not.toThrow();
    expect(() =>
      normalizeSalesbotOverlay({
        schema_version: 1,
        operations: { [legacyRunId]: { rawBody: false } },
      }),
    ).toThrow('salesbot overlay must contain no callable operation corrections');
  });

  it('does not dispatch the unsupported legacy run even with arguments, policy, and confirmation', async () => {
    let transportCalls = 0;
    const transport: ExecutorTransport = {
      request: () => {
        transportCalls += 1;
        return Promise.reject(new Error('unsupported Salesbot operation must not dispatch'));
      },
    };
    const executor = createOperationExecutor({
      account: createSingleAccountConfig({ accountId: '12345', subdomain: 'example' }),
      registry: composed,
      transport,
      mutationFieldExtractors: { [legacyRunId]: () => ['/@action'] },
    });

    const result = await executor.execute({
      operationId: legacyRunId,
      confirmationProvided: true,
      arguments: {
        body: [{ bot_id: 1, entity_id: 2, entity_type: 1 }],
      },
    });

    expect(result).toMatchObject({
      outcome: 'error',
      error: {
        code: 'VALIDATION_ERROR',
        retryability: 'never',
      },
    });
    expect(transportCalls).toBe(0);
  });
});
