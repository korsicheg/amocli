import { randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { once } from 'node:events';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createSingleAccountConfig } from '../../../../src/account/index.js';
import type { CredentialMaterial, CredentialProvider } from '../../../../src/contracts/index.js';
import { createOperationExecutor } from '../../../../src/executor/index.js';
import {
  composeCustomFields,
  customFieldsCreateId,
  customFieldsDeleteByIdId,
  customFieldsGetByIdId,
  customFieldsListId,
  customFieldsUpdateByIdId,
  customFieldsUpdateId,
} from '../../../../src/operations/metadata/custom-fields/index.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import { SafeHttpTransport, type FetchImplementation } from '../../../../src/transport/index.js';

const account = createSingleAccountConfig({ accountId: '12345', subdomain: 'example' });

class SyntheticCredentialProvider implements CredentialProvider {
  describe() {
    return {
      providerType: 'out-of-band' as const,
      name: 'custom-fields-loopback',
      audiences: ['crm-service' as const],
    };
  }

  getCredential(): Promise<CredentialMaterial> {
    return Promise.resolve({
      audience: 'crm-service',
      scheme: 'bearer',
      secret: 'custom-fields-loopback-token',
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

describe('custom-field lifecycle production loopback', () => {
  it('dispatches all six routes with golden requests, one safe read retry, correlation, and delete 204', async () => {
    const captures: CapturedRequest[] = [];
    let responseNumber = 0;
    const field = {
      id: 101,
      name: 'Budget',
      type: 'numeric',
      code: 'BUDGET',
      enums: null,
      settings: null,
      entity_type: 'leads',
      group_id: null,
      is_deletable: true,
      is_visible: true,
      is_required: false,
      is_multiple: false,
      request_id: 'create-1',
      additive_field: true,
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
              _page: 3,
              _links: { self: { href: '/api/v4/leads/custom_fields?limit=2&page=3' } },
              _embedded: { custom_fields: [field] },
              additive_root: true,
            }),
          );
          return;
        }
        if (responseNumber === 3) {
          response.writeHead(200, { 'content-type': 'application/hal+json' });
          response.end(JSON.stringify({ ...field, id: 42, entity_type: 'contacts' }));
          return;
        }
        if (responseNumber === 4) {
          response.writeHead(200, { 'content-type': 'application/hal+json' });
          response.end(
            JSON.stringify({
              _embedded: {
                custom_fields: [
                  { ...field, id: 101, request_id: '0' },
                  { ...field, id: 102, request_id: '1' },
                ],
              },
            }),
          );
          return;
        }
        if (responseNumber === 5) {
          response.writeHead(200, { 'content-type': 'application/hal+json' });
          response.end(JSON.stringify({ _embedded: { custom_fields: [{ ...field, id: 103 }] } }));
          return;
        }
        if (responseNumber === 6) {
          response.writeHead(201, { 'content-type': 'application/hal+json' });
          response.end(
            JSON.stringify({
              _embedded: { custom_fields: [{ ...field, id: 104, request_id: 'create-1' }] },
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
      lockDirectory: join(
        process.cwd(),
        'test-output',
        't14c-custom-fields-loopback',
        randomUUID(),
      ),
    });
    const composition = composeCustomFields(generatedRegistry, transport);
    const executor = createOperationExecutor({
      account,
      registry: composition.registry,
      mutationFieldExtractors: composition.mutationFieldExtractors,
      transport,
      customWorkflowHandlers: composition.customWorkflowHandlers,
      now: () => 0,
      createCorrelationId: () => 'custom-fields-loopback-correlation',
    });

    try {
      const list = await executor.execute({
        operationId: customFieldsListId,
        arguments: { entity_type: 'leads', limit: 2, page: 3 },
      });
      const get = await executor.execute({
        operationId: customFieldsGetByIdId,
        arguments: { entity_type: 'contacts', id: 42 },
      });
      const update = await executor.execute({
        operationId: customFieldsUpdateId,
        confirmationProvided: true,
        arguments: {
          entity_type: 'leads',
          body: [
            { id: 101, name: 'Updated' },
            { id: 102, sort: 2 },
          ],
        },
      });
      const updateById = await executor.execute({
        operationId: customFieldsUpdateByIdId,
        confirmationProvided: true,
        arguments: { entity_type: 'companies', id: 103, body: { name: 'One' } },
      });
      const create = await executor.execute({
        operationId: customFieldsCreateId,
        confirmationProvided: true,
        arguments: {
          entity_type: 'customers',
          body: [{ request_id: 'create-1', name: 'New', type: 'text' }],
        },
      });
      const remove = await executor.execute({
        operationId: customFieldsDeleteByIdId,
        confirmationProvided: true,
        arguments: { entity_type: 'contacts', id: 104 },
      });

      expect(list).toMatchObject({ outcome: 'success' });
      expect(get).toMatchObject({ outcome: 'success' });
      expect(update).toMatchObject({
        outcome: 'success',
        value: { _embedded: { custom_fields: [{ id: 101 }, { id: 102 }] } },
      });
      expect(updateById).toMatchObject({ outcome: 'success' });
      expect(create).toMatchObject({
        outcome: 'success',
        value: { _embedded: { custom_fields: [{ id: 104 }] } },
      });
      expect(remove).toMatchObject({ outcome: 'success' });
      expect(captures).toEqual([
        {
          method: 'GET',
          url: '/api/v4/leads/custom_fields?limit=2&page=3',
          accept: 'application/hal+json',
          authorization: 'Bearer custom-fields-loopback-token',
          contentType: undefined,
          body: '',
        },
        {
          method: 'GET',
          url: '/api/v4/leads/custom_fields?limit=2&page=3',
          accept: 'application/hal+json',
          authorization: 'Bearer custom-fields-loopback-token',
          contentType: undefined,
          body: '',
        },
        {
          method: 'GET',
          url: '/api/v4/contacts/custom_fields/42',
          accept: 'application/hal+json',
          authorization: 'Bearer custom-fields-loopback-token',
          contentType: undefined,
          body: '',
        },
        {
          method: 'PATCH',
          url: '/api/v4/leads/custom_fields',
          accept: 'application/hal+json',
          authorization: 'Bearer custom-fields-loopback-token',
          contentType: 'application/json',
          body: '[{"id":101,"name":"Updated"},{"id":102,"sort":2}]',
        },
        {
          method: 'PATCH',
          url: '/api/v4/companies/custom_fields/103',
          accept: 'application/hal+json',
          authorization: 'Bearer custom-fields-loopback-token',
          contentType: 'application/json',
          body: '{"name":"One"}',
        },
        {
          method: 'POST',
          url: '/api/v4/customers/custom_fields',
          accept: 'application/hal+json',
          authorization: 'Bearer custom-fields-loopback-token',
          contentType: 'application/json',
          body: '[{"request_id":"create-1","name":"New","type":"text"}]',
        },
        {
          method: 'DELETE',
          url: '/api/v4/contacts/custom_fields/104',
          accept: 'application/json',
          authorization: 'Bearer custom-fields-loopback-token',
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
