import { randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { once } from 'node:events';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createSingleAccountConfig } from '../../../../src/account/index.js';
import type { CredentialMaterial, CredentialProvider } from '../../../../src/contracts/index.js';
import { createOperationExecutor } from '../../../../src/executor/index.js';
import {
  composeCustomerConfigModeSegments,
  customerConfigModeSegmentsOperationIds,
} from '../../../../src/operations/customer-config/mode-segments-read/index.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import { SafeHttpTransport, type FetchImplementation } from '../../../../src/transport/index.js';

const account = createSingleAccountConfig({ accountId: '12345', subdomain: 'example' });
const mode = customerConfigModeSegmentsOperationIds.CustomersMode_setMode;
const list = customerConfigModeSegmentsOperationIds.CustomerSegments_list;
const get = customerConfigModeSegmentsOperationIds.CustomerSegments_getById;

class SyntheticCredentialProvider implements CredentialProvider {
  describe() {
    return {
      providerType: 'out-of-band' as const,
      name: 'customer-config-loopback',
      audiences: ['crm-service' as const],
    };
  }

  getCredential(): Promise<CredentialMaterial> {
    return Promise.resolve({
      audience: 'crm-service',
      scheme: 'bearer',
      secret: 'customer-config-loopback-token',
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

describe('customer config production loopback', () => {
  it('keeps the account configuration write default-denied until confirmed and dispatches exact reads', async () => {
    const captures: CapturedRequest[] = [];
    const loopback = await startLoopback((request, response) => {
      void captureRequest(request).then((captured) => {
        captures.push(captured);
        response.writeHead(200, { 'content-type': 'application/hal+json' });
        if (captured.url === '/api/v4/customers/mode') {
          response.end(JSON.stringify({ is_enabled: true, mode: 'segments' }));
          return;
        }
        if (captured.url === '/api/v4/customers/segments') {
          response.end(
            JSON.stringify({ _embedded: { segments: [{ id: 301, name: 'VIP' }] }, _links: {} }),
          );
          return;
        }
        response.end(JSON.stringify({ id: 301, name: 'VIP' }));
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
        't17a-customer-config-loopback',
        randomUUID(),
      ),
    });
    const composition = composeCustomerConfigModeSegments(generatedRegistry, transport);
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
        operationId: mode,
        arguments: { body: { is_enabled: true, mode: 'segments' } },
      });
      expect(denied).toMatchObject({ outcome: 'error', error: { code: 'POLICY_DENIED' } });
      expect(captures).toHaveLength(0);

      const modeResult = await executor.execute({
        operationId: mode,
        confirmationProvided: true,
        arguments: { body: { is_enabled: true, mode: 'segments' } },
      });
      const listResult = await executor.execute({ operationId: list, arguments: {} });
      const getResult = await executor.execute({ operationId: get, arguments: { id: 301 } });

      expect(modeResult).toMatchObject({ outcome: 'success' });
      expect(listResult).toMatchObject({ outcome: 'success' });
      expect(getResult).toMatchObject({ outcome: 'success' });
      expect(captures).toEqual([
        {
          method: 'PATCH',
          url: '/api/v4/customers/mode',
          authorization: 'Bearer customer-config-loopback-token',
          accept: 'application/hal+json',

          contentType: 'application/json',
          body: '{"is_enabled":true,"mode":"segments"}',
        },
        {
          method: 'GET',
          url: '/api/v4/customers/segments',
          authorization: 'Bearer customer-config-loopback-token',
          accept: 'application/hal+json',
          contentType: undefined,
          body: '',
        },
        {
          method: 'GET',
          url: '/api/v4/customers/segments/301',
          authorization: 'Bearer customer-config-loopback-token',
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
