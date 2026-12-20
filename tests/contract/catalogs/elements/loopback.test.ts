import { randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { once } from 'node:events';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createSingleAccountConfig } from '../../../../src/account/index.js';
import type { CredentialMaterial, CredentialProvider } from '../../../../src/contracts/index.js';
import { createOperationExecutor } from '../../../../src/executor/index.js';
import {
  catalogElementsCreateId,
  catalogElementsGetByIdId,
  catalogElementsListId,
  catalogElementsUpdateId,
  catalogElementsUpdateByIdId,
  composeCatalogElements,
} from '../../../../src/operations/catalogs/elements/index.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import { SafeHttpTransport, type FetchImplementation } from '../../../../src/transport/index.js';

const account = createSingleAccountConfig({ accountId: '12345', subdomain: 'example' });

class SyntheticCredentialProvider implements CredentialProvider {
  describe() {
    return {
      providerType: 'out-of-band' as const,
      name: 'catalog-elements-loopback',
      audiences: ['crm-service' as const],
    };
  }

  getCredential(): Promise<CredentialMaterial> {
    return Promise.resolve({
      audience: 'crm-service',
      scheme: 'bearer',
      secret: 'catalog-elements-loopback-token',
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

describe('catalog element lifecycle production loopback', () => {
  it('dispatches all five owned routes with exact HAL requests, one safe read retry, and correlations', async () => {
    const captures: CapturedRequest[] = [];
    let responseNumber = 0;
    const loopback = await startLoopback((request, response) => {
      void captureRequest(request).then((captured) => {
        captures.push(captured);
        responseNumber += 1;
        if (responseNumber === 1) {
          response.writeHead(503, { 'content-type': 'application/problem+json' });
          response.end(JSON.stringify({ title: 'retry me' }));
          return;
        }
        if (responseNumber === 2) {
          response.writeHead(200, { 'content-type': 'application/hal+json' });
          response.end(
            JSON.stringify({
              _page: 2,
              _embedded: {
                elements: [
                  {
                    id: 701,
                    catalog_id: 9,
                    name: 'Phone',
                    is_deleted: null,
                    custom_fields_values: null,
                  },
                ],
              },
              _links: {},
            }),
          );
          return;
        }
        if (responseNumber === 3) {
          response.writeHead(200, { 'content-type': 'application/hal+json' });
          response.end(
            JSON.stringify({
              id: 701,
              catalog_id: 9,
              name: 'Phone',
              is_deleted: null,
              invoice_link: null,
              custom_fields_values: null,
              _embedded: { warning: null },
              _links: {},
            }),
          );
          return;
        }
        if (responseNumber === 4) {
          response.writeHead(200, { 'content-type': 'application/hal+json' });
          response.end(
            JSON.stringify({
              _embedded: {
                elements: [
                  { id: 701, catalog_id: 9, request_id: 'u1' },
                  { id: 702, catalog_id: 9, request_id: 'u2' },
                ],
              },
              _links: {},
            }),
          );
          return;
        }
        if (responseNumber === 5) {
          response.writeHead(200, { 'content-type': 'application/hal+json' });
          response.end(
            JSON.stringify({
              _embedded: { elements: [{ id: 701, catalog_id: 9 }] },
              _links: {},
            }),
          );
          return;
        }
        response.writeHead(200, { 'content-type': 'application/hal+json' });
        response.end(
          JSON.stringify({
            _embedded: { elements: [{ id: 703, catalog_id: 9, request_id: 'c1' }] },
            _links: {},
          }),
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
      lockDirectory: join(
        process.cwd(),
        'test-output',
        't15b-catalog-elements-loopback',
        randomUUID(),
      ),
    });
    const composition = composeCatalogElements(generatedRegistry, transport);
    const executor = createOperationExecutor({
      account,
      registry: composition.registry,
      mutationFieldExtractors: composition.mutationFieldExtractors,
      transport,
      customWorkflowHandlers: composition.customWorkflowHandlers,
      now: () => 0,
      createCorrelationId: () => 'catalog-elements-loopback-correlation',
    });

    try {
      const list = await executor.execute({
        operationId: catalogElementsListId,
        arguments: {
          catalog_id: 9,
          filter: { id: [701, 702] },
          limit: 50,
          order: { id: 'asc' },
          page: 2,
          query: 'Phone',
          with: 'invoice_link',
        },
      });
      const get = await executor.execute({
        operationId: catalogElementsGetByIdId,
        arguments: { catalog_id: 9, id: 701, with: 'invoice_link' },
      });
      const update = await executor.execute({
        operationId: catalogElementsUpdateId,
        confirmationProvided: true,
        arguments: {
          catalog_id: 9,
          body: [
            { id: 701, name: 'Phone', request_id: 'u1' },
            {
              id: 702,
              name: 'Tablet',
              request_id: 'u2',
              custom_fields_values: [
                { field_id: 88, values: [{ value: { sku: 'T-1', quantity: 2 } }] },
              ],
            },
          ],
        },
      });
      const updateById = await executor.execute({
        operationId: catalogElementsUpdateByIdId,
        confirmationProvided: true,
        arguments: { catalog_id: 9, id: 701, body: { name: 'Phone 2' } },
      });
      const create = await executor.execute({
        operationId: catalogElementsCreateId,
        confirmationProvided: true,
        arguments: {
          catalog_id: 9,
          body: [
            {
              name: 'New phone',
              request_id: 'c1',
              custom_fields_values: [{ field_code: 'SKU', values: [{ value: 'P-1' }] }],
            },
          ],
        },
      });

      expect(
        [list, get, update, updateById, create].every((item) => item.outcome === 'success'),
      ).toBe(true);
      expect(captures).toEqual([
        {
          method: 'GET',
          url: '/api/v4/catalogs/9/elements?filter%5Bid%5D=701&filter%5Bid%5D=702&limit=50&order%5Bid%5D=asc&page=2&query=Phone&with=invoice_link',
          headers: {
            accept: 'application/hal+json',
            authorization: 'Bearer catalog-elements-loopback-token',
            contentType: undefined,
          },
          body: '',
        },
        {
          method: 'GET',
          url: '/api/v4/catalogs/9/elements?filter%5Bid%5D=701&filter%5Bid%5D=702&limit=50&order%5Bid%5D=asc&page=2&query=Phone&with=invoice_link',
          headers: {
            accept: 'application/hal+json',
            authorization: 'Bearer catalog-elements-loopback-token',
            contentType: undefined,
          },
          body: '',
        },
        {
          method: 'GET',
          url: '/api/v4/catalogs/9/elements/701?with=invoice_link',
          headers: {
            accept: 'application/hal+json',
            authorization: 'Bearer catalog-elements-loopback-token',
            contentType: undefined,
          },
          body: '',
        },
        {
          method: 'PATCH',
          url: '/api/v4/catalogs/9/elements',
          headers: {
            accept: 'application/hal+json',
            authorization: 'Bearer catalog-elements-loopback-token',
            contentType: 'application/json',
          },
          body: '[{"id":701,"name":"Phone","request_id":"u1"},{"id":702,"name":"Tablet","request_id":"u2","custom_fields_values":[{"field_id":88,"values":[{"value":{"sku":"T-1","quantity":2}}]}]}]',
        },
        {
          method: 'PATCH',
          url: '/api/v4/catalogs/9/elements/701',
          headers: {
            accept: 'application/hal+json',
            authorization: 'Bearer catalog-elements-loopback-token',
            contentType: 'application/json',
          },
          body: '{"name":"Phone 2"}',
        },
        {
          method: 'POST',
          url: '/api/v4/catalogs/9/elements',
          headers: {
            accept: 'application/hal+json',
            authorization: 'Bearer catalog-elements-loopback-token',
            contentType: 'application/json',
          },
          body: '[{"name":"New phone","request_id":"c1","custom_fields_values":[{"field_code":"SKU","values":[{"value":"P-1"}]}]}]',
        },
      ]);
    } finally {
      loopback.server.close();
      await once(loopback.server, 'close');
    }
  });
});
