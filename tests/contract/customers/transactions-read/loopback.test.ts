import { randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { once } from 'node:events';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createSingleAccountConfig } from '../../../../src/account/index.js';
import type { CredentialMaterial, CredentialProvider } from '../../../../src/contracts/index.js';
import { createOperationExecutor } from '../../../../src/executor/index.js';
import {
  composeCustomerTransactionsRead,
  customerTransactionsReadOperationIds,
} from '../../../../src/operations/customers/transactions-read/index.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import { SafeHttpTransport, type FetchImplementation } from '../../../../src/transport/index.js';

const account = createSingleAccountConfig({ accountId: '12345', subdomain: 'example' });
const list = customerTransactionsReadOperationIds.CustomerTransactions_list;
const listByCustomer = customerTransactionsReadOperationIds.CustomerTransactions_listByCustomer;

class SyntheticCredentialProvider implements CredentialProvider {
  describe() {
    return {
      providerType: 'out-of-band' as const,
      name: 'customer-transactions-loopback',
      audiences: ['crm-service' as const],
    };
  }

  getCredential(): Promise<CredentialMaterial> {
    return Promise.resolve({
      audience: 'crm-service',
      scheme: 'bearer',
      secret: 'customer-transactions-loopback-token',
    });
  }
}

type CapturedRequest = {
  readonly method: string;
  readonly url: string;
  readonly authorization: string | undefined;
  readonly accept: string | undefined;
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

describe('customer transaction read production loopback', () => {
  it('dispatches both exact transaction reads through the real transport and executor', async () => {
    const captures: CapturedRequest[] = [];
    const loopback = await startLoopback((request, response) => {
      void captureRequest(request).then((captured) => {
        captures.push(captured);
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(
          JSON.stringify({
            _embedded: {
              transactions: [
                {
                  id: captures.length,
                  customer_id: captures.length === 1 ? 101 : 202,
                  price: 125,
                  created_at: 1714694400,
                },
              ],
            },
            _links: {},
            _page: captures.length,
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
        't16c-customer-transactions-loopback',
        randomUUID(),
      ),
    });
    const composition = composeCustomerTransactionsRead(generatedRegistry, transport);
    const executor = createOperationExecutor({
      account,
      registry: composition.registry,
      transport,
      customWorkflowHandlers: composition.customWorkflowHandlers,
      now: () => 0,
    });

    try {
      const denied = await executor.execute({
        operationId: list,
        arguments: { limit: 10 },
      });
      expect(denied).toMatchObject({ outcome: 'error', error: { code: 'POLICY_DENIED' } });
      expect(captures).toHaveLength(0);

      const allTransactions = await executor.execute({
        operationId: list,
        confirmationProvided: true,
        arguments: {
          filter: { targets: [101, 202], window: { from: 1, to: 2 } },
          limit: 10,
          page: 2,
        },
      });
      const customerTransactions = await executor.execute({
        operationId: listByCustomer,
        confirmationProvided: true,
        arguments: {
          customer_id: 202,
          filter: { amount: { from: 100, to: 200 } },
          limit: 10,
          page: 1,
        },
      });

      expect(allTransactions).toMatchObject({ outcome: 'success' });
      expect(customerTransactions).toMatchObject({ outcome: 'success' });
      expect(captures).toEqual([
        {
          method: 'GET',
          url: '/api/v4/customers/transactions?filter%5Btargets%5D%5B%5D=101&filter%5Btargets%5D%5B%5D=202&filter%5Bwindow%5D%5Bfrom%5D=1&filter%5Bwindow%5D%5Bto%5D=2&limit=10&page=2',
          authorization: 'Bearer customer-transactions-loopback-token',
          accept: 'application/json',
          body: '',
        },
        {
          method: 'GET',
          url: '/api/v4/customers/202/transactions?filter%5Bamount%5D%5Bfrom%5D=100&filter%5Bamount%5D%5Bto%5D=200&limit=10&page=1',
          authorization: 'Bearer customer-transactions-loopback-token',
          accept: 'application/json',
          body: '',
        },
      ]);
    } finally {
      loopback.server.close();
      await once(loopback.server, 'close');
    }
  });
});
