import { randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { once } from 'node:events';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createSingleAccountConfig } from '../../../../src/account/index.js';
import type { CredentialMaterial, CredentialProvider } from '../../../../src/contracts/index.js';
import { createOperationExecutor } from '../../../../src/executor/index.js';
import {
  composeCustomerStatusesWrite,
  customerStatusesWriteOperationIds,
} from '../../../../src/operations/customer-config/statuses-write/index.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import { SafeHttpTransport, type FetchImplementation } from '../../../../src/transport/index.js';

const account = createSingleAccountConfig({ accountId: '12345', subdomain: 'example' });
const create = customerStatusesWriteOperationIds.CustomerStatuses_create;
const updateById = customerStatusesWriteOperationIds.CustomerStatuses_updateById;
const deleteById = customerStatusesWriteOperationIds.CustomerStatuses_deleteById;

class SyntheticCredentialProvider implements CredentialProvider {
  describe() {
    return {
      providerType: 'out-of-band' as const,
      name: 'customer-statuses-loopback',
      audiences: ['crm-service' as const],
    };
  }

  getCredential(): Promise<CredentialMaterial> {
    return Promise.resolve({
      audience: 'crm-service',
      scheme: 'bearer',
      secret: 'customer-statuses-loopback-token',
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

describe('customer status mutation production loopback', () => {
  it('keeps writes default-denied, requires confirmation, and dispatches exact requests', async () => {
    const captures: CapturedRequest[] = [];
    const loopback = await startLoopback((request, response) => {
      void captureRequest(request).then((captured) => {
        captures.push(captured);
        if (captured.method === 'DELETE') {
          response.writeHead(204);
          response.end();
          return;
        }
        response.writeHead(200, { 'content-type': 'application/hal+json' });
        if (captured.method === 'POST') {
          response.end(
            JSON.stringify({
              _embedded: { statuses: [{ id: 401, request_id: 'amocli-t17d-1', _links: {} }] },
              _links: {},
            }),
          );
          return;
        }
        response.end(
          JSON.stringify({
            id: 301,
            name: 'Qualified updated',
            sort: 20,
            is_default: false,
            conditions: [],
            color: '#00ff00',
            type: 0,
            account_id: 12345,
            request_id: 'status-update-1',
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
        't17d-customer-statuses-loopback',
        randomUUID(),
      ),
    });
    const composition = composeCustomerStatusesWrite(generatedRegistry, transport);
    const executor = createOperationExecutor({
      account,
      registry: composition.registry,
      transport,
      customWorkflowHandlers: composition.customWorkflowHandlers,
      mutationFieldExtractors: composition.mutationFieldExtractors,
      now: () => 0,
    });

    try {
      const denied = await executor.execute({
        operationId: create,
        arguments: { body: [{ name: 'Qualified', sort: 10 }] },
      });
      expect(denied).toMatchObject({ outcome: 'error', error: { code: 'POLICY_DENIED' } });
      expect(captures).toHaveLength(0);

      const created = await executor.execute({
        operationId: create,
        confirmationProvided: true,
        arguments: { body: [{ name: 'Qualified', sort: 10, color: '#00ff00' }] },
      });
      const updated = await executor.execute({
        operationId: updateById,
        confirmationProvided: true,
        arguments: { id: 301, body: { name: 'Qualified updated', sort: 20 } },
      });
      const deleted = await executor.execute({
        operationId: deleteById,
        confirmationProvided: true,
        arguments: { id: 301 },
      });

      expect([created, updated, deleted].every((item) => item.outcome === 'success')).toBe(true);
      expect(captures).toEqual([
        {
          method: 'POST',
          url: '/api/v4/customers/statuses',
          authorization: 'Bearer customer-statuses-loopback-token',
          accept: 'application/hal+json',

          contentType: 'application/json',
          body: '[{"name":"Qualified","sort":10,"color":"#00ff00","request_id":"amocli-t17d-1"}]',
        },
        {
          method: 'PATCH',
          url: '/api/v4/customers/statuses/301',
          authorization: 'Bearer customer-statuses-loopback-token',
          accept: 'application/hal+json',

          contentType: 'application/json',
          body: '{"name":"Qualified updated","sort":20}',
        },
        {
          method: 'DELETE',
          url: '/api/v4/customers/statuses/301',
          authorization: 'Bearer customer-statuses-loopback-token',
          accept: 'application/hal+json',

          contentType: undefined,
          body: '',
        },
      ]);
    } finally {
      loopback.server.close();
      await once(loopback.server, 'close');
    }
  });
});
