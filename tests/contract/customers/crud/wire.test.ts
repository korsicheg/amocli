import { describe, expect, it } from 'vitest';
import { createSingleAccountConfig } from '../../../../src/account/index.js';
import {
  compileCustomerRequest,
  composeCustomerCrud,
  createCustomerCrudWorkflowHandlers,
  customerCrudOperationIds,
  parseCustomerCrudResponse,
} from '../../../../src/operations/customers/crud/index.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import type { BoundedHttpResponse, TransportRequest } from '../../../../src/transport/client.js';

const account = createSingleAccountConfig({ accountId: '12345', subdomain: 'example' });
const signal = new AbortController().signal;
const create = customerCrudOperationIds.Customers_create;
const update = customerCrudOperationIds.Customers_update;
const updateById = customerCrudOperationIds.Customers_updateById;

function response(
  value: unknown,
  status = 200,
  contentType = 'application/json',
): BoundedHttpResponse {
  const body = new TextEncoder().encode(JSON.stringify(value));
  return {
    status,
    statusText: status === 200 ? 'OK' : 'Unavailable',
    headers: new Headers({ 'content-type': contentType }),
    url: 'https://example.amocrm.com/api/v4/customers',
    body,
    attempts: 1,
    text: () => new TextDecoder().decode(body),
    json: () => JSON.parse(new TextDecoder().decode(body)) as unknown,
  };
}

