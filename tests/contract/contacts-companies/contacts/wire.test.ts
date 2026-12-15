import { describe, expect, it } from 'vitest';
import { createSingleAccountConfig } from '../../../../src/account/index.js';
import type { ExecutorTransport } from '../../../../src/executor/types.js';
import {
  compileContactRequest,
  composeContacts,
  contactsCreateId,
  contactsUpdateByIdId,
  contactsUpdateId,
  createContactWorkflowHandlers,
  parseContactResponse,
} from '../../../../src/operations/contacts-companies/contacts/index.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import type {
  BoundedHttpResponse,
  TransportDispatchObserver,
  TransportRequest,
} from '../../../../src/transport/client.js';

const account = createSingleAccountConfig({ accountId: '12345', subdomain: 'example' });
const signal = new AbortController().signal;

function response(
  value: unknown,
  status = 200,
  contentType = 'application/hal+json',
): BoundedHttpResponse {
  const body = new TextEncoder().encode(JSON.stringify(value));
  return {
    status,
    statusText: status === 200 ? 'OK' : 'Bad Request',
    headers: new Headers({ 'content-type': contentType }),
    url: 'https://example.amocrm.com/api/v4/contacts',
    body,
    attempts: 1,
    text: () => new TextDecoder().decode(body),
    json: () => JSON.parse(new TextDecoder().decode(body)) as unknown,
  };
}

function captureTransport(
  result: BoundedHttpResponse,
  captures: TransportRequest[],
): ExecutorTransport {
  return {
    request: (request, observer?: TransportDispatchObserver) => {
      captures.push(request);
      observer?.onDispatch();
      return Promise.resolve(result);
    },
  };
}

