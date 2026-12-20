import { randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { once } from 'node:events';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createSingleAccountConfig } from '../../../../src/account/index.js';
import type { CredentialMaterial, CredentialProvider } from '../../../../src/contracts/index.js';
import { createOperationExecutor } from '../../../../src/executor/index.js';
import {
  rolesCreateId,
  rolesDeleteByIdId,
  rolesUpdateByIdId,
  composeRolesWrite,
} from '../../../../src/operations/admin/roles-write/index.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import { SafeHttpTransport, type FetchImplementation } from '../../../../src/transport/index.js';

const account = createSingleAccountConfig({ accountId: '12345', subdomain: 'example' });

class SyntheticCredentialProvider implements CredentialProvider {
  describe() {
    return {
      providerType: 'out-of-band' as const,
      name: 'roles-loopback',
      audiences: ['crm-service' as const],
    };
  }

  getCredential(): Promise<CredentialMaterial> {
    return Promise.resolve({
      audience: 'crm-service',
      scheme: 'bearer',
      secret: 'roles-loopback-token',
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

describe('roles-write production loopback', () => {
  it('dispatches exact role mutations through the real transport and executor', async () => {
    const captures: CapturedRequest[] = [];
    let responseNumber = 0;
    const loopback = await startLoopback((request, response) => {
      void captureRequest(request).then((captured) => {
        captures.push(captured);
        responseNumber += 1;
        if (responseNumber === 3) {
          response.writeHead(200, { 'content-type': 'application/json' });
          response.end(JSON.stringify({ _links: {}, _embedded: {} }));
          return;
        }
        response.writeHead(200, { 'content-type': 'application/json' });
        if (responseNumber === 1) {
          response.end(
            JSON.stringify({
              _embedded: {
                roles: [
                  {
                    id: 8,
                    name: 'Manager',
                    rights: { future_privilege: { enabled: true } },
                    request_id: '0',
                  },
                ],
              },
              _links: {},
            }),
          );
          return;
        }
        response.end(
          JSON.stringify({
            id: 8,
            name: 'Updated manager',
            rights: { future_privilege: { enabled: false } },
            _embedded: { users: [] },
            _links: {},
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
      lockDirectory: join(process.cwd(), 'test-output', 't18d-roles-loopback', randomUUID()),
    });
    const composition = composeRolesWrite(generatedRegistry, transport);
    const executor = createOperationExecutor({
      account,
      registry: composition.registry,
      mutationFieldExtractors: composition.mutationFieldExtractors,
      transport,
      customWorkflowHandlers: composition.customWorkflowHandlers,
      now: () => 0,
      createCorrelationId: () => 'roles-loopback-correlation',
    });

    try {
      const denied = await executor.execute({
        operationId: rolesCreateId,
        arguments: { body: [{ name: 'Manager' }] },
      });
      expect(denied).toMatchObject({ outcome: 'error', error: { code: 'POLICY_DENIED' } });
      expect(captures).toHaveLength(0);

      const created = await executor.execute({
        operationId: rolesCreateId,
        confirmationProvided: true,
        arguments: { body: [{ name: 'Manager', rights: { future_privilege: { enabled: true } } }] },
      });
      const updated = await executor.execute({
        operationId: rolesUpdateByIdId,
        confirmationProvided: true,
        arguments: {
          id: 8,
          body: { name: 'Updated manager', rights: { future_privilege: { enabled: false } } },
        },
      });
      const removed = await executor.execute({
        operationId: rolesDeleteByIdId,
        confirmationProvided: true,
        arguments: { id: 8 },
      });

      expect([created, updated, removed].every((item) => item.outcome === 'success')).toBe(true);
      expect(captures).toEqual([
        {
          method: 'POST',
          url: '/api/v4/roles',
          authorization: 'Bearer roles-loopback-token',
          accept: 'application/json',
          contentType: 'application/json',
          body: '[{"name":"Manager","rights":{"future_privilege":{"enabled":true}}}]',
        },
        {
          method: 'PATCH',
          url: '/api/v4/roles/8',
          authorization: 'Bearer roles-loopback-token',
          accept: 'application/json',
          contentType: 'application/json',
          body: '{"name":"Updated manager","rights":{"future_privilege":{"enabled":false}}}',
        },
        {
          method: 'DELETE',
          url: '/api/v4/roles/8',
          authorization: 'Bearer roles-loopback-token',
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
