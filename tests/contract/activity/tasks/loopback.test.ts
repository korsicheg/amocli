import { randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { once } from 'node:events';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createSingleAccountConfig } from '../../../../src/account/index.js';
import type { CredentialMaterial, CredentialProvider } from '../../../../src/contracts/index.js';
import { createOperationExecutor } from '../../../../src/executor/index.js';
import { composeTasks, taskOperationIds } from '../../../../src/operations/activity/tasks/index.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import { SafeHttpTransport, type FetchImplementation } from '../../../../src/transport/index.js';

const account = createSingleAccountConfig({ accountId: '12345', subdomain: 'example' });

class SyntheticCredentialProvider implements CredentialProvider {
  describe() {
    return {
      providerType: 'out-of-band' as const,
      name: 'tasks-loopback',
      audiences: ['crm-service' as const],
    };
  }

  getCredential(): Promise<CredentialMaterial> {
    return Promise.resolve({
      audience: 'crm-service',
      scheme: 'bearer',
      secret: 'tasks-loopback-token',
    });
  }
}

type CapturedRequest = {
  readonly method: string;
  readonly url: string;
  readonly headers: {
    readonly accept: string | undefined;
    readonly authorization: string | undefined;
    readonly contentType: string | undefined;
  };
  readonly body: string;
};

function captureRequest(request: IncomingMessage): Promise<CapturedRequest> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => {
      resolve({
        method: request.method ?? '',
        url: request.url ?? '',
        headers: {
          accept: request.headers.accept,
          authorization: request.headers.authorization,
          contentType: request.headers['content-type'],
        },
        body: Buffer.concat(chunks).toString('utf8'),
      });
    });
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

describe('task production workflow loopback', () => {
  it('dispatches all five routes with exact wire requests and parses their responses', async () => {
    const captures: CapturedRequest[] = [];
    let responseNumber = 0;
    const loopback = await startLoopback((request, response) => {
      void captureRequest(request).then((captured) => {
        captures.push(captured);
        responseNumber += 1;
        if (responseNumber === 1) {
          response.writeHead(200, { 'content-type': 'application/hal+json' });
          response.end(
            JSON.stringify({
              _embedded: {
                tasks: [
                  {
                    id: 101,
                    group_id: 0,
                    created_by: 0,
                    result: [{ text: 'done' }],
                    additive_task: true,
                  },
                ],
              },
              _links: { self: { href: '/api/v4/tasks' } },
              additive_root: true,
            }),
          );
          return;
        }
        if (responseNumber === 2) {
          response.writeHead(200, { 'content-type': 'application/json' });
          response.end(JSON.stringify({ id: 101, entity_type: 'leads', entity_id: 9001 }));
          return;
        }
        if (responseNumber === 3) {
          response.writeHead(200, { 'content-type': 'application/json' });
          response.end(
            JSON.stringify({ _embedded: { tasks: [{ id: 201, request_id: 'create-1' }] } }),
          );
          return;
        }
        if (responseNumber === 4) {
          response.writeHead(200, { 'content-type': 'application/json' });
          response.end(
            JSON.stringify({ _embedded: { tasks: [{ id: 101, updated_at: 1714694401 }] } }),
          );
          return;
        }
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(
          JSON.stringify({ _embedded: { tasks: [{ id: 101, updated_at: 1714694402 }] } }),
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
      lockDirectory: join(process.cwd(), 'test-output', 't13a-tasks-loopback', randomUUID()),
    });
    const composition = composeTasks(generatedRegistry, transport);
    const executor = createOperationExecutor({
      account,
      registry: composition.registry,
      mutationFieldExtractors: composition.mutationFieldExtractors,
      transport,
      customWorkflowHandlers: composition.customWorkflowHandlers,
      now: () => 0,
      createCorrelationId: () => 'tasks-loopback-correlation',
    });

    try {
      const list = await executor.execute({
        operationId: taskOperationIds.Tasks_list,
        arguments: {
          filter: { entity_type: 'leads', entity_id: 9001, is_completed: false },
          limit: 2,
          order: { complete_till: 'asc' },
          page: 1,
        },
      });
      const get = await executor.execute({
        operationId: taskOperationIds.Tasks_getById,
        arguments: { id: 101 },
      });
      const create = await executor.execute({
        operationId: taskOperationIds.Tasks_create,
        confirmationProvided: true,
        arguments: {
          body: [
            {
              entity_type: 'leads',
              entity_id: 9001,
              task_type_id: 1,
              text: 'Call',
              complete_till: 1714694400,
              request_id: 'create-1',
            },
          ],
        },
      });
      const update = await executor.execute({
        operationId: taskOperationIds.Tasks_update,
        confirmationProvided: true,
        arguments: { body: [{ id: 101, text: 'Updated' }] },
      });
      const updateById = await executor.execute({
        operationId: taskOperationIds.Tasks_updateById,
        confirmationProvided: true,
        arguments: { id: 101, body: { is_completed: true, result: { text: 'done' } } },
      });

      expect(
        [list, get, create, update, updateById].every((item) => item.outcome === 'success'),
      ).toBe(true);
      expect(captures).toEqual([
        {
          method: 'GET',
          url: '/api/v4/tasks?filter%5Bentity_id%5D=9001&filter%5Bentity_type%5D=leads&filter%5Bis_completed%5D=false&limit=2&order%5Bcomplete_till%5D=asc&page=1',
          headers: {
            accept: 'application/json',
            authorization: 'Bearer tasks-loopback-token',
            contentType: undefined,
          },
          body: '',
        },
        {
          method: 'GET',
          url: '/api/v4/tasks/101',
          headers: {
            accept: 'application/json',
            authorization: 'Bearer tasks-loopback-token',
            contentType: undefined,
          },
          body: '',
        },
        {
          method: 'POST',
          url: '/api/v4/tasks',
          headers: {
            accept: 'application/json',
            authorization: 'Bearer tasks-loopback-token',
            contentType: 'application/json',
          },
          body: '[{"entity_type":"leads","entity_id":9001,"task_type_id":1,"text":"Call","complete_till":1714694400,"request_id":"create-1"}]',
        },
        {
          method: 'PATCH',
          url: '/api/v4/tasks',
          headers: {
            accept: 'application/json',
            authorization: 'Bearer tasks-loopback-token',
            contentType: 'application/json',
          },
          body: '[{"id":101,"text":"Updated"}]',
        },
        {
          method: 'PATCH',
          url: '/api/v4/tasks/101',
          headers: {
            accept: 'application/json',
            authorization: 'Bearer tasks-loopback-token',
            contentType: 'application/json',
          },
          body: '{"is_completed":true,"result":{"text":"done"}}',
        },
      ]);
      expect(create).toMatchObject({
        outcome: 'success',
        value: { _embedded: { tasks: [{ id: 201, request_id: 'create-1' }] } },
      });
    } finally {
      loopback.server.close();
      await once(loopback.server, 'close');
    }
  });
});
