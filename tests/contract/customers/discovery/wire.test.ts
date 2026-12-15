import { describe, expect, it } from 'vitest';
import { createSingleAccountConfig } from '../../../../src/account/index.js';
import {
  compileCustomerRequest,
  customerOperationIds,
  composeCustomers,
  createCustomerWorkflowHandlers,
  parseCustomerResponse,
} from '../../../../src/operations/customers/discovery/index.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import type { BoundedHttpResponse, TransportRequest } from '../../../../src/transport/client.js';

const account = createSingleAccountConfig({ accountId: '12345', subdomain: 'example' });
const signal = new AbortController().signal;
const list = customerOperationIds.Customers_list;
const get = customerOperationIds.Customers_getById;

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

describe('customer discovery wire workflows', () => {
  it('emits exact customer read methods, paths, query order and safe retry policy', () => {
    const listRequest = compileCustomerRequest(
      list,
      {
        filter: { name: ['Acme'], id: [7, 8] },
        limit: 50,
        order: { created_at: 'asc' },
        page: 2,
        query: 'Acme',
        with: 'contacts,companies',
      },
      account.identity.accountId,
      signal,
    );
    expect(listRequest).toMatchObject({
      accountId: '12345',
      method: 'GET',
      path: '/api/v4/customers',
      effect: 'read',
      operationId: list,
      headers: { accept: 'application/json' },
      signal,
    });
    expect(listRequest.query).toBeInstanceOf(URLSearchParams);
    if (!(listRequest.query instanceof URLSearchParams))
      throw new Error('customer list query missing');
    expect(listRequest.query.toString()).toBe(
      'filter%5Bid%5D%5B%5D=7&filter%5Bid%5D%5B%5D=8&filter%5Bname%5D%5B%5D=Acme&limit=50&order%5Bcreated_at%5D=asc&page=2&query=Acme&with=contacts%2Ccompanies',
    );
    expect(listRequest.retryPolicy).toMatchObject({
      mode: 'safe-only',
      maxAttempts: 3,
      retryableMethods: ['GET'],
      retryableEffects: ['read'],
    });

    const getRequest = compileCustomerRequest(
      get,
      { id: Number.MAX_SAFE_INTEGER, with: 'segments' },
      account.identity.accountId,
      signal,
    );
    expect(getRequest).toMatchObject({
      method: 'GET',
      path: '/api/v4/customers/9007199254740991',
      headers: { accept: 'application/json' },
    });
    expect(getRequest.retryPolicy).toMatchObject({ maxAttempts: 3 });
  });

  it('uses custom workflows for both reads and normalizes feature-gated failures', async () => {
    const captures: TransportRequest[] = [];
    const composition = composeCustomers(generatedRegistry, {
      request: (request, observer) => {
        captures.push(request);
        observer?.onDispatch();
        return Promise.resolve(
          request.operationId === list
            ? response({ _embedded: { customers: [] }, _links: {} })
            : response({ id: 101, name: 'Acme' }),
        );
      },
    });
    const handlers = createCustomerWorkflowHandlers(
      {
        request: (request, observer) => {
          captures.push(request);
          observer?.onDispatch();
          return Promise.resolve(response({ _embedded: { customers: [] }, _links: {} }));
        },
      },
      undefined,
      composition.registry,
    );
    const operation = composition.registry.operations[list];
    if (operation === undefined) throw new Error('customer list operation missing');
    const output = await handlers[list]?.({
      operation,
      arguments: { limit: 10 },
      accountId: account.identity.accountId,
      signal,
      observer: { onDispatch: () => undefined },
    });
    expect(output?.result).toMatchObject({
      outcome: 'success',
      value: { _embedded: { customers: [] } },
    });
    expect(output?.dispatched).toBe(true);
    expect(captures[0]).toMatchObject({ method: 'GET', path: '/api/v4/customers' });

    for (const status of [402, 403, 404]) {
      expect(
        parseCustomerResponse(list, response({ error: 'customers unavailable' }, status)),
      ).toMatchObject({
        outcome: 'error',
        error: { code: 'FEATURE_UNAVAILABLE', status },
      });
    }
    expect(parseCustomerResponse(list, response({ error: 'invalid' }, 422))).toMatchObject({
      outcome: 'error',
      error: { code: 'VALIDATION_ERROR', status: 422 },
    });
    expect(parseCustomerResponse(list, response({}, 200, 'text/plain'))).toMatchObject({
      outcome: 'error',
      error: { code: 'UPSTREAM_FAILURE' },
    });
    expect(
      parseCustomerResponse(list, {
        ...response(undefined, 204),
        body: new Uint8Array(),
      }),
    ).toMatchObject({ outcome: 'success' });
  });

  it('maps a read transport failure to a bounded normalized error without throwing', async () => {
    const composition = composeCustomers(generatedRegistry, {
      request: () => Promise.reject(new Error('read connection failed')),
    });
    const operation = composition.registry.operations[get];
    if (operation === undefined) throw new Error('customer get operation missing');
    const output = await composition.customWorkflowHandlers[get]?.({
      operation,
      arguments: { id: 101 },
      accountId: account.identity.accountId,
      signal,
      observer: { onDispatch: () => undefined },
    });
    expect(output?.result).toMatchObject({
      outcome: 'error',
      error: { code: 'UPSTREAM_FAILURE', details: { reason: 'read-transport-failure' } },
    });
  });
});
