import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createSingleAccountConfig } from '../../../../src/account/index.js';
import { canonicalOperationId } from '../../../../src/contracts/index.js';
import { createOperationExecutor } from '../../../../src/executor/index.js';
import { runCli } from '../../../../src/cli/index.js';
import {
  composeProductSettingsRegistry,
  productSettingsEvidence,
  productSettingsOperationDefinitions,
  productSettingsOperationIds,
  productSettingsOverlayProjection,
  Products_settings,
  Products_updateSettings,
} from '../../../../src/operations/catalogs/product-settings/index.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import { normalizeOverlay } from '../../../../src/registry/overlay.js';
import type { ExecutorTransport } from '../../../../src/executor/types.js';

const overlay = JSON.parse(
  readFileSync(
    new URL(
      '../../../../specs/overlays/catalogs/product-settings/operations.json',
      import.meta.url,
    ),
    'utf8',
  ),
) as {
  readonly source_metadata: {
    readonly evidence: typeof productSettingsEvidence;
  };
  readonly operations: Readonly<
    Record<string, { readonly rawBody?: boolean; readonly requestBodySchema?: unknown }>
  >;
};

const composed = composeProductSettingsRegistry(generatedRegistry);

function jsonObject(value: string | undefined): Record<string, unknown> {
  const parsed = JSON.parse(value ?? '') as unknown;
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('expected a JSON object');
  }
  return parsed as Record<string, unknown>;
}

describe('product-settings descriptor', () => {
  it('records exact route identities, unresolved schemas, evidence, and descriptor coverage', () => {
    expect(productSettingsOperationIds).toEqual({
      Products_settings: canonicalOperationId({
        product: 'amocrm',
        service: 'crm',
        method: 'GET',
        path: '/api/v4/catalogs/products/settings',
      }),
      Products_updateSettings: canonicalOperationId({
        product: 'amocrm',
        service: 'crm',
        method: 'PATCH',
        path: '/api/v4/catalogs/products/settings',
      }),
    });
    expect(Object.keys(productSettingsOperationDefinitions).sort()).toEqual(
      [Products_settings, Products_updateSettings].sort(),
    );
    expect(productSettingsOverlayProjection).toEqual(overlay);
    expect(normalizeOverlay(overlay, 't15c-product-settings').operations).toEqual(
      normalizeOverlay(productSettingsOverlayProjection, 't15c-product-settings').operations,
    );
    expect(overlay.source_metadata.evidence).toEqual(productSettingsEvidence);
    expect(Object.keys(overlay.operations).sort()).toEqual(
      [Products_settings, Products_updateSettings].sort(),
    );
    for (const operationId of [Products_settings, Products_updateSettings]) {
      const operation = composed.operations[operationId];
      expect(operation).toBeDefined();
      expect(operation).toMatchObject({
        dispatchable: false,
        metadata: {
          implementation: 'descriptor',
          verification: 'schema-tested',
          availability: 'documented',
          family: 'product-settings',
        },
        request: { parameters: [], body: null },
        response: null,
        schemaSourceIds: [],
      });
      expect(operation?.request.inputSchema).toEqual({
        $schema: 'https://json-schema.org/draft/2020-12/schema',
        type: 'object',
        properties: {},
        required: [],
        additionalProperties: false,
      });
      expect(operation?.metadata.notes).toContain('schemas are unresolved');
      expect(operation?.metadata.notes).toContain('neither operation is dispatchable');
    }
  });

  it('discovers and describes the descriptor without adding a callable payload', async () => {
    const searched = await runCli(['operations', 'search', 'product-settings'], {
      registry: composed,
    });
    expect(searched.exitCode).toBe(0);
    const searchOutput = jsonObject(searched.stdout);
    expect(searchOutput).toMatchObject({ command: 'operations.search', count: 2 });
    expect(searchOutput['operations']).toEqual([
      {
        availability: 'documented',
        family: 'product-settings',
        id: Products_settings,
        implementation: 'descriptor',
        method: 'GET',
        path: '/api/v4/catalogs/products/settings',
        scope: 'included',
        title: 'Get product settings.',
      },
      {
        availability: 'documented',
        family: 'product-settings',
        id: Products_updateSettings,
        implementation: 'descriptor',
        method: 'PATCH',
        path: '/api/v4/catalogs/products/settings',
        scope: 'included',
        title: 'Update product settings.',
      },
    ]);

    const described = await runCli(['operations', 'describe', Products_updateSettings], {
      registry: composed,
    });
    expect(described.exitCode).toBe(0);
    const describeOutput = jsonObject(described.stdout);
    expect(describeOutput).toMatchObject({
      command: 'operations.describe',
      operation: {
        id: Products_updateSettings,
        dispatchable: false,
        metadata: {
          implementation: 'descriptor',
          verification: 'schema-tested',
        },
        request: { parameters: [], body: null },
        response: null,
      },
    });
    expect(describeOutput).not.toHaveProperty('operation.request.body.schema');
  });

  it('rejects unavailable descriptors before transport', async () => {
    let transportCalls = 0;
    const transport: ExecutorTransport = {
      request: () => {
        transportCalls += 1;
        return Promise.reject(new Error('product-settings descriptor must not dispatch'));
      },
    };
    const unauthorizedExecutor = createOperationExecutor({
      account: createSingleAccountConfig({ accountId: '12345', subdomain: 'example' }),
      registry: composed,
      transport,
    });

    const unauthorized = await unauthorizedExecutor.execute({
      operationId: Products_settings,
      arguments: {},
    });
    expect(unauthorized).toMatchObject({
      outcome: 'error',
      error: {
        code: 'FEATURE_UNAVAILABLE',
        details: { reason: 'operation-not-dispatchable' },
      },
    });

    const confirmationExecutor = createOperationExecutor({
      account: createSingleAccountConfig({ accountId: '12345', subdomain: 'example' }),
      registry: composed,
      transport,
    });
    const confirmation = await confirmationExecutor.execute({
      operationId: Products_updateSettings,
      arguments: {},
    });
    expect(confirmation).toMatchObject({
      outcome: 'error',
      error: {
        code: 'FEATURE_UNAVAILABLE',
        details: { reason: 'operation-not-dispatchable' },
      },
    });
    expect(transportCalls).toBe(0);
  });

  it('returns FEATURE_UNAVAILABLE before transport for permissively authorized reads and updates', async () => {
    let transportCalls = 0;
    const transport: ExecutorTransport = {
      request: () => {
        transportCalls += 1;
        return Promise.reject(new Error('product-settings descriptor must not dispatch'));
      },
    };
    const executor = createOperationExecutor({
      account: createSingleAccountConfig({ accountId: '12345', subdomain: 'example' }),
      registry: composed,
      transport,
    });

    const read = await executor.execute({ operationId: Products_settings, arguments: {} });
    const update = await executor.execute({
      operationId: Products_updateSettings,
      confirmationProvided: true,
      arguments: {},
    });

    for (const result of [read, update]) {
      expect(result).toMatchObject({
        outcome: 'error',
        error: {
          code: 'FEATURE_UNAVAILABLE',
          retryability: 'never',
          details: {
            reason: 'operation-not-dispatchable',
            implementation: 'descriptor',
            verification: 'schema-tested',
          },
        },
      });
    }
    expect(transportCalls).toBe(0);
  });
});
