import { describe, expect, it } from 'vitest';
import { createSingleAccountConfig } from '../../../src/account/index.js';
import { classifyConfirmation } from '../../../src/confirmation/index.js';
import {
  canonicalOperationId,
  isDispatchableOperation,
  type OperationMetadata,
} from '../../../src/contracts/index.js';
import { createOperationExecutor, type ExecutorTransport } from '../../../src/executor/index.js';
import { readOperationMetadata } from '../../contracts/fixtures/contracts.fixture.js';
import type { Registry, RegistryOperation } from '../../../src/registry/types.js';

function metadata(overrides: Partial<OperationMetadata>): OperationMetadata {
  const value = {
    ...readOperationMetadata,
    implementation: 'implemented' as const,
    ...overrides,
  };
  return {
    ...value,
    id: canonicalOperationId({
      product: value.product,
      service: value.service,
      method: value.method,
      path: value.path,
    }),
  };
}

function operation(value: OperationMetadata): RegistryOperation {
  return {
    metadata: value,
    routing: {
      serviceOrigin: value.auth.serviceOrigin,
      credentialAudience: value.auth.credentialAudience,
    },
    dispatchable: isDispatchableOperation(value),
    request: {
      parameters: [],
      body: null,
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    },
    response: null,
    schemaSourceIds: [],
  };
}

function registry(value: RegistryOperation): Registry {
  return {
    schemaVersion: 1,
    schemaDialect: 'https://json-schema.org/draft/2020-12/schema',
    inventoryId: 'confirmation-fixture',
    generatedAt: '2026-09-18',
    sourceIds: [],
    sourceProvenance: [],
    overlayIds: [],
    operations: { [value.metadata.id]: value },
    families: [],
  };
}

describe('server-side confirmation classification', () => {
  it.each([
    [
      'write effect',
      metadata({
        method: 'POST',
        path: '/api/v4/leads',
        risk: { ...readOperationMetadata.risk, effect: 'create-or-action', confirmation: 'never' },
      }),
    ],
    ['read effect', readOperationMetadata],
    [
      'messaging effect',
      metadata({
        risk: { ...readOperationMetadata.risk, externalEffect: 'may-contact-recipient' },
      }),
    ],
    ['Salesbot family', metadata({ family: 'salesbot' })],
    [
      'webhook subscription',
      metadata({
        family: 'webhooks',
        method: 'POST',
        path: '/api/v4/webhooks',
        sourceOperationId: 'Webhooks_subscribe',
        title: 'Subscribe to webhook events.',
      }),
    ],
    ['unknown effect', metadata({ risk: { ...readOperationMetadata.risk, effect: 'unknown' } })],
  ])('classifies %s from metadata only', (_name, operationMetadata) => {
    const classification = classifyConfirmation(operationMetadata);
    if (operationMetadata === readOperationMetadata) {
      expect(classification.required).toBe(false);
    } else {
      expect(classification.required).toBe(true);
    }
  });

  it('does not accept caller effect or risk fields as executor authorization inputs', async () => {
    const operationMetadata = metadata({ method: 'POST', path: '/api/v4/leads' });
    const configured = operation(operationMetadata);
    const account = createSingleAccountConfig({ accountId: '12345', subdomain: 'example' });
    let dispatches = 0;
    const transport: ExecutorTransport = {
      request: () => {
        dispatches += 1;
        return Promise.resolve({
          status: 200,
          statusText: 'OK',
          headers: new Headers({ 'content-type': 'application/json' }),
          url: 'https://example.amocrm.ru/api/v4/leads',
          body: new TextEncoder().encode('{}'),
          attempts: 1,
          text: () => '{}',
          json: () => ({}),
        });
      },
    };
    const executor = createOperationExecutor({
      account,
      registry: registry(configured),
      transport,
      mutationFieldExtractors: { [operationMetadata.id]: () => ['/body'] },
    });
    const result = await executor.execute({
      operationId: operationMetadata.id,
      arguments: {},
      confirmationProvided: true,
      effect: 'read',
      risk: { effect: 'read' },
    });
    expect(result).toMatchObject({
      outcome: 'error',
      error: { code: 'VALIDATION_ERROR', details: { reason: 'request-invalid' } },
    });
    expect(dispatches).toBe(0);
  });
});
