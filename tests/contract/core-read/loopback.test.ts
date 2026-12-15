import { randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { once } from 'node:events';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createSingleAccountConfig } from '../../../src/account/index.js';
import { operationIdentityFromId } from '../../../src/contracts/operation.js';
import type { CredentialMaterial, CredentialProvider } from '../../../src/contracts/index.js';
import { createOperationExecutor } from '../../../src/executor/index.js';
import {
  composeCoreRead,
  coreReadOperationDefinitions,
  type CoreReadOperationDefinition,
} from '../../../src/operations/core-read/index.js';
import { generatedRegistry } from '../../../src/registry/generated/registry.js';
import { SafeHttpTransport, type FetchImplementation } from '../../../src/transport/index.js';

const account = createSingleAccountConfig({ accountId: '12345', subdomain: 'example' });
const definitions = Object.values(coreReadOperationDefinitions);

function definition(path: string): CoreReadOperationDefinition {
  const item = definitions.find((candidate) => operationIdentityFromId(candidate.id).path === path);
  if (item === undefined) throw new Error(`missing definition ${path}`);
  return item;
}

const accountOperation = definition('/api/v4/account');
const leadListOperation = definition('/api/v4/leads');
const leadGetOperation = definition('/api/v4/leads/{id}');

class SyntheticCredentialProvider implements CredentialProvider {
  describe() {
    return {
      providerType: 'out-of-band' as const,
      name: 'synthetic-loopback',
      audiences: ['crm-service' as const],
    };
  }

  getCredential(): Promise<CredentialMaterial> {
    return Promise.resolve({
      audience: 'crm-service',
      scheme: 'bearer',
      secret: 'synthetic-loopback-token',
    });
  }
}

type CapturedRequest = {
  readonly method: string;
  readonly url: string;
  readonly headers: Record<string, string | undefined>;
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

describe('core read loopback workflow handlers', () => {
  it('uses exported handlers for deep filters, scalar paths, HAL, errors, 204, and empty responses', async () => {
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
                leads: [{ id: 101, name: null, additive_field: 'fixture-only' }],
              },
              _links: { self: { href: '/api/v4/leads' } },
              _page: 2,
              additive_root: true,
            }),
          );
          return;
        }
        if (responseNumber === 2) {
          response.writeHead(401, { 'content-type': 'application/json' });
          response.end(JSON.stringify({ error: 'synthetic authentication failure' }));
          return;
        }
        if (responseNumber === 3) {
          response.writeHead(204);
          response.end();
          return;
        }
        response.writeHead(200, { 'content-type': 'application/json' });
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
      lockDirectory: join(process.cwd(), 'test-output', 't10-core-read-loopback', randomUUID()),
    });
    const composition = composeCoreRead(generatedRegistry, transport);
    const executor = createOperationExecutor({
      account,
      registry: composition.registry,
      transport,
      customWorkflowHandlers: composition.customWorkflowHandlers,
      now: () => 0,
      createCorrelationId: () => 't10-core-read-correlation',
    });

    try {
      const list = await executor.execute({
        operationId: leadListOperation.id,
        arguments: {
          filter: { id: 101, responsible_user_id: [4, 5] },
          limit: 50,
          order: { id: 'desc' },
          page: 2,
          with: 'contacts',
        },
      });
      const get = await executor.execute({
        operationId: leadGetOperation.id,
        arguments: { id: 101, with: 'contacts' },
      });
      const accountResult = await executor.execute({
        operationId: accountOperation.id,
        arguments: { with: 'users_groups' },
      });
      const empty = await executor.execute({
        operationId: leadListOperation.id,
        arguments: {},
      });

      expect(list).toMatchObject({
        outcome: 'success',
        value: {
          _embedded: { leads: [{ id: 101, name: null, additive_field: 'fixture-only' }] },
          _page: 2,
          additive_root: true,
        },
      });
      expect(get).toMatchObject({
        outcome: 'error',
        error: { code: 'AUTHENTICATION_ERROR', status: 401 },
      });
      expect(accountResult).toMatchObject({ outcome: 'success' });
      expect(accountResult).not.toHaveProperty('value');
      expect(empty).toMatchObject({ outcome: 'success' });
      expect(empty).not.toHaveProperty('value');
      expect(captures).toHaveLength(4);
      expect(captures[0]).toEqual({
        method: 'GET',
        url: '/api/v4/leads?filter%5Bid%5D=101&filter%5Bresponsible_user_id%5D=4&filter%5Bresponsible_user_id%5D=5&limit=50&order%5Bid%5D=desc&page=2&with=contacts',
        headers: {
          accept: 'application/json',
          authorization: 'Bearer synthetic-loopback-token',
          contentType: undefined,
        },
        body: '',
      });
      expect(captures[1]).toMatchObject({
        method: 'GET',
        url: '/api/v4/leads/101?with=contacts',
        body: '',
      });
      expect(captures[2]).toMatchObject({
        method: 'GET',
        url: '/api/v4/account?with=users_groups',
        body: '',
      });
      expect(captures[3]).toEqual({
        method: 'GET',
        url: '/api/v4/leads',
        headers: {
          accept: 'application/json',
          authorization: 'Bearer synthetic-loopback-token',
          contentType: undefined,
        },
        body: '',
      });
    } finally {
      loopback.server.close();
      await once(loopback.server, 'close');
    }
  });
});
