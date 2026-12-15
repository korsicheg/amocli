import { randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { once } from 'node:events';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createSingleAccountConfig } from '../../../../src/account/index.js';
import type { CredentialMaterial, CredentialProvider } from '../../../../src/contracts/index.js';
import { createOperationExecutor } from '../../../../src/executor/index.js';
import {
  composeUnsortedIntake,
  unsortedAddId,
  unsortedCreateFormsId,
  unsortedGetId,
  unsortedSummaryId,
} from '../../../../src/operations/leads/unsorted-intake/index.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import { SafeHttpTransport, type FetchImplementation } from '../../../../src/transport/index.js';

const account = createSingleAccountConfig({ accountId: '12345', subdomain: 'example' });

class SyntheticCredentialProvider implements CredentialProvider {
  describe() {
    return {
      providerType: 'out-of-band' as const,
      name: 'unsorted-loopback',
      audiences: ['crm-service' as const],
    };
  }

  getCredential(): Promise<CredentialMaterial> {
    return Promise.resolve({
      audience: 'crm-service',
      scheme: 'bearer',
      secret: 'unsorted-loopback-token',
    });
  }
}

type CapturedRequest = {
  readonly method: string;
  readonly url: string;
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

describe('unsorted intake production loopback', () => {
  it('dispatches the four owned routes with golden queries, bodies, and responses', async () => {
    const captures: CapturedRequest[] = [];
    let responseNumber = 0;
    const loopback = await startLoopback((request, response) => {
      void captureRequest(request).then((captured) => {
        captures.push(captured);
        responseNumber += 1;
        if (responseNumber === 1) {
          response.writeHead(200, { 'content-type': 'application/json' });
          response.end(
            JSON.stringify({
              _page: 1,
              _embedded: {
                unsorted: [{ uid: 'chat-1', category: 'chats', metadata: { service: 'chat' } }],
              },
            }),
          );
          return;
        }
        if (responseNumber === 2) {
          response.writeHead(200, { 'content-type': 'application/json' });
          response.end(
            JSON.stringify({
              total: 1,
              accepted: 0,
              declined: 0,
              average_sort_time: 0,
              categories: { chats: 1 },
            }),
          );
          return;
        }
        const body = JSON.parse(captured.body) as Array<{ request_id?: string }>;
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(
          JSON.stringify({
            _embedded: {
              unsorted: [{ uid: `created-${responseNumber}`, request_id: body[0]?.request_id }],
            },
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
      lockDirectory: join(process.cwd(), 'test-output', 't11c-unsorted-loopback', randomUUID()),
    });
    const composition = composeUnsortedIntake(generatedRegistry, transport);
    const executor = createOperationExecutor({
      account,
      registry: composition.registry,
      transport,
      customWorkflowHandlers: composition.customWorkflowHandlers,
      mutationFieldExtractors: composition.mutationFieldExtractors,
      now: () => 0,
      createCorrelationId: () => 'unsorted-loopback-correlation',
    });

    try {
      const list = await executor.execute({
        operationId: unsortedGetId,
        arguments: {
          filter: { category: ['forms', 'chats'] },
          limit: 2,
          order: { created_at: 'asc' },
          page: 1,
        },
      });
      const summary = await executor.execute({
        operationId: unsortedSummaryId,
        arguments: { filter: { pipeline_id: 42 } },
      });
      const add = await executor.execute({
        operationId: unsortedAddId,
        confirmationProvided: true,
        arguments: {
          category: 'sip',
          body: [
            {
              source_uid: 'source-1',
              source_name: 'Telephone',
              metadata: {
                phone: 15550100,
                called_at: 1700000000,
                duration: 30,
                link: null,
                service_code: 'pbx',
                uniq: 'call-1',
              },
            },
          ],
        },
      });
      const forms = await executor.execute({
        operationId: unsortedCreateFormsId,
        confirmationProvided: true,
        arguments: {
          body: [
            {
              request_id: 'form-request-1',
              source_uid: 'source-2',
              source_name: 'Website',
              metadata: {
                form_id: 'form-1',
                form_name: 'Signup',
                form_page: 'https://example.test/form',
                form_sent_at: 1700000000,
              },
            },
          ],
        },
      });

      expect([list, summary, add, forms].every((item) => item.outcome === 'success')).toBe(true);
      expect(captures).toEqual([
        {
          method: 'GET',
          url: '/api/v4/leads/unsorted?filter%5Bcategory%5D%5B%5D=forms&filter%5Bcategory%5D%5B%5D=chats&limit=2&order%5Bcreated_at%5D=asc&page=1',
          body: '',
        },
        {
          method: 'GET',
          url: '/api/v4/leads/unsorted/summary?filter%5Bpipeline_id%5D=42',
          body: '',
        },
        {
          method: 'POST',
          url: '/api/v4/leads/unsorted/sip',
          body: '[{"source_uid":"source-1","source_name":"Telephone","metadata":{"phone":15550100,"called_at":1700000000,"duration":30,"link":null,"service_code":"pbx","uniq":"call-1"},"request_id":"amocli-t11c-1"}]',
        },
        {
          method: 'POST',
          url: '/api/v4/leads/unsorted/forms',
          body: '[{"request_id":"form-request-1","source_uid":"source-2","source_name":"Website","metadata":{"form_id":"form-1","form_name":"Signup","form_page":"https://example.test/form","form_sent_at":1700000000}}]',
        },
      ]);
    } finally {
      loopback.server.close();
      await once(loopback.server, 'close');
    }
  });
});