describe('contact mutation wire workflows', () => {
  it('emits exact methods, paths, headers, root-array bytes, and no retry policy', () => {
    const createBody = [
      {
        name: 'Ada Lovelace',
        first_name: 'Ada',
        last_name: 'Lovelace',
        responsible_user_id: 0,
        custom_fields_values: [{ field_code: 'PHONE', values: [{ value: '+1 555 0100' }] }],
        _embedded: {
          tags: [{ name: 'vip' }],
        },
      },
    ];
    const create = compileContactRequest(
      contactsCreateId,
      { body: createBody },
      account.identity.accountId,
      signal,
    );
    expect(create).toEqual({
      accountId: '12345',
      method: 'POST',
      path: '/api/v4/contacts',
      effect: 'create-or-action',
      operationId: contactsCreateId,
      headers: { accept: 'application/hal+json', 'content-type': 'application/json' },

      body: JSON.stringify(createBody),
      signal,
    });
    expect(create.retryPolicy).toBeUndefined();

    const updateBody = [{ id: 101, name: 'Updated', tags_to_add: [{ name: 'customer' }] }];
    const update = compileContactRequest(
      contactsUpdateId,
      { body: updateBody },
      account.identity.accountId,
      signal,
    );
    expect(update).toEqual({
      accountId: '12345',
      method: 'PATCH',
      path: '/api/v4/contacts',
      effect: 'update',
      operationId: contactsUpdateId,
      headers: { accept: 'application/hal+json', 'content-type': 'application/json' },

      body: JSON.stringify(updateBody),
      signal,
    });

    const singleBody = { name: 'Updated', custom_fields_values: null };
    const single = compileContactRequest(
      contactsUpdateByIdId,
      { id: 101, body: singleBody },
      account.identity.accountId,
      signal,
    );
    expect(single).toEqual({
      accountId: '12345',
      method: 'PATCH',
      path: '/api/v4/contacts/101',
      effect: 'update',
      operationId: contactsUpdateByIdId,
      headers: { accept: 'application/hal+json', 'content-type': 'application/json' },

      body: JSON.stringify(singleBody),
      signal,
    });
  });

  it('uses custom workflows for all three routes and preserves route-specific response projections', async () => {
    const captures: TransportRequest[] = [];
    const composition = composeContacts(
      generatedRegistry,
      captureTransport(
        response({ _embedded: { contacts: [{ id: 101, request_id: 'create-1' }] } }),
        captures,
      ),
    );
    const handlers = createContactWorkflowHandlers(
      {
        request: (request, observer) => {
          captures.push(request);
          observer?.onDispatch();
          return Promise.resolve(
            request.method === 'POST'
              ? response({ _embedded: { contacts: [{ id: 101, request_id: 'create-1' }] } })
              : request.operationId === contactsUpdateByIdId
                ? response({ id: 101, updated_at: 1714694400 })
                : response({ _embedded: { contacts: [{ id: 101, updated_at: 1714694400 }] } }),
          );
        },
      },
      undefined,
      composition.registry,
    );
    const operationIds = [contactsCreateId, contactsUpdateId, contactsUpdateByIdId] as const;
    const argumentsByOperation = [
      {
        body: [
          {
            request_id: 'create-1',
            _embedded: { tags: [{ name: 'vip' }] },
          },
        ],
      },
      { body: [{ id: 101, name: 'Acme' }] },
      { id: 101, body: { name: 'Acme' } },
    ] as const;
    for (const [index, operationId] of operationIds.entries()) {
      const operation = composition.registry.operations[operationId];
      if (operation === undefined) throw new Error('composed contact operation missing');
      const output = await handlers[operationId]?.({
        operation,
        arguments: argumentsByOperation[index],
        accountId: account.identity.accountId,
        signal,
        observer: { onDispatch: () => undefined },
      });
      expect(output?.result.outcome).toBe('success');
      expect(output?.dispatched).toBe(true);
    }
    expect(captures).toHaveLength(3);
    expect(captures.map((request) => [request.method, request.path])).toEqual([
      ['POST', '/api/v4/contacts'],
      ['PATCH', '/api/v4/contacts'],
      ['PATCH', '/api/v4/contacts/101'],
    ]);
    expect(captures[0]?.body).toBe(
      JSON.stringify([
        {
          request_id: 'create-1',
          _embedded: { tags: [{ name: 'vip' }] },
        },
      ]),
    );
  });

  it('normalizes known upstream errors and rejects non-HAL success responses', () => {
    expect(
      parseContactResponse(contactsCreateId, response({ title: 'invalid' }, 422)),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'VALIDATION_ERROR', status: 422 },
    });
    expect(parseContactResponse(contactsCreateId, response({ title: 'auth' }, 401))).toMatchObject({
      outcome: 'error',
      error: { code: 'AUTHENTICATION_ERROR', status: 401 },
    });
    expect(
      parseContactResponse(contactsCreateId, response({ title: 'conflict' }, 409)),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'UPSTREAM_FAILURE', status: 409 },
    });
    expect(parseContactResponse(contactsCreateId, response({ contacts: [] }))).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', details: { reason: 'response-schema-invalid' } },
    });
    expect(
      parseContactResponse(
        contactsCreateId,
        response({ _embedded: { contacts: [{ id: 101 }] } }, 200, 'application/json'),
      ),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', details: { reason: 'response-media-type-invalid' } },
    });
  });

  it('uses the bare exact-ID update response and preserves batch HAL correlation', () => {
    const single = parseContactResponse(
      contactsUpdateByIdId,
      response({ id: 101, updated_at: 1714694400 }),
      { count: 1, entityIds: [101] },
    );
    expect(single).toMatchObject({
      outcome: 'success',
      value: { id: 101, updated_at: 1714694400 },
    });

    const mismatchedSingle = parseContactResponse(
      contactsUpdateByIdId,
      response({ id: 102, updated_at: 1714694400 }),
      { count: 1, entityIds: [101] },
    );
    expect(mismatchedSingle).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', details: { reason: 'response-correlation-invalid' } },
    });

    const wrappedSingle = parseContactResponse(
      contactsUpdateByIdId,
      response({ _embedded: { contacts: [{ id: 101, updated_at: 1714694400 }] } }),
      { count: 1, entityIds: [101] },
    );
    expect(wrappedSingle).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', details: { reason: 'response-schema-invalid' } },
    });

    const batch = parseContactResponse(
      contactsUpdateId,
      response({ _embedded: { contacts: [{ id: 101, updated_at: 1714694400 }] } }),
      { count: 1, entityIds: [101] },
    );
    expect(batch.outcome).toBe('success');
  });

  it('does not retry a dispatched malformed exact-ID response', async () => {
    let requests = 0;
    const composition = composeContacts(generatedRegistry, {
      request: (_request, observer) => {
        requests += 1;
        observer?.onDispatch();
        return Promise.resolve(response({ id: 101 }));
      },
    });
    const operation = composition.registry.operations[contactsUpdateByIdId];
    if (operation === undefined) throw new Error('composed contact operation missing');
    const output = await composition.customWorkflowHandlers[contactsUpdateByIdId]?.({
      operation,
      arguments: { id: 101, body: { name: 'Updated' } },
      accountId: account.identity.accountId,
      signal,
      observer: { onDispatch: () => undefined },
    });
    expect(output).toMatchObject({
      dispatched: true,
      result: {
        outcome: 'error',
        error: { code: 'UNKNOWN_OUTCOME', retryability: 'after-reconciliation' },
      },
    });
    expect(requests).toBe(1);
  });

  it('snapshots the exact target before awaiting transport', async () => {
    const argumentsValue = { id: 101, body: { name: 'Updated' } };
    let seenPath: unknown;
    const composition = composeContacts(generatedRegistry, {
      request: (request, observer) => {
        seenPath = request.path;
        argumentsValue.id = 102;
        observer?.onDispatch();
        return Promise.resolve(response({ id: 102, updated_at: 1714694400 }));
      },
    });
    const operation = composition.registry.operations[contactsUpdateByIdId];
    if (operation === undefined) throw new Error('composed contact operation missing');
    const output = await composition.customWorkflowHandlers[contactsUpdateByIdId]?.({
      operation,
      arguments: argumentsValue,
      accountId: account.identity.accountId,
      signal,
      observer: { onDispatch: () => undefined },
    });
    expect(seenPath).toBe('/api/v4/contacts/101');
    expect(output).toMatchObject({
      result: {
        outcome: 'error',
        error: { code: 'UNKNOWN_OUTCOME', details: { reason: 'response-correlation-invalid' } },
      },
    });

    const batchArguments = { body: [{ id: 101, name: 'Updated' }] };
    const batchComposition = composeContacts(generatedRegistry, {
      request: (_request, observer) => {
        batchArguments.body[0]!.id = 102;
        observer?.onDispatch();
        return Promise.resolve(response({ _embedded: { contacts: [{ id: 102, updated_at: 1 }] } }));
      },
    });
    const batchOperation = batchComposition.registry.operations[contactsUpdateId];
    if (batchOperation === undefined) throw new Error('composed contact batch operation missing');
    const batchOutput = await batchComposition.customWorkflowHandlers[contactsUpdateId]?.({
      operation: batchOperation,
      arguments: batchArguments,
      accountId: account.identity.accountId,
      signal,
      observer: { onDispatch: () => undefined },
    });
    expect(batchOutput).toMatchObject({
      result: {
        outcome: 'error',
        error: { code: 'UNKNOWN_OUTCOME', details: { reason: 'response-correlation-invalid' } },
      },
    });
  });

  it('accepts optional and mixed create request IDs while enforcing response count and present IDs', () => {
    const mixed = response({
      _embedded: {
        contacts: [
          { id: 101, request_id: 'first' },
          { id: 102, request_id: '1' },
        ],
      },
    });
    expect(
      parseContactResponse(contactsCreateId, mixed, {
        count: 2,
        requestIds: ['first'],
      }).outcome,
    ).toBe('success');
    const missingOnly = { count: 2, requestIds: [undefined, undefined] } as const;
    for (const contacts of [
      [{ id: 101 }, { id: 102, request_id: '1' }],
      [{ id: 102, request_id: '1' }, { id: 101 }],
    ]) {
      expect(
        parseContactResponse(contactsCreateId, response({ _embedded: { contacts } }), missingOnly)
          .outcome,
      ).toBe('success');
    }
    expect(
      parseContactResponse(
        contactsCreateId,
        response({
          _embedded: {
            contacts: [
              { id: 102, request_id: '1' },
              { id: 101, request_id: 'first' },
            ],
          },
        }),
        { count: 2, requestIds: ['first'] },
      ).outcome,
    ).toBe('success');
    expect(
      parseContactResponse(
        contactsCreateId,
        response({
          _embedded: {
            contacts: [{ id: 102 }, { id: 101, request_id: 'first' }],
          },
        }),
        { count: 2, requestIds: ['first'] },
      ).outcome,
    ).toBe('success');
    expect(
      parseContactResponse(contactsCreateId, response({ _embedded: { contacts: [{ id: 101 }] } }), {
        count: 2,
      }),
    ).toMatchObject({
      outcome: 'error',
      error: { details: { reason: 'response-correlation-invalid' } },
    });
    expect(
      parseContactResponse(
        contactsCreateId,
        response({
          _embedded: {
            contacts: [
              { id: 101, request_id: 'first' },
              { id: 102, request_id: 'first' },
            ],
          },
        }),
        { count: 2, requestIds: ['first'] },
      ),
    ).toMatchObject({
      outcome: 'error',
      error: { details: { reason: 'response-correlation-invalid' } },
    });
    expect(
      parseContactResponse(
        contactsCreateId,
        response({ _embedded: { contacts: [{ id: 101, request_id: 'unexpected' }] } }),
        { count: 1, requestIds: ['first'] },
      ),
    ).toMatchObject({
      outcome: 'error',
      error: { details: { reason: 'response-correlation-invalid' } },
    });
  });
});
