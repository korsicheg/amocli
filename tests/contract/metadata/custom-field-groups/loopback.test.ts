import { randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage } from 'node:http';
import { once } from 'node:events';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createSingleAccountConfig } from '../../../../src/account/index.js';
import type { CredentialMaterial, CredentialProvider } from '../../../../src/contracts/index.js';
import {
  customFieldGroupsCreateId,
  customFieldGroupsDeleteByIdId,
  customFieldGroupsGetByIdId,
  customFieldGroupsListId,
  customFieldGroupsUpdateByIdId,
  composeCustomFieldGroupsRegistry,
  createCustomFieldGroupsWorkflowHandlers,
} from '../../../../src/operations/metadata/custom-field-groups/index.js';
import {
  currenciesGetId,
  composeCurrenciesRegistry,
  createCurrenciesWorkflowHandlers,
} from '../../../../src/operations/metadata/currencies/index.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import { SafeHttpTransport, type FetchImplementation } from '../../../../src/transport/index.js';

const account = createSingleAccountConfig({ accountId: '12345', subdomain: 'example' });

type WireRequest = {
  readonly method: string;
  readonly url: string;
  readonly body: string;
};

function captureRequest(request: IncomingMessage): Promise<WireRequest> {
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

class LoopbackCredentialProvider implements CredentialProvider {
  describe() {
    return {
      providerType: 'out-of-band' as const,
      name: 't14d-loopback',
      audiences: ['crm-service' as const],
    };
  }

  getCredential(): Promise<CredentialMaterial> {
    return Promise.resolve({
      audience: 'crm-service',
      scheme: 'bearer',
      secret: 't14d-loopback-secret',
    });
  }
}

function startServer(captures: WireRequest[]): Promise<{
  readonly server: ReturnType<typeof createServer>;
  readonly port: number;
}> {
  return new Promise((resolve) => {
    const server = createServer((request, response) => {
      void captureRequest(request).then((captured) => {
        captures.push(captured);
        const url = new URL(captured.url, 'http://127.0.0.1');
        if (
          captured.method === 'GET' &&
          (url.pathname === '/api/v4/leads/custom_fields/groups' ||
            url.pathname === '/api/v4/catalogs/42/custom_fields/groups')
        ) {
          response.writeHead(200, { 'content-type': 'application/json' });
          response.end(
            JSON.stringify({
              _embedded: { groups: [{ id: 42, name: 'Finance', sort: 10, is_predefined: false }] },
            }),
          );
          return;
        }
        if (
          captured.method === 'GET' &&
          url.pathname === '/api/v4/contacts/custom_fields/groups/42'
        ) {
          response.writeHead(200, { 'content-type': 'application/json' });
          response.end(JSON.stringify({ id: 42, name: 'Finance', sort: 10, is_predefined: false }));
          return;
        }
        if (
          captured.method === 'PATCH' &&
          url.pathname === '/api/v4/companies/custom_fields/groups/42'
        ) {
          response.writeHead(200, { 'content-type': 'application/json' });
          response.end(JSON.stringify({ id: 42 }));
          return;
        }
        if (
          captured.method === 'POST' &&
          url.pathname === '/api/v4/customers/custom_fields/groups'
        ) {
          const body = JSON.parse(captured.body) as readonly { readonly request_id?: string }[];
          response.writeHead(200, { 'content-type': 'application/json' });
          response.end(
            JSON.stringify({
              _embedded: { groups: [{ id: 43, name: 'New', request_id: body[0]?.request_id }] },
            }),
          );
          return;
        }
        if (
          captured.method === 'DELETE' &&
          url.pathname === '/api/v4/contacts/custom_fields/groups/44'
        ) {
          response.writeHead(204);
          response.end();
          return;
        }
        if (captured.method === 'GET' && url.pathname === '/api/v4/currencies') {
          response.writeHead(200, { 'content-type': 'application/hal+json' });
          response.end(
            JSON.stringify({
              _embedded: { currencies: [{ code: 'RUB' }] },
              _links: { self: { href: captured.url } },
              _page: 2,
            }),
          );
          return;
        }
        response.writeHead(500, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ error: 'unexpected loopback request' }));
      });
    });
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (address === null || typeof address === 'string')
        throw new Error('loopback server did not bind');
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
  it('dispatches all six operations through SafeHttpTransport and validates every result', async () => {
    const captures: WireRequest[] = [];
    const harness = await startServer(captures);
    const transport = new SafeHttpTransport({
      account,
      credentials: new LoopbackCredentialProvider(),
      fetch: fetchThroughLoopback(harness.port),
      lockDirectory: join(process.cwd(), 'test-output', 't14d-loopback', randomUUID()),
    });
    const groupRegistry = composeCustomFieldGroupsRegistry(generatedRegistry);
    const currencyRegistry = composeCurrenciesRegistry(generatedRegistry);
    const groupHandlers = createCustomFieldGroupsWorkflowHandlers(
      transport,
      undefined,
      groupRegistry,
    );
    const currencyHandlers = createCurrenciesWorkflowHandlers(
      transport,
      undefined,
      currencyRegistry,
    );
    let observations = 0;
    const observer = {
      onDispatch: () => {
        observations += 1;
      },
    };
    const signal = new AbortController().signal;
    const executeGroup = (operationId: string, argumentsValue: unknown) =>
      groupHandlers[operationId]!({
        operation: groupRegistry.operations[operationId]!,
        arguments: argumentsValue,
        accountId: '12345',
        signal,
        observer,
      });
    const executeCurrency = () =>
      currencyHandlers[currenciesGetId]!({
        operation: currencyRegistry.operations[currenciesGetId]!,
        arguments: { limit: 50, page: 2 },
        accountId: '12345',

        signal,
        observer,
      });

    try {
      const results = [
        await executeGroup(customFieldGroupsListId, { entity_type: 'catalogs:42' }),

        await executeGroup(customFieldGroupsGetByIdId, { entity_type: 'contacts', id: 42 }),
        await executeGroup(customFieldGroupsUpdateByIdId, {
          entity_type: 'companies',
          id: 42,
          body: { name: 'Updated' },
        }),
        await executeGroup(customFieldGroupsCreateId, {
          entity_type: 'customers',
          body: [{ name: 'New' }],
        }),
        await executeGroup(customFieldGroupsDeleteByIdId, { entity_type: 'contacts', id: 44 }),
        await executeCurrency(),
      ];
      expect(results.every((item) => item.result.outcome === 'success')).toBe(true);
      expect(observations).toBe(6);
      expect(captures).toHaveLength(6);
      expect(captures.map(({ method, url }) => `${method} ${url}`)).toEqual([
        'GET /api/v4/catalogs/42/custom_fields/groups',

        'GET /api/v4/contacts/custom_fields/groups/42',
        'PATCH /api/v4/companies/custom_fields/groups/42',
        'POST /api/v4/customers/custom_fields/groups',
        'DELETE /api/v4/contacts/custom_fields/groups/44',
        'GET /api/v4/currencies?limit=50&page=2',
      ]);
      expect(JSON.parse(captures[3]!.body)).toEqual([{ name: 'New', request_id: 'amocli-t14d-1' }]);
    } finally {
      harness.server.close();
      await once(harness.server, 'close');
    }
  });
});
