import { randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage } from 'node:http';
import { once } from 'node:events';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createSingleAccountConfig } from '../../../../src/account/index.js';
import type { CredentialMaterial, CredentialProvider } from '../../../../src/contracts/index.js';
import { createTagsWorkflowHandlers } from '../../../../src/operations/metadata/tags/index.js';
import {
  tagsCreateId,
  tagsListId,
  composeTagsRegistry,
} from '../../../../src/operations/metadata/tags/index.js';
import {
  lossReasonsAddId,
  lossReasonsDeleteOneId,
  lossReasonsGetId,
  lossReasonsGetOneId,
  lossReasonsUpdateId,
  lossReasonsUpdateOneId,
  composeLossReasonsRegistry,
  createLossReasonsWorkflowHandlers,
} from '../../../../src/operations/metadata/loss-reasons/index.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import { SafeHttpTransport, type FetchImplementation } from '../../../../src/transport/index.js';

const account = createSingleAccountConfig({ accountId: '12345', subdomain: 'example' });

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

class LoopbackCredentialProvider implements CredentialProvider {
  describe() {
    return {
      providerType: 'out-of-band' as const,
      name: 't14e-loopback',
      audiences: ['crm-service' as const],
    };
  }

  getCredential(): Promise<CredentialMaterial> {
    return Promise.resolve({
      audience: 'crm-service',
      scheme: 'bearer',
      secret: 't14e-loopback-secret',
    });
  }
}

function startLoopback(captures: CapturedRequest[]): Promise<{
  readonly server: ReturnType<typeof createServer>;
  readonly port: number;
}> {
  return new Promise((resolve) => {
    let responseNumber = 0;
    const server = createServer((request, response) => {
      void captureRequest(request).then((captured) => {
        captures.push(captured);
        responseNumber += 1;
        if (responseNumber === 1) {
          response.writeHead(200, { 'content-type': 'application/hal+json' });
          response.end(JSON.stringify({ _embedded: { tags: [{ id: 1, name: 'VIP' }] } }));
          return;
        }
        if (responseNumber === 2) {
          const body = JSON.parse(captured.body) as readonly { readonly request_id: string }[];
          response.writeHead(200, { 'content-type': 'application/json' });
          response.end(
            JSON.stringify({
              _embedded: { tags: [{ id: 2, name: 'New', request_id: body[0]?.request_id }] },
            }),
          );
          return;
        }
        if (responseNumber === 3) {
          response.writeHead(200, { 'content-type': 'application/hal+json' });
          response.end(
            JSON.stringify({
              _embedded: { loss_reasons: [{ id: 3, name: 'No budget', sort: 1 }] },
            }),
          );
          return;
        }
        if (responseNumber === 4) {
          response.writeHead(200, { 'content-type': 'application/hal+json' });
          response.end(JSON.stringify({ id: 3, name: 'No budget', sort: 1, _links: {} }));
          return;
        }
        if (responseNumber === 5) {
          const body = JSON.parse(captured.body) as readonly { readonly request_id: string }[];
          response.writeHead(200, { 'content-type': 'application/json' });
          response.end(
            JSON.stringify({
              _embedded: {
                loss_reasons: [{ id: 3, name: 'Updated', request_id: body[0]?.request_id }],
              },
            }),
          );
          return;
        }
        if (responseNumber === 6) {
          response.writeHead(200, { 'content-type': 'application/json' });
          response.end(JSON.stringify({ id: 3, name: 'Updated', sort: 2 }));
          return;
        }
        if (responseNumber === 7) {
          const body = JSON.parse(captured.body) as readonly { readonly request_id: string }[];
          response.writeHead(200, { 'content-type': 'application/json' });
          response.end(
            JSON.stringify({
              _embedded: {
                loss_reasons: [{ id: 4, name: 'Other', request_id: body[0]?.request_id }],
              },
            }),
          );
          return;
        }
        response.writeHead(204);
        response.end();
      });
    });
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (address === null || typeof address === 'string') throw new Error('loopback bind failed');
      resolve({ server, port: address.port });
    });
  });
}

