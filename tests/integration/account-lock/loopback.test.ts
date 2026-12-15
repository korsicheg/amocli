import { randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { once } from 'node:events';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  EnvironmentCredentialProvider,
  createSingleAccountConfig,
} from '../../../src/account/index.js';
import { SafeHttpTransport, type FetchImplementation } from '../../../src/transport/index.js';

const account = createSingleAccountConfig({ accountId: '12345', subdomain: 'example' });

function requestBytes(request: IncomingMessage): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const chunks: Uint8Array[] = [];
    request.on('data', (chunk: unknown) => {
      if (typeof chunk === 'string') {
        chunks.push(new TextEncoder().encode(chunk));
      } else if (chunk instanceof Uint8Array) {
        chunks.push(new Uint8Array(chunk));
      } else {
        reject(new Error('loopback request body chunk was not bytes'));
      }
    });
    request.on('end', () => {
      const total = chunks.reduce((size, chunk) => size + chunk.byteLength, 0);
      const body = new Uint8Array(total);
      let offset = 0;
      for (const chunk of chunks) {
        body.set(chunk, offset);
        offset += chunk.byteLength;
      }
      resolve(body);
    });
    request.on('error', reject);
  });
}

function startServer(
  handler: (request: IncomingMessage, response: ServerResponse) => Promise<void>,
): Promise<{
  readonly server: ReturnType<typeof createServer>;
  readonly port: number;
}> {
  return new Promise((resolve) => {
    const server = createServer((request, response) => {
      void handler(request, response);
    });
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (address === null || typeof address === 'string')
        throw new Error('loopback server did not bind');
      resolve({ server, port: address.port });
    });
  });
}

describe('loopback transport byte and security harness', () => {
  it('captures exact request bytes and reconstructed credentials on loopback', async () => {
    let receivedPath = '';
    let receivedAuthorization = '';
    let receivedBody: Uint8Array<ArrayBufferLike> = new Uint8Array();
    const harness = await startServer(async (request, response) => {
      receivedPath = request.url ?? '';
      receivedAuthorization = request.headers.authorization ?? '';
      receivedBody = await requestBytes(request);
      response.writeHead(204);
      response.end();
    });
    try {
      const fetchImplementation: FetchImplementation = async (input, init) => {
        const requested = new URL(input);
        return fetch(
          `http://127.0.0.1:${harness.port}${requested.pathname}${requested.search}`,
          init,
        );
      };
      const transport = new SafeHttpTransport({
        account,
        credentials: new EnvironmentCredentialProvider('loopback-secret-123456789'),
        fetch: fetchImplementation,
        lockDirectory: join(process.cwd(), 'test-output', 't05-loopback', randomUUID()),
      });
      const body = new Uint8Array([0, 1, 2, 255]);
      const result = await transport.request({
        method: 'POST',
        path: '/api/v4/leads',
        query: { with: 'contacts' },
        effect: 'create-or-action',
        body,
      });
      expect(result.status).toBe(204);
      expect(receivedPath).toBe('/api/v4/leads?with=contacts');
      expect(receivedAuthorization).toBe('Bearer loopback-secret-123456789');
      expect([...receivedBody]).toEqual([0, 1, 2, 255]);
    } finally {
      harness.server.close();
      await once(harness.server, 'close');
    }
  });

  it('does not dispatch absolute or suffix-confusion targets through a loopback adapter', async () => {
    let dispatches = 0;
    const transport = new SafeHttpTransport({
      account,
      credentials: new EnvironmentCredentialProvider('loopback-secret-123456789'),
      fetch: () => {
        dispatches += 1;
        return Promise.resolve(new Response(null, { status: 204 }));
      },
    });
    await expect(
      transport.request({
        method: 'GET',
        path: 'https://example.amocrm.ru.evil.test/api/v4/account',
        effect: 'read',
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(dispatches).toBe(0);
  });
});