describe('customer CRUD wire workflows', () => {
  it('emits root-array customer bodies, direct paths, collection accepts, and no retries', () => {
    const createRequest = compileCustomerRequest(
      create,
      { body: [{ name: 'Customer' }] },
      account.identity.accountId,
      signal,
    );
    expect(createRequest).toMatchObject({
      method: 'POST',
      path: '/api/v4/customers',
      effect: 'create-or-action',
      headers: { accept: 'application/json', 'content-type': 'application/json' },
      body: '[{"name":"Customer","request_id":"amocli-t16b-1"}]',
    });
    expect(createRequest.retryPolicy).toBeUndefined();

    const updateRequest = compileCustomerRequest(
      update,
      {
        body: [
          { id: 101, next_price: 0 },
          { id: 102, name: 'Updated' },
        ],
      },
      account.identity.accountId,
      signal,
    );
    expect(updateRequest).toMatchObject({
      method: 'PATCH',
      path: '/api/v4/customers',
      effect: 'update',
      body: '[{"id":101,"next_price":0},{"id":102,"name":"Updated"}]',
    });
    expect(updateRequest.retryPolicy).toBeUndefined();

    const directRequest = compileCustomerRequest(
      updateById,
      { id: 101, body: { name: 'Direct update' } },
      account.identity.accountId,
      signal,
    );
    expect(directRequest).toMatchObject({
      method: 'PATCH',
      path: '/api/v4/customers/101',
      effect: 'update',
      body: '{"name":"Direct update"}',
    });
    expect(directRequest.retryPolicy).toBeUndefined();
  });

  it('requires collection responses and distinguishes known feature failures from unknown outcomes', () => {
    for (const status of [402, 403]) {
      expect(
        parseCustomerCrudResponse(create, response({ error: 'unavailable' }, status)),
      ).toMatchObject({
        outcome: 'error',
        error: { code: 'FEATURE_UNAVAILABLE', status, retryability: 'never' },
      });
    }
    expect(parseCustomerCrudResponse(create, response({ error: 'invalid' }, 422))).toMatchObject({
      outcome: 'error',
      error: { code: 'VALIDATION_ERROR', status: 422 },
    });
    expect(
      parseCustomerCrudResponse(create, response({ _embedded: { customers: [{ id: 101 }] } }), {
        responseShape: 'collection',
        count: 1,
        requestIds: ['expected'],
      }),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', retryability: 'after-reconciliation' },
    });
    expect(
      parseCustomerCrudResponse(
        update,
        response({ _embedded: { customers: [{ id: 102, updated_at: 1 }] } }),
        { responseShape: 'collection', count: 1, entityIds: [101] },
      ),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', retryability: 'after-reconciliation' },
    });
    expect(
      parseCustomerCrudResponse(
        updateById,
        response({ _embedded: { customers: [{ id: 101, updated_at: 1 }] } }),
        { responseShape: 'collection', count: 1, entityIds: [101] },
      ),
    ).toMatchObject({ outcome: 'success' });
    expect(parseCustomerCrudResponse(create, response({}, 200, 'text/plain'))).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME' },
    });
  });

  it('accepts the bare customer amoCRM returns for a single update', () => {
    const correlation = { responseShape: 'collection', count: 1, entityIds: [101] } as const;
    expect(
      parseCustomerCrudResponse(updateById, response({ id: 101, updated_at: 1 }), correlation),
    ).toMatchObject({ outcome: 'success' });
    expect(
      parseCustomerCrudResponse(
        updateById,
        response({ id: 101, updated_at: 1, _embedded: { tags: [{ id: 3 }] } }),
        correlation,
      ),
    ).toMatchObject({ outcome: 'success' });
    expect(parseCustomerCrudResponse(updateById, response({ id: 101 }), correlation)).toMatchObject(
      {
        outcome: 'error',
        error: { code: 'UNKNOWN_OUTCOME', retryability: 'after-reconciliation' },
      },
    );
    expect(
      parseCustomerCrudResponse(updateById, response({ id: 102, updated_at: 1 }), correlation),
    ).toMatchObject({ outcome: 'error', error: { code: 'UNKNOWN_OUTCOME' } });
    expect(
      parseCustomerCrudResponse(update, response({ id: 101, updated_at: 1 }), correlation),
    ).toMatchObject({ outcome: 'error', error: { code: 'UNKNOWN_OUTCOME' } });
  });

  it('rejects mixed single and collection responses regardless of which ID matches', () => {
    const correlation = { responseShape: 'collection', count: 1, entityIds: [101] } as const;
    for (const value of [
      { id: 101, updated_at: 1, _embedded: { customers: [{ id: 102, updated_at: 1 }] } },
      { id: 102, updated_at: 1, _embedded: { customers: [{ id: 101, updated_at: 1 }] } },
      { id: 101, updated_at: 1, _embedded: { customers: [{ id: 101 }] } },
      { id: 101, updated_at: 1, _embedded: { customers: [null] } },
      { id: 101, updated_at: 1, _embedded: { customers: null } },
    ]) {
      expect(parseCustomerCrudResponse(updateById, response(value), correlation)).toMatchObject({
        outcome: 'error',
        error: { code: 'UNKNOWN_OUTCOME', retryability: 'after-reconciliation' },
      });
    }
  });

  it('accepts the HAL JSON media type amoCRM answers with', () => {
    const created = { _embedded: { customers: [{ id: 101, request_id: '0' }] } };
    expect(
      parseCustomerCrudResponse(create, response(created, 200, 'application/hal+json')),
    ).toMatchObject({ outcome: 'success' });
  });

  it('maps pre-dispatch failures without dispatch and post-dispatch failures to unknown outcome', async () => {
    const captures: TransportRequest[] = [];
    const composition = composeCustomerCrud(generatedRegistry, {
      request: (request, observer) => {
        captures.push(request);
        observer?.onDispatch();
        return Promise.reject(new Error('connection lost'));
      },
    });
    const handlers = createCustomerCrudWorkflowHandlers(
      {
        request: (request, observer) => {
          captures.push(request);
          observer?.onDispatch();
          return Promise.reject(new Error('connection lost'));
        },
      },
      undefined,
      composition.registry,
    );
    const operation = composition.registry.operations[updateById];
    if (operation === undefined) throw new Error('customer update operation missing');
    const output = await handlers[updateById]?.({
      operation,
      arguments: { id: 101, body: { name: 'Updated' } },
      accountId: account.identity.accountId,
      signal,
      observer: { onDispatch: () => undefined },
    });
    expect(output).toMatchObject({
      dispatched: true,
      result: { outcome: 'error', error: { code: 'UNKNOWN_OUTCOME' } },
    });
    expect(captures).toHaveLength(1);

    const preDispatch = createCustomerCrudWorkflowHandlers(
      { request: () => Promise.reject(new Error('not dispatched')) },
      undefined,
      composition.registry,
    );
    await expect(
      preDispatch[updateById]?.({
        operation,
        arguments: { id: 101, body: { name: 'Updated' } },
        accountId: account.identity.accountId,
        signal,
        observer: { onDispatch: () => undefined },
      }),
    ).rejects.toThrow('not dispatched');
  });
});
