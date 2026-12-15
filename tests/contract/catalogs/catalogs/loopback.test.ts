import { randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { once } from 'node:events';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createSingleAccountConfig } from '../../../../src/account/index.js';
import type { CredentialMaterial, CredentialProvider } from '../../../../src/contracts/index.js';
import { createOperationExecutor } from '../../../../src/executor/index.js';
import {
  catalogOperationIds,
  composeCatalogs,
} from '../../../../src/operations/catalogs/catalogs/index.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import { SafeHttpTransport, type FetchImplementation } from '../../../../src/transport/index.js';

const account = createSingleAccountConfig({ accountId: '12345', subdomain: 'example' });

class SyntheticCredentialProvider implements CredentialProvider {
  describe() {
    return {
      providerType: 'out-of-band' as const,
      name: 'catalogs-loopback',
      audiences: ['crm-service' as const],
    };
  }

  getCredential(): Promise<CredentialMaterial> {
    return Promise.resolve({
      audience: 'crm-service',
      scheme: 'bearer',
      secret: 'catalogs-loopback-token',
    });
  }
}

type CapturedRequest = {
  readonly method: string;
  readonly url: string;
  readonly headers: {
    readonly accept: string | undefined;
    readonly authorization: string | undefined;
    readonly contentType: string | undefined;
  };
  readonly body: string;
};

function captureRequest(request: IncomingMessage): Promise<CapturedRequest> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () =>
      resolve({
        method: request.method ?? '',
        url: request.url ?? '',
        headers: {
          accept: request.headers.accept,
          authorization: request.headers.authorization,
          contentType: request.headers['content-type'],
        },
        body: Buffer.concat(chunks).toString('utf8'),
      }),
    );
    request.on('error', reject);
  });
}

function startLoopback(
  handler: (request: IncomingMessage, response: ServerResponse) => void,
): Promise<{ readonly server: ReturnType<typeof createServer>; readonly port: number }> {
  return new Promise((resolve) => {
    const server = createServer(handler);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (address === null || typeof address === 'string') throw new Error('loopback bind failed');
      resolve({ server, port: address.port });
    });
  });
}

describe('catalog lifecycle production workflow loopback', () => {
  it('dispatches all five owned routes with exact HAL requests, root arrays, and correlations', async () => {
    const captures: CapturedRequest[] = [];
    let responseNumber = 0;
    const loopback = await startLoopback((request, response) => {
      void captureRequest(request).then((captured) => {
        captures.push(captured);
        responseNumber += 1;
        if (responseNumber === 1) {
          response.writeHead(200, { 'content-type': 'application/hal+json' });
          response.end(
            JSON.stringify({
              _embedded: { catalogs: [{ id: 10, name: 'Products', is_deleted: null }] },
              _links: { self: { href: '/api/v4/catalogs' } },
            }),
          );
          return;
        }
        if (responseNumber === 2) {
          response.writeHead(200, { 'content-type': 'application/hal+json' });
          response.end(
            JSON.stringify({
              id: 10,
              name: 'Products',
              is_deleted: null,
              _links: { self: { href: '/api/v4/catalogs/10' } },
            }),
          );
          return;
        }
        if (responseNumber === 3) {
          response.writeHead(200, { 'content-type': 'application/hal+json' });
          response.end(
            JSON.stringify({
              _embedded: {
                catalogs: [
                  { id: 10, request_id: 'u1' },
                  { id: 11, request_id: 'u2' },
                ],
              },
              _links: {},
            }),
          );
          return;
        }
        if (responseNumber === 4) {
          response.writeHead(200, { 'content-type': 'application/hal+json' });
          response.end(JSON.stringify({ _embedded: { catalogs: [{ id: 10 }] }, _links: {} }));
          return;
        }
        response.writeHead(200, { 'content-type': 'application/hal+json' });
        response.end(
          JSON.stringify({ _embedded: { catalogs: [{ id: 12, request_id: 'c1' }] }, _links: {} }),
        );
      });
    });
    const fetchImplementation: FetchImplementation = async (input, init) => {
      const target = new URL(input);
      return fetch(`http://127.0.0.1:${loopback.port}${target.pathname}${target.search}`, init);
    };
    const transport = new SafeHttpTransport({
      account,
      credentials: new SyntheticCredentialProvider(),
      fetch: fetchImplementation,
      lockDirectory: join(process.cwd(), 'test-output', 't15a-catalogs-loopback', randomUUID()),
    });
    const composition = composeCatalogs(generatedRegistry, transport);
    const executor = createOperationExecutor({
      account,
      registry: composition.registry,
      mutationFieldExtractors: composition.mutationFieldExtractors,
      transport,
      customWorkflowHandlers: composition.customWorkflowHandlers,
      now: () => 0,
      createCorrelationId: () => 'catalogs-loopback-correlation',
    });

    try {
      const list = await executor.execute({
        operationId: catalogOperationIds.Catalogs_list,
        arguments: { filter: { type: 'products' }, limit: 50, page: 2 },
      });
      const get = await executor.execute({
        operationId: catalogOperationIds.Catalogs_getById,
        arguments: { id: 10 },
      });
      const update = await executor.execute({
        operationId: catalogOperationIds.Catalogs_update,
        confirmationProvided: true,
        arguments: {
          body: [
            { id: 10, name: 'Products', request_id: 'u1' },
            { id: 11, name: 'Services', request_id: 'u2' },
          ],
        },
      });
      const updateById = await executor.execute({
        operationId: catalogOperationIds.Catalogs_updateById,
        confirmationProvided: true,
        arguments: { id: 10, body: { name: 'Products 2' } },
      });
      const create = await executor.execute({
        operationId: catalogOperationIds.Catalogs_create,
        confirmationProvided: true,
        arguments: { body: [{ name: 'Catalog', request_id: 'c1' }] },
      });

      expect(
        [list, get, update, updateById, create].every((item) => item.outcome === 'success'),
      ).toBe(true);
      expect(captures).toEqual([
        {
          method: 'GET',
          url: '/api/v4/catalogs?filter%5Btype%5D=products&limit=50&page=2',
          headers: {
            accept: 'application/hal+json',
            authorization: 'Bearer catalogs-loopback-token',
            contentType: undefined,
          },
          body: '',
        },
        {
          method: 'GET',
          url: '/api/v4/catalogs/10',
          headers: {
            accept: 'application/hal+json',
            authorization: 'Bearer catalogs-loopback-token',
            contentType: undefined,
          },
          body: '',
        },
        {
          method: 'PATCH',
          url: '/api/v4/catalogs',
          headers: {
            accept: 'application/hal+json',
            authorization: 'Bearer catalogs-loopback-token',
            contentType: 'application/json',
          },
          body: '[{"id":10,"name":"Products","request_id":"u1"},{"id":11,"name":"Services","request_id":"u2"}]',
        },
        {
          method: 'PATCH',
          url: '/api/v4/catalogs/10',
          headers: {
            accept: 'application/hal+json',
            authorization: 'Bearer catalogs-loopback-token',
            contentType: 'application/json',
          },
          body: '{"name":"Products 2"}',
        },
        {
          method: 'POST',
          url: '/api/v4/catalogs',
          headers: {
            accept: 'application/hal+json',
            authorization: 'Bearer catalogs-loopback-token',
            contentType: 'application/json',
          },
          body: '[{"name":"Catalog","request_id":"c1"}]',
        },
      ]);
    } finally {
      loopback.server.close();
      await once(loopback.server, 'close');
    }
  });
});
