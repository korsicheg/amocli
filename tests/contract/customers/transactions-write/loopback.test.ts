import { randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { once } from 'node:events';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createSingleAccountConfig } from '../../../../src/account/index.js';
import type { CredentialMaterial, CredentialProvider } from '../../../../src/contracts/index.js';
import { createOperationExecutor } from '../../../../src/executor/index.js';
import {
  composeCustomerTransactionsWrite,
  customerTransactionsWriteOperationIds,
} from '../../../../src/operations/customers/transactions-write/index.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import { SafeHttpTransport, type FetchImplementation } from '../../../../src/transport/index.js';

const account = createSingleAccountConfig({ accountId: '12345', subdomain: 'example' });
const create = customerTransactionsWriteOperationIds.CustomerTransactions_create;
const deleteById = customerTransactionsWriteOperationIds.CustomerTransactions_deleteById;

class SyntheticCredentialProvider implements CredentialProvider {
  describe() {
    return {
      providerType: 'out-of-band' as const,
      name: 'customer-transactions-write-loopback',
      audiences: ['crm-service' as const],
    };
  }

  getCredential(): Promise<CredentialMaterial> {
    return Promise.resolve({
      audience: 'crm-service',
      scheme: 'bearer',
      secret: 'customer-transactions-write-loopback-token',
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

describe('customer transaction write production loopback', () => {
  it('dispatches exact financial writes through real transport only after policy confirmation', async () => {
    const captures: CapturedRequest[] = [];
    const loopback = await startLoopback((request, response) => {
      void captureRequest(request).then((captured) => {
        captures.push(captured);
        if (captured.method === 'POST') {
          response.writeHead(200, { 'content-type': 'application/json' });
          response.end(
            JSON.stringify({
              _embedded: {
                transactions: [{ id: 301, request_id: 'amocli-t16d-1', _links: {} }],
              },
              _links: {},
            }),
          );
          return;
        }
        response.writeHead(204);
        response.end();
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
        't16d-customer-transactions-loopback',
        randomUUID(),
      ),
    });
    const composition = composeCustomerTransactionsWrite(generatedRegistry, transport);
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
        arguments: { customer_id: 101, body: [{ price: 125 }] },
      });
      expect(denied).toMatchObject({ outcome: 'error', error: { code: 'POLICY_DENIED' } });
      expect(captures).toHaveLength(0);

      const created = await executor.execute({
        operationId: create,
        confirmationProvided: true,
        arguments: {
          customer_id: 101,
          accrue_bonus: false,
          body: [{ price: 125, comment: 'Purchase', created_at: 1714694400 }],
        },
      });
      const deleted = await executor.execute({
        operationId: deleteById,
        confirmationProvided: true,
        arguments: { customer_id: 101, transaction_id: 301 },
      });

      expect(created).toMatchObject({ outcome: 'success' });
      expect(deleted).toMatchObject({ outcome: 'success' });
      expect(captures).toEqual([
        {
          method: 'POST',
          url: '/api/v4/customers/101/transactions?accrue_bonus=false',
          authorization: 'Bearer customer-transactions-write-loopback-token',
          accept: 'application/json',
          contentType: 'application/json',
          body: '[{"price":125,"comment":"Purchase","created_at":1714694400,"request_id":"amocli-t16d-1"}]',
        },
        {
          method: 'DELETE',
          url: '/api/v4/customers/101/transactions/301',
          authorization: 'Bearer customer-transactions-write-loopback-token',
          accept: 'application/json',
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
