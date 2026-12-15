import { randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { once } from 'node:events';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createSingleAccountConfig } from '../../../../src/account/index.js';
import type { CredentialMaterial, CredentialProvider } from '../../../../src/contracts/index.js';
import { createOperationExecutor } from '../../../../src/executor/index.js';
import {
  composeUnsortedResolution,
  unsortedAcceptId,
  unsortedDeclineId,
  unsortedLinkId,
} from '../../../../src/operations/leads/unsorted-resolution/index.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import { SafeHttpTransport, type FetchImplementation } from '../../../../src/transport/index.js';

const account = createSingleAccountConfig({ accountId: '12345', subdomain: 'example' });

class SyntheticCredentialProvider implements CredentialProvider {
  describe() {
    return {
      providerType: 'out-of-band' as const,
      name: 'unsorted-resolution-loopback',
      audiences: ['crm-service' as const],
    };
  }

  getCredential(): Promise<CredentialMaterial> {
    return Promise.resolve({
      audience: 'crm-service',
      scheme: 'bearer',
      secret: 'unsorted-resolution-loopback-token',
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

describe('unsorted resolution production loopback', () => {
  it('dispatches the three owned routes with golden paths, bodies, and response semantics', async () => {
    const captures: CapturedRequest[] = [];
    const loopback = await startLoopback((request, response) => {
      void captureRequest(request).then((captured) => {
        captures.push(captured);
        if (captured.url.endsWith('/accept')) {
          response.writeHead(200, { 'content-type': 'application/json' });
          response.end(
            JSON.stringify({
              uid: 'chat-1',
              category: 'chats',
              pipeline_id: 10,
              created_at: 1700000000,
              _embedded: { leads: [{ id: 101 }] },
            }),
          );
          return;
        }
        if (captured.url.endsWith('/link')) {
          response.writeHead(200, { 'content-type': 'application/json' });
          response.end(JSON.stringify({ uid: 'chat-1', _embedded: { leads: [{ id: 101 }] } }));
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
        't11d-unsorted-resolution-loopback',
        randomUUID(),
      ),
    });
    const composition = composeUnsortedResolution(generatedRegistry, transport);
    const executor = createOperationExecutor({
      account,
      registry: composition.registry,
      transport,
      customWorkflowHandlers: composition.customWorkflowHandlers,
      mutationFieldExtractors: composition.mutationFieldExtractors,
      now: () => 0,
      createCorrelationId: () => 'unsorted-resolution-loopback-correlation',
    });

    try {
      const accept = await executor.execute({
        operationId: unsortedAcceptId,
        confirmationProvided: true,
        arguments: { uid: 'chat-1', body: { user_id: 7, status_id: 42 } },
      });
      const link = await executor.execute({
        operationId: unsortedLinkId,
        confirmationProvided: true,
        arguments: { uid: 'chat-1' },
      });
      const decline = await executor.execute({
        operationId: unsortedDeclineId,
        confirmationProvided: true,
        arguments: { uid: 'chat-1' },
      });

      expect([accept, link, decline].every((item) => item.outcome === 'success')).toBe(true);
      expect(captures).toEqual([
        {
          method: 'POST',
          url: '/api/v4/leads/unsorted/chat-1/accept',
          body: '{"user_id":7,"status_id":42}',
        },
        {
          method: 'POST',
          url: '/api/v4/leads/unsorted/chat-1/link',
          body: '',
        },
        {
          method: 'DELETE',
          url: '/api/v4/leads/unsorted/chat-1/decline',
          body: '',
        },
      ]);
    } finally {
      loopback.server.close();
      await once(loopback.server, 'close');
    }
  });
});