function fetchThroughLoopback(port: number): FetchImplementation {
  return async (input, init) => {
    const target = new URL(input);
    return fetch(`http://127.0.0.1:${port}${target.pathname}${target.search}`, init);
  };
}

describe('production workflow loopback', () => {
  it('dispatches all eight operations through SafeHttpTransport', async () => {
    const captures: CapturedRequest[] = [];
    const loopback = await startLoopback(captures);
    const transport = new SafeHttpTransport({
      account,
      credentials: new LoopbackCredentialProvider(),
      fetch: fetchThroughLoopback(loopback.port),
      lockDirectory: join(process.cwd(), 'test-output', 't14e-loopback', randomUUID()),
    });
    const tagRegistry = composeTagsRegistry(generatedRegistry);
    const lossReasonRegistry = composeLossReasonsRegistry(generatedRegistry);
    const tagHandlers = createTagsWorkflowHandlers(transport, undefined, tagRegistry);
    const lossReasonHandlers = createLossReasonsWorkflowHandlers(
      transport,
      undefined,
      lossReasonRegistry,
    );
    let observations = 0;
    const observer = { onDispatch: () => (observations += 1) };
    const signal = new AbortController().signal;
    const executeTag = (operationId: string, argumentsValue: unknown) =>
      tagHandlers[operationId]!({
        operation: tagRegistry.operations[operationId]!,
        arguments: argumentsValue,
        accountId: '12345',
        signal,
        observer,
      });
    const executeLossReason = (operationId: string, argumentsValue: unknown) =>
      lossReasonHandlers[operationId]!({
        operation: lossReasonRegistry.operations[operationId]!,
        arguments: argumentsValue,
        accountId: '12345',
        signal,
        observer,
      });

    try {
      const results = [
        await executeTag(tagsListId, { entity_type: 'leads', page: 2, limit: 25 }),
        await executeTag(tagsCreateId, { entity_type: 'contacts', body: [{ name: 'New' }] }),
        await executeLossReason(lossReasonsGetId, { page: 1, limit: 25 }),
        await executeLossReason(lossReasonsGetOneId, { id: 3 }),
        await executeLossReason(lossReasonsUpdateId, { body: [{ id: 3, name: 'Updated' }] }),
        await executeLossReason(lossReasonsUpdateOneId, { id: 3, body: { sort: 2 } }),
        await executeLossReason(lossReasonsAddId, { body: [{ name: 'Other' }] }),
        await executeLossReason(lossReasonsDeleteOneId, { id: 4 }),
      ];
      expect(results.every((item) => item.result.outcome === 'success')).toBe(true);
      expect(observations).toBe(8);
      expect(captures).toHaveLength(8);
      expect(captures.map(({ method, url }) => `${method} ${url}`)).toEqual([
        'GET /api/v4/leads/tags?page=2&limit=25',
        'POST /api/v4/contacts/tags',
        'GET /api/v4/leads/loss_reasons?page=1&limit=25',
        'GET /api/v4/leads/loss_reasons/3',
        'PATCH /api/v4/leads/loss_reasons',
        'PATCH /api/v4/leads/loss_reasons/3',
        'POST /api/v4/leads/loss_reasons',
        'DELETE /api/v4/leads/loss_reasons/4',
      ]);
      expect(captures.every((item) => item.authorization === 'Bearer t14e-loopback-secret')).toBe(
        true,
      );
      expect(JSON.parse(captures[1]!.body)).toEqual([{ name: 'New', request_id: 'amocli-t14e-1' }]);
      expect(JSON.parse(captures[4]!.body)).toEqual([
        { id: 3, name: 'Updated', request_id: 'amocli-t14e-1' },
      ]);
      expect(JSON.parse(captures[6]!.body)).toEqual([
        { name: 'Other', request_id: 'amocli-t14e-1' },
      ]);
    } finally {
      loopback.server.close();
      await once(loopback.server, 'close');
    }
  });
});
