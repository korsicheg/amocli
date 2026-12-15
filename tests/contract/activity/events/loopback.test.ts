import { randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { once } from 'node:events';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createSingleAccountConfig } from '../../../../src/account/index.js';
import type { CredentialMaterial, CredentialProvider } from '../../../../src/contracts/index.js';
import { createOperationExecutor } from '../../../../src/executor/index.js';
import {
  composeEvents,
  eventOperationIds,
} from '../../../../src/operations/activity/events/index.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import { SafeHttpTransport, type FetchImplementation } from '../../../../src/transport/index.js';

const account = createSingleAccountConfig({ accountId: '12345', subdomain: 'example' });

class SyntheticCredentialProvider implements CredentialProvider {
  describe() {
    return {
      providerType: 'out-of-band' as const,
      name: 'events-loopback',
      audiences: ['crm-service' as const],
    };
  }

  getCredential(): Promise<CredentialMaterial> {
    return Promise.resolve({
      audience: 'crm-service',
      scheme: 'bearer',
      secret: 'events-loopback-token',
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

describe('event production workflow loopback', () => {
  it('dispatches all three routes with exact wire requests, safe retry, HAL, and empty-safe parsing', async () => {
    const captures: CapturedRequest[] = [];
    let responseNumber = 0;
    const event = {
      id: '01pz58t6p04ymgsgfbmfyfy1mf',
      type: 'entity_responsible_changed',
      entity_id: 9001,
      entity_type: 'lead',
      created_by: 0,
      created_at: 1888888888,
      account_id: 17079858,
      value_after: [],
      value_before: [],
      _links: { self: { href: '/api/v4/events/01pz58t6p04ymgsgfbmfyfy1mf' } },
      _embedded: { entity: { id: 9001 } },
      additive_event: true,
    };
    const loopback = await startLoopback((request, response) => {
      void captureRequest(request).then((captured) => {
        captures.push(captured);
        responseNumber += 1;
        if (responseNumber === 1) {
          response.writeHead(503, { 'content-type': 'application/problem+json' });
          response.end(JSON.stringify({ title: 'retry me' }));
          return;
        }
        if (responseNumber === 2) {
          response.writeHead(200, { 'content-type': 'application/hal+json' });
          response.end(
            JSON.stringify({
              _page: 1,
              _links: { self: { href: '/api/v4/events' } },
              _embedded: { events: [event] },
            }),
          );
          return;
        }
        if (responseNumber === 3) {
          response.writeHead(200, { 'content-type': 'application/hal+json' });
          response.end(JSON.stringify(event));
          return;
        }
        response.writeHead(200, { 'content-type': 'application/hal+json' });
        response.end(
          JSON.stringify({
            _total_items: 1,
            _links: { self: { href: '/api/v4/events/types?language_code=ru' } },
            _embedded: {
              events_types: [{ key: 'sale_field_changed', type: 1, lang: 'Бюджет изменен' }],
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
      lockDirectory: join(process.cwd(), 'test-output', 't13b-events-loopback', randomUUID()),
    });
    const composition = composeEvents(generatedRegistry, transport);
    const executor = createOperationExecutor({
      account,
      registry: composition.registry,
      transport,
      customWorkflowHandlers: composition.customWorkflowHandlers,
      now: () => 0,
      createCorrelationId: () => 'events-loopback-correlation',
    });

    try {
      const list = await executor.execute({
        operationId: eventOperationIds.Events_list,
        arguments: {
          filter: {
            entity: 'lead',
            entity_id: [9001],
            type: 'entity_responsible_changed',
            created_at: { from: 1888888800, to: 1888888899 },
            value_after: { responsible_user_id: ['3231', '412314'] },
          },
          limit: 2,
          page: 1,
          with: 'lead_name',
        },
      });
      const get = await executor.execute({
        operationId: eventOperationIds.Events_getById,
        arguments: { id: '01pz58t6p04ymgsgfbmfyfy1mf', with: 'contacts' },
      });
      const types = await executor.execute({
        operationId: eventOperationIds.Events_listTypes,
        arguments: { language_code: 'ru' },
      });

      expect([list, get, types].every((item) => item.outcome === 'success')).toBe(true);
      expect(list).toMatchObject({ outcome: 'success', value: { _embedded: { events: [event] } } });
      expect(get).toMatchObject({ outcome: 'success', value: event });
      expect(types).toMatchObject({
        outcome: 'success',
        value: { _embedded: { events_types: [{ key: 'sale_field_changed', type: 1 }] } },
      });
      expect(captures).toEqual([
        {
          method: 'GET',
          url: '/api/v4/events?filter%5Bcreated_at%5D%5Bfrom%5D=1888888800&filter%5Bcreated_at%5D%5Bto%5D=1888888899&filter%5Bentity%5D=lead&filter%5Bentity_id%5D%5B%5D=9001&filter%5Btype%5D=entity_responsible_changed&filter%5Bvalue_after%5D%5Bresponsible_user_id%5D=3231%2C412314&limit=2&page=1&with=lead_name',
          headers: {
            accept: 'application/hal+json',
            authorization: 'Bearer events-loopback-token',
            contentType: undefined,
          },
          body: '',
        },
        {
          method: 'GET',
          url: '/api/v4/events?filter%5Bcreated_at%5D%5Bfrom%5D=1888888800&filter%5Bcreated_at%5D%5Bto%5D=1888888899&filter%5Bentity%5D=lead&filter%5Bentity_id%5D%5B%5D=9001&filter%5Btype%5D=entity_responsible_changed&filter%5Bvalue_after%5D%5Bresponsible_user_id%5D=3231%2C412314&limit=2&page=1&with=lead_name',
          headers: {
            accept: 'application/hal+json',
            authorization: 'Bearer events-loopback-token',
            contentType: undefined,
          },
          body: '',
        },
        {
          method: 'GET',
          url: '/api/v4/events/01pz58t6p04ymgsgfbmfyfy1mf?with=contacts',
          headers: {
            accept: 'application/hal+json',
            authorization: 'Bearer events-loopback-token',
            contentType: undefined,
          },
          body: '',
        },
        {
          method: 'GET',
          url: '/api/v4/events/types?language_code=ru',
          headers: {
            accept: 'application/hal+json',
            authorization: 'Bearer events-loopback-token',
            contentType: undefined,
          },
          body: '',
        },
      ]);
    } finally {
      loopback.server.close();
      await once(loopback.server, 'close');
    }
  });
});
