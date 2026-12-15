import { randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { once } from 'node:events';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createSingleAccountConfig } from '../../../../src/account/index.js';
import type { CredentialMaterial, CredentialProvider } from '../../../../src/contracts/index.js';
import { createOperationExecutor } from '../../../../src/executor/index.js';
import {
  composeCustomerCrud,
  customerCrudOperationIds,
} from '../../../../src/operations/customers/crud/index.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import { SafeHttpTransport, type FetchImplementation } from '../../../../src/transport/index.js';

const account = createSingleAccountConfig({ accountId: '12345', subdomain: 'example' });
const create = customerCrudOperationIds.Customers_create;
const update = customerCrudOperationIds.Customers_update;
const updateById = customerCrudOperationIds.Customers_updateById;

class SyntheticCredentialProvider implements CredentialProvider {
  describe() {
    return {
      providerType: 'out-of-band' as const,
      name: 'customers-loopback',
      audiences: ['crm-service' as const],
    };
  }

  getCredential(): Promise<CredentialMaterial> {
    return Promise.resolve({
      audience: 'crm-service',
      scheme: 'bearer',
      secret: 'customers-loopback-token',
    });
  }
}

type CapturedRequest = {
  readonly method: string;
  readonly url: string;
  readonly authorization: string | undefined;
  readonly accept: string | undefined;
  readonly contentType: string | undefined;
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
        authorization: request.headers.authorization,
        accept: request.headers.accept,
        contentType: request.headers['content-type'],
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

describe('customer CRUD production loopback', () => {
  it('dispatches exact customer CRUD requests through the real transport and executor', async () => {
    const captures: CapturedRequest[] = [];
    let responseNumber = 0;
    const loopback = await startLoopback((request, response) => {
      void captureRequest(request).then((captured) => {
        captures.push(captured);
        responseNumber += 1;
        response.writeHead(200, { 'content-type': 'application/json' });
        if (responseNumber === 1) {
          response.end(
            JSON.stringify({
              _embedded: { customers: [{ id: 201, request_id: 'amocli-t16b-1' }] },
              _links: {},
            }),
          );
          return;
        }
        if (responseNumber === 2) {
          response.end(
            JSON.stringify({
              _embedded: {
                customers: [
                  { id: 101, updated_at: 1714694400 },
                  { id: 102, updated_at: 1714694401 },
                ],
              },
              _links: {},
            }),
          );
          return;
        }
        response.end(
          JSON.stringify({
            _embedded: { customers: [{ id: 101, updated_at: 1714694402 }] },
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
      lockDirectory: join(process.cwd(), 'test-output', 't16b-customers-loopback', randomUUID()),
    });
    const composition = composeCustomerCrud(generatedRegistry, transport);
    const executor = createOperationExecutor({
      account,
      registry: composition.registry,
      mutationFieldExtractors: composition.mutationFieldExtractors,
      transport,
      customWorkflowHandlers: composition.customWorkflowHandlers,
      now: () => 0,
      createCorrelationId: () => 'customers-loopback-correlation',
    });

    try {
      const denied = await executor.execute({
        operationId: create,
        arguments: { body: [{ name: 'Customer' }] },
      });
      expect(denied).toMatchObject({ outcome: 'error', error: { code: 'POLICY_DENIED' } });
      expect(captures).toHaveLength(0);

      const created = await executor.execute({
        operationId: create,
        confirmationProvided: true,
        arguments: { body: [{ name: 'Customer' }] },
      });
      const updated = await executor.execute({
        operationId: update,
        confirmationProvided: true,
        arguments: {
          body: [
            { id: 101, name: 'Customer 1' },
            { id: 102, next_price: 0 },
          ],
        },
      });
      const updatedById = await executor.execute({
        operationId: updateById,
        confirmationProvided: true,
        arguments: { id: 101, body: { name: 'Customer direct' } },
      });

      expect([created, updated, updatedById].every((item) => item.outcome === 'success')).toBe(
        true,
      );
      expect(captures).toEqual([
        {
          method: 'POST',
          url: '/api/v4/customers',
          authorization: 'Bearer customers-loopback-token',
          accept: 'application/json',
          contentType: 'application/json',
          body: '[{"name":"Customer","request_id":"amocli-t16b-1"}]',
        },
        {
          method: 'PATCH',
          url: '/api/v4/customers',
          authorization: 'Bearer customers-loopback-token',
          accept: 'application/json',
          contentType: 'application/json',
          body: '[{"id":101,"name":"Customer 1"},{"id":102,"next_price":0}]',
        },
        {
          method: 'PATCH',
          url: '/api/v4/customers/101',
          authorization: 'Bearer customers-loopback-token',
          accept: 'application/json',
          contentType: 'application/json',
          body: '{"name":"Customer direct"}',
        },
      ]);
    } finally {
      loopback.server.close();
      await once(loopback.server, 'close');
    }
  });
});
