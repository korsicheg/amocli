import { randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { once } from 'node:events';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createSingleAccountConfig } from '../../../src/account/index.js';
import { createMemoryAuditSink } from '../../../src/audit/index.js';
import {
  canonicalOperationId,
  type CredentialMaterial,
  type CredentialProvider,
  type OperationMetadata,
} from '../../../src/contracts/index.js';
import { createOperationExecutor } from '../../../src/executor/index.js';
import { SafeHttpTransport, type FetchImplementation } from '../../../src/transport/index.js';
import type { Registry, RegistryOperation } from '../../../src/registry/types.js';
import { readOperationMetadata } from '../../contracts/fixtures/contracts.fixture.js';

const account = createSingleAccountConfig({ accountId: '12345', subdomain: 'example' });

function operation(metadata: OperationMetadata): RegistryOperation {
  const implementedMetadata = { ...metadata, implementation: 'implemented' as const };
  return {
    metadata: implementedMetadata,
    routing: {
      serviceOrigin: metadata.auth.serviceOrigin,
      credentialAudience: metadata.auth.credentialAudience,
    },
    dispatchable: true,
    request: {
      parameters: [],
      body: null,
      inputSchema: { type: 'object', properties: {}, required: [], additionalProperties: false },
    },
    response: {
      mediaType: 'application/json',
      schema: { type: 'object', additionalProperties: true },
    },
    schemaSourceIds: [],
  };
}

function writeMetadata(): OperationMetadata {
  const method = 'POST' as const;
  const path = '/api/v4/leads';
  return {
    ...readOperationMetadata,
    id: canonicalOperationId({ product: 'amocrm', service: 'crm', method, path }),
    method,
    path,
    risk: {
      ...readOperationMetadata.risk,
      effect: 'create-or-action',
      externalEffect: 'internal-crm-change',
      confirmation: 'never',
    },
  };
}

function registry(operations: readonly RegistryOperation[]): Registry {
  return {
    schemaVersion: 1,
    schemaDialect: 'https://json-schema.org/draft/2020-12/schema',
    inventoryId: 'executor-loopback',
    generatedAt: '2026-09-11',
    sourceIds: [],
    sourceProvenance: [],
    overlayIds: [],
    operations: Object.fromEntries(operations.map((item) => [item.metadata.id, item])),
    families: [],
  };
}

function startServer(
  handler: (request: IncomingMessage, response: ServerResponse) => void,
): Promise<{ readonly server: ReturnType<typeof createServer>; readonly port: number }> {
  return new Promise((resolve) => {
    const server = createServer(handler);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (address === null || typeof address === 'string')
        throw new Error('loopback server did not bind');
      resolve({ server, port: address.port });
    });
  });
}

class CountingCredentialProvider implements CredentialProvider {
  calls = 0;

  describe() {
    return {
      providerType: 'out-of-band' as const,
      name: 'loopback',
      audiences: ['crm-service' as const],
    };
  }

  getCredential(): Promise<CredentialMaterial> {
    this.calls += 1;
    return Promise.resolve({
      audience: 'crm-service',
      scheme: 'bearer',
      secret: 'loopback-secret-123456789',
    });
  }
}

describe('executor loopback integration', () => {
  it('reports actual transport dispatch only after validation and prefetch gates', async () => {
    let networkCalls = 0;
    const harness = await startServer((_request, response) => {
      networkCalls += 1;
      response.writeHead(204);
      response.end();
    });
    const credentials = new CountingCredentialProvider();
    const fetchImplementation: FetchImplementation = async (input, init) => {
      const target = new URL(input);
      return fetch(`http://127.0.0.1:${harness.port}${target.pathname}${target.search}`, init);
    };
    const transport = new SafeHttpTransport({
      account,
      credentials,
      fetch: fetchImplementation,
      lockDirectory: join(process.cwd(), 'test-output', 't07-dispatch-state', randomUUID()),
    });
    let observations = 0;
    try {
      await expect(
        transport.request(
          { method: 'GET', path: 'https://evil.test/api/v4/account', effect: 'read' },
          {
            onDispatch: () => {
              observations += 1;
            },
          },
        ),
      ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
      expect(observations).toBe(0);
      expect(networkCalls).toBe(0);
      expect(credentials.calls).toBe(0);
      await transport.request(
        { method: 'GET', path: '/api/v4/account', effect: 'read' },
        {
          onDispatch: () => {
            observations += 1;
          },
        },
      );
      expect(observations).toBe(1);
      expect(networkCalls).toBe(1);
      expect(credentials.calls).toBe(1);
    } finally {
      harness.server.close();
      await once(harness.server, 'close');
    }
  });

  it('dispatches an allowed read and does not dispatch a denied write', async () => {
    let networkCalls = 0;
    const harness = await startServer((_request, response) => {
      networkCalls += 1;
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ id: 7 }));
    });
    const credentials = new CountingCredentialProvider();
    const fetchImplementation: FetchImplementation = async (input, init) => {
      const target = new URL(input);
      return fetch(`http://127.0.0.1:${harness.port}${target.pathname}${target.search}`, init);
    };
    const transport = new SafeHttpTransport({
      account,
      credentials,
      fetch: fetchImplementation,
      lockDirectory: join(process.cwd(), 'test-output', 't07-loopback', randomUUID()),
    });
    const read = operation(readOperationMetadata);
    const write = operation(writeMetadata());
    const audit = createMemoryAuditSink();
    const executor = createOperationExecutor({
      account,
      registry: registry([read, write]),
      mutationFieldExtractors: { [write.metadata.id]: () => ['/@action'] },
      transport,
      audit,
      now: () => 0,
      createCorrelationId: () => 'loopback-correlation',
    });

    try {
      const allowed = await executor.execute({ operationId: read.metadata.id, arguments: {} });
      const denied = await executor.execute({ operationId: write.metadata.id, arguments: {} });
      expect(allowed).toMatchObject({ outcome: 'success', value: { id: 7 } });
      expect(denied).toMatchObject({ outcome: 'error', error: { code: 'POLICY_DENIED' } });
      expect(networkCalls).toBe(1);
      expect(credentials.calls).toBe(1);
      expect(audit.events()).toHaveLength(2);
      expect(audit.events()[1]).toMatchObject({ outcome: 'denied', errorCode: 'POLICY_DENIED' });
    } finally {
      harness.server.close();
      await once(harness.server, 'close');
    }
  });
});
