import { randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { once } from 'node:events';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createSingleAccountConfig } from '../../../../src/account/index.js';
import type { CredentialMaterial, CredentialProvider } from '../../../../src/contracts/index.js';
import { createOperationExecutor } from '../../../../src/executor/index.js';
import {
  pipelinesCreateId,
  pipelinesDeleteByIdId,
  pipelinesUpdateId,
  pipelinesUpdateByIdId,
  composePipelines,
} from '../../../../src/operations/metadata/pipelines/index.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import { SafeHttpTransport, type FetchImplementation } from '../../../../src/transport/index.js';

const account = createSingleAccountConfig({ accountId: '12345', subdomain: 'example' });

class SyntheticCredentialProvider implements CredentialProvider {
  describe() {
    return {
      providerType: 'out-of-band' as const,
      name: 'pipelines-loopback',
      audiences: ['crm-service' as const],
    };
  }

  getCredential(): Promise<CredentialMaterial> {
    return Promise.resolve({
      audience: 'crm-service',
      scheme: 'bearer',
      secret: 'pipelines-loopback-token',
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

describe('pipeline mutation production workflow loopback', () => {
  it('dispatches all four routes with exact wire requests, correlation, and DELETE 204', async () => {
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
              _embedded: {
                pipelines: [{ id: 101, request_id: 'amocli-t14a-1', updated_at: 1714694400 }],
              },
              _links: {},
            }),
          );
          return;
        }
        if (responseNumber === 2) {
          response.writeHead(200, { 'content-type': 'application/json' });
          response.end(JSON.stringify({ id: 101, updated_at: 1714694401, _links: {} }));
          return;
        }
        if (responseNumber === 3) {
          response.writeHead(200, { 'content-type': 'application/json' });
          response.end(
            JSON.stringify({
              _embedded: { pipelines: [{ id: 201, request_id: 'amocli-t14a-1' }] },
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
      lockDirectory: join(process.cwd(), 'test-output', 't14a-pipelines-loopback', randomUUID()),
    });
    const composition = composePipelines(generatedRegistry, transport);
    const executor = createOperationExecutor({
      account,
      registry: composition.registry,
      mutationFieldExtractors: composition.mutationFieldExtractors,
      transport,
      customWorkflowHandlers: composition.customWorkflowHandlers,
      now: () => 0,
      createCorrelationId: () => 'pipelines-loopback-correlation',
    });

    try {
      const update = await executor.execute({
        operationId: pipelinesUpdateId,
        confirmationProvided: true,
        arguments: { body: [{ id: 101, name: 'Sales' }] },
      });
      const updateById = await executor.execute({
        operationId: pipelinesUpdateByIdId,
        confirmationProvided: true,
        arguments: { id: 101, body: { name: 'Sales v2' } },
      });
      const create = await executor.execute({
        operationId: pipelinesCreateId,
        confirmationProvided: true,
        arguments: {
          body: [{ name: 'New sales', sort: 1, is_main: true, is_unsorted_on: true }],
        },
      });
      const remove = await executor.execute({
        operationId: pipelinesDeleteByIdId,
        confirmationProvided: true,
        arguments: { id: 201 },
      });

      expect([update, updateById, create, remove].every((item) => item.outcome === 'success')).toBe(
        true,
      );
      expect(captures).toEqual([
        {
          method: 'PATCH',
          url: '/api/v4/leads/pipelines',
          headers: {
            accept: 'application/json',
            authorization: 'Bearer pipelines-loopback-token',
            contentType: 'application/json',
          },
          body: '[{"id":101,"name":"Sales","request_id":"amocli-t14a-1"}]',
        },
        {
          method: 'PATCH',
          url: '/api/v4/leads/pipelines/101',
          headers: {
            accept: 'application/json',
            authorization: 'Bearer pipelines-loopback-token',
            contentType: 'application/json',
          },
          body: '{"name":"Sales v2"}',
        },
        {
          method: 'POST',
          url: '/api/v4/leads/pipelines',
          headers: {
            accept: 'application/json',
            authorization: 'Bearer pipelines-loopback-token',
            contentType: 'application/json',
          },
          body: '[{"name":"New sales","sort":1,"is_main":true,"is_unsorted_on":true,"request_id":"amocli-t14a-1"}]',
        },
        {
          method: 'DELETE',
          url: '/api/v4/leads/pipelines/201',
          headers: {
            accept: 'application/json',
            authorization: 'Bearer pipelines-loopback-token',
            contentType: undefined,
          },
          body: '',
        },
      ]);
      expect(remove).toMatchObject({ outcome: 'success' });
    } finally {
      loopback.server.close();
      await once(loopback.server, 'close');
    }
  });
});
