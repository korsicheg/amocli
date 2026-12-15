import { describe, expect, it } from 'vitest';
import { createSingleAccountConfig } from '../../../../src/account/index.js';
import {
  compileCustomerTransactionsReadRequest,
  composeCustomerTransactionsRead,
  customerTransactionsReadOperationIds,
  createCustomerTransactionsReadWorkflowHandlers,
  parseCustomerTransactionsReadResponse,
} from '../../../../src/operations/customers/transactions-read/index.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import type { BoundedHttpResponse, TransportRequest } from '../../../../src/transport/client.js';

const account = createSingleAccountConfig({ accountId: '12345', subdomain: 'example' });
const list = customerTransactionsReadOperationIds.CustomerTransactions_list;
const listByCustomer = customerTransactionsReadOperationIds.CustomerTransactions_listByCustomer;
const signal = new AbortController().signal;

function response(value: unknown, status = 200, contentType = 'application/json') {
  const body = new TextEncoder().encode(JSON.stringify(value));
  return {
    status,
    statusText: status === 200 ? 'OK' : 'Unavailable',
    headers: new Headers({ 'content-type': contentType }),
    url: 'https://example.amocrm.com/api/v4/customers/transactions',
    body,
    attempts: 1,
    text: () => new TextDecoder().decode(body),
    json: () => JSON.parse(new TextDecoder().decode(body)) as unknown,
  } satisfies BoundedHttpResponse;
}

const collection = {
  _embedded: {
    transactions: [{ id: 301, customer_id: 101, price: 125, created_at: 1714694400 }],
  },
  _links: {},
  _page: 1,
};

describe('customer transaction read wire workflows', () => {
  it('emits exact GET paths, opaque bracket queries, application/json, and safe retries', () => {
    const globalRequest = compileCustomerTransactionsReadRequest(
      list,
      {
        filter: {
          zeta: { to: 2, from: 1 },
          alpha: ['one', 'two'],
        },
        limit: 50,
        page: 2,
      },
      account.identity.accountId,
      signal,
    );
    expect(globalRequest).toMatchObject({
      accountId: '12345',
      method: 'GET',
      path: '/api/v4/customers/transactions',
      effect: 'read',
      operationId: list,
      headers: { accept: 'application/json' },
      signal,
    });
    expect(globalRequest.query).toBeInstanceOf(URLSearchParams);
    if (!(globalRequest.query instanceof URLSearchParams)) throw new Error('global query missing');
    expect(globalRequest.query.toString()).toBe(
      'filter%5Balpha%5D%5B%5D=one&filter%5Balpha%5D%5B%5D=two&filter%5Bzeta%5D%5Bfrom%5D=1&filter%5Bzeta%5D%5Bto%5D=2&limit=50&page=2',
    );
    expect(globalRequest.retryPolicy).toMatchObject({
      mode: 'safe-only',
      maxAttempts: 3,
      retryableMethods: ['GET'],
      retryableEffects: ['read'],
    });

    const customerRequest = compileCustomerTransactionsReadRequest(
      listByCustomer,
      { customer_id: Number.MAX_SAFE_INTEGER, filter: { opaque: { key: true } } },
      account.identity.accountId,
      signal,
    );
    expect(customerRequest).toMatchObject({
      method: 'GET',
      path: '/api/v4/customers/9007199254740991/transactions',
      headers: { accept: 'application/json' },
    });
    expect(customerRequest.query).toBeInstanceOf(URLSearchParams);
    if (!(customerRequest.query instanceof URLSearchParams))
      throw new Error('customer query missing');
    expect(customerRequest.query.toString()).toBe('filter%5Bopaque%5D%5Bkey%5D=true');
  });

  it('uses both custom read handlers and normalizes responses and transport failures', async () => {
    const captures: TransportRequest[] = [];
    const composition = composeCustomerTransactionsRead(generatedRegistry, {
      request: (request, observer) => {
        captures.push(request);
        observer?.onDispatch();
        return Promise.resolve(response(collection));
      },
    });
    const handlers = createCustomerTransactionsReadWorkflowHandlers(
      {
        request: (request, observer) => {
          captures.push(request);
          observer?.onDispatch();
          return Promise.resolve(response(collection));
        },
      },
      undefined,
      composition.registry,
    );
    for (const [operationId, argumentsValue] of [
      [list, { page: 1 }],
      [listByCustomer, { customer_id: 101, limit: 10 }],
    ] as const) {
      const operation = composition.registry.operations[operationId];
      if (operation === undefined) throw new Error(`missing ${operationId}`);
      const output = await handlers[operationId]?.({
        operation,
        arguments: argumentsValue,
        accountId: account.identity.accountId,
        signal,
        observer: { onDispatch: () => undefined },
      });
      expect(output).toMatchObject({ result: { outcome: 'success' }, dispatched: true });
    }
    expect(captures).toHaveLength(2);

    const failureComposition = composeCustomerTransactionsRead(generatedRegistry, {
      request: () => Promise.reject(new Error('read connection failed')),
    });
    const operation = failureComposition.registry.operations[list];
    if (operation === undefined) throw new Error('missing global list operation');
    const output = await failureComposition.customWorkflowHandlers[list]?.({
      operation,
      arguments: {},
      accountId: account.identity.accountId,
      signal,
      observer: { onDispatch: () => undefined },
    });
    expect(output).toMatchObject({
      result: {
        outcome: 'error',
        error: { code: 'UPSTREAM_FAILURE', details: { reason: 'read-transport-failure' } },
      },
    });
  });

  it('accepts application/json and optional HAL responses while rejecting other media types', () => {
    expect(parseCustomerTransactionsReadResponse(list, response(collection))).toMatchObject({
      outcome: 'success',
      value: collection,
    });
    expect(
      parseCustomerTransactionsReadResponse(
        list,
        response(collection, 200, 'application/hal+json'),
      ),
    ).toMatchObject({ outcome: 'success', value: collection });
    expect(
      parseCustomerTransactionsReadResponse(list, response(collection, 200, 'text/plain')),
    ).toMatchObject({ outcome: 'error', error: { code: 'UPSTREAM_FAILURE' } });
  });
});
