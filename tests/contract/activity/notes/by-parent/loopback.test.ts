import { randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { once } from 'node:events';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createSingleAccountConfig } from '../../../../../src/account/index.js';
import type { CredentialMaterial, CredentialProvider } from '../../../../../src/contracts/index.js';
import { createOperationExecutor } from '../../../../../src/executor/index.js';
import {
  composeNoteByParent,
  entityNotesByParentCreateId,
  entityNotesByParentGetByParentIdId,
  entityNotesByParentListId,
  entityNotesByParentUpdateByParentIdId,
  entityNotesByParentUpdateId,
} from '../../../../../src/operations/activity/notes/by-parent/index.js';
import { generatedRegistry } from '../../../../../src/registry/generated/registry.js';
import { SafeHttpTransport, type FetchImplementation } from '../../../../../src/transport/index.js';

const account = createSingleAccountConfig({ accountId: '12345', subdomain: 'example' });

class SyntheticCredentialProvider implements CredentialProvider {
  describe() {
    return {
      providerType: 'out-of-band' as const,
      name: 'notes-by-parent-loopback',
      audiences: ['crm-service' as const],
    };
  }
  getCredential(): Promise<CredentialMaterial> {
    return Promise.resolve({
      audience: 'crm-service',
      scheme: 'bearer',
      secret: 'notes-by-parent-loopback-token',
    });
  }
}

type CapturedRequest = {
  readonly method: string;
  readonly url: string;
  readonly accept: string | undefined;
  readonly authorization: string | undefined;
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
        accept: request.headers.accept,
        authorization: request.headers.authorization,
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

describe('parent-scoped note production loopback', () => {
  it('dispatches all five routes with golden wire requests, one safe read retry, and no write retry', async () => {
    const captures: CapturedRequest[] = [];
    let responseNumber = 0;
    const note = {
      id: 101,
      entity_id: 9001,
      note_type: 'common',
      params: { text: 'hello' },
      _links: { self: { href: '/api/v4/leads/9001/notes/101' } },
    };
    const loopback = await startLoopback((request, response) => {
      void captureRequest(request).then((captured) => {
        captures.push(captured);
        responseNumber += 1;
        if (responseNumber === 1) {
          response.writeHead(503, { 'content-type': 'application/json' });
          response.end(JSON.stringify({ title: 'retry me' }));
          return;
        }
        if (responseNumber === 2) {
          response.writeHead(200, { 'content-type': 'application/json' });
          response.end(JSON.stringify({ _page: 1, _embedded: { notes: [note] } }));
          return;
        }
        if (responseNumber === 3) {
          response.writeHead(200, { 'content-type': 'application/json' });
          response.end(JSON.stringify(note));
          return;
        }
        if (responseNumber === 4) {
          response.writeHead(200, { 'content-type': 'application/json' });
          response.end(
            JSON.stringify({
              _embedded: {
                notes: [{ id: 201, entity_id: 9001, request_id: '0', updated_at: 1714694400 }],
              },
            }),
          );
          return;
        }
        if (responseNumber === 5) {
          response.writeHead(200, { 'content-type': 'application/json' });
          response.end(
            JSON.stringify({
              _embedded: { notes: [{ id: 101, entity_id: 9001, updated_at: 1714694401 }] },
            }),
          );
          return;
        }
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(
          JSON.stringify({
            _embedded: { notes: [{ id: 101, entity_id: 9001, updated_at: 1714694402 }] },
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
        't13c-notes-by-parent-loopback',
        randomUUID(),
      ),
    });
    const composition = composeNoteByParent(generatedRegistry, transport);
    const executor = createOperationExecutor({
      account,
      registry: composition.registry,
      mutationFieldExtractors: composition.mutationFieldExtractors,
      transport,
      customWorkflowHandlers: composition.customWorkflowHandlers,
      now: () => 0,
      createCorrelationId: () => 't13c-notes-correlation',
    });

    try {
      const list = await executor.execute({
        operationId: entityNotesByParentListId,
        arguments: {
          entity_type: 'leads',
          entity_id: 9001,
          limit: 50,
          order: { updated_at: 'desc' },
          page: 1,
          with: 'is_pinned',
        },
      });
      const get = await executor.execute({
        operationId: entityNotesByParentGetByParentIdId,
        arguments: { entity_type: 'leads', entity_id: 9001, note_id: 101, with: 'is_pinned' },
      });
      const create = await executor.execute({
        operationId: entityNotesByParentCreateId,
        confirmationProvided: true,
        arguments: {
          entity_type: 'leads',
          entity_id: 9001,
          body: [{ note_type: 'common', params: { text: 'hello' } }],
        },
      });
      const update = await executor.execute({
        operationId: entityNotesByParentUpdateId,
        confirmationProvided: true,
        arguments: {
          entity_type: 'leads',
          entity_id: 9001,
          body: [{ id: 101, note_type: 'common', params: { text: 'updated' } }],
        },
      });
      const updateById = await executor.execute({
        operationId: entityNotesByParentUpdateByParentIdId,
        confirmationProvided: true,
        arguments: {
          entity_type: 'leads',
          entity_id: 9001,
          note_id: 101,
          body: { note_type: 'common', params: { text: 'updated again' } },
        },
      });

      expect(
        [list, get, create, update, updateById].every((item) => item.outcome === 'success'),
      ).toBe(true);
      expect(captures).toEqual([
        {
          method: 'GET',
          url: '/api/v4/leads/9001/notes?limit=50&order%5Bupdated_at%5D=desc&page=1&with=is_pinned',
          accept: 'application/json',
          authorization: 'Bearer notes-by-parent-loopback-token',
          contentType: undefined,
          body: '',
        },
        {
          method: 'GET',
          url: '/api/v4/leads/9001/notes?limit=50&order%5Bupdated_at%5D=desc&page=1&with=is_pinned',
          accept: 'application/json',
          authorization: 'Bearer notes-by-parent-loopback-token',
          contentType: undefined,
          body: '',
        },
        {
          method: 'GET',
          url: '/api/v4/leads/9001/notes/101?with=is_pinned',
          accept: 'application/json',
          authorization: 'Bearer notes-by-parent-loopback-token',
          contentType: undefined,
          body: '',
        },
        {
          method: 'POST',
          url: '/api/v4/leads/9001/notes',
          accept: 'application/json',
          authorization: 'Bearer notes-by-parent-loopback-token',
          contentType: 'application/json',
          body: '[{"note_type":"common","params":{"text":"hello"}}]',
        },
        {
          method: 'PATCH',
          url: '/api/v4/leads/9001/notes',
          accept: 'application/json',
          authorization: 'Bearer notes-by-parent-loopback-token',
          contentType: 'application/json',
          body: '[{"id":101,"note_type":"common","params":{"text":"updated"}}]',
        },
        {
          method: 'PATCH',
          url: '/api/v4/leads/9001/notes/101',
          accept: 'application/json',
          authorization: 'Bearer notes-by-parent-loopback-token',
          contentType: 'application/json',
          body: '{"note_type":"common","params":{"text":"updated again"}}',
        },
      ]);
      expect(transport).toBeDefined();
    } finally {
      loopback.server.close();
      await once(loopback.server, 'close');
    }
  });
});
