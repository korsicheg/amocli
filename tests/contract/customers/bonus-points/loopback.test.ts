import { randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { once } from 'node:events';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createSingleAccountConfig } from '../../../../src/account/index.js';
import type { CredentialMaterial, CredentialProvider } from '../../../../src/contracts/index.js';
import { createOperationExecutor } from '../../../../src/executor/index.js';
import {
  composeCustomerBonusPoints,
  customerBonusPointsOperationIds,
} from '../../../../src/operations/customers/bonus-points/index.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import { SafeHttpTransport, type FetchImplementation } from '../../../../src/transport/index.js';

const account = createSingleAccountConfig({ accountId: '12345', subdomain: 'example' });
const change = customerBonusPointsOperationIds.CustomerBonusPoints_change;

class SyntheticCredentialProvider implements CredentialProvider {
  describe() {
    return {
      providerType: 'out-of-band' as const,
      name: 'customer-bonus-points-loopback',
      audiences: ['crm-service' as const],
    };
  }

  getCredential(): Promise<CredentialMaterial> {
    return Promise.resolve({
      audience: 'crm-service',
      scheme: 'bearer',
      secret: 'customer-bonus-points-loopback-token',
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

describe('customer bonus points production loopback', () => {
  it('dispatches the exact financial mutation only after policy confirmation', async () => {
    const captures: CapturedRequest[] = [];
    const loopback = await startLoopback((request, response) => {
      void captureRequest(request).then((captured) => {
        captures.push(captured);
        response.writeHead(200, { 'content-type': 'application/hal+json' });
        response.end(JSON.stringify({ bonus_points: 534 }));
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
        't16e-customer-bonus-points-loopback',
        randomUUID(),
      ),
    });
    const composition = composeCustomerBonusPoints(generatedRegistry, transport);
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
        operationId: change,
        arguments: { customer_id: 101, body: { earn: 500 } },
      });
      expect(denied).toMatchObject({ outcome: 'error', error: { code: 'POLICY_DENIED' } });
      expect(captures).toHaveLength(0);

      const result = await executor.execute({
        operationId: change,
        confirmationProvided: true,
        arguments: { customer_id: 101, body: { earn: 500 } },
      });
      expect(result).toMatchObject({ outcome: 'success', value: { bonus_points: 534 } });
      expect(captures).toEqual([
        {
          method: 'POST',
          url: '/api/v4/customers/101/bonus_points',
          authorization: 'Bearer customer-bonus-points-loopback-token',
          accept: 'application/hal+json',
          contentType: 'application/json',
          body: '{"earn":500}',
        },
      ]);
    } finally {
      loopback.server.close();
      await once(loopback.server, 'close');
    }
  });
});
