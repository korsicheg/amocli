import { describe, expect, it } from 'vitest';
import { createSingleAccountConfig } from '../../../../src/account/index.js';
import {
  compileCustomerTransactionsWriteRequest,
  composeCustomerTransactionsWrite,
  createCustomerTransactionsWriteWorkflowHandlers,
  customerTransactionsWriteOperationIds,
  parseCustomerTransactionsWriteResponse,
} from '../../../../src/operations/customers/transactions-write/index.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import type { BoundedHttpResponse, TransportRequest } from '../../../../src/transport/client.js';

const account = createSingleAccountConfig({ accountId: '12345', subdomain: 'example' });
const signal = new AbortController().signal;
const create = customerTransactionsWriteOperationIds.CustomerTransactions_create;
const deleteById = customerTransactionsWriteOperationIds.CustomerTransactions_deleteById;

function response(
  value: unknown,
  status = 200,
  contentType = 'application/json',
): BoundedHttpResponse {
  const body = status === 204 ? new Uint8Array() : new TextEncoder().encode(JSON.stringify(value));
  return {
    status,
    statusText: status === 200 ? 'OK' : status === 204 ? 'No Content' : 'Unavailable',
    headers: new Headers({ 'content-type': contentType }),
    url: 'https://example.amocrm.com/api/v4/customers/101/transactions',
    body,
    attempts: 1,
    text: () => new TextDecoder().decode(body),
    json: () => JSON.parse(new TextDecoder().decode(body)) as unknown,
  };
}

const created = {
  _embedded: {
    transactions: [{ id: 301, request_id: 'amocli-t16d-1', _links: {} }],
  },
  _links: {},
};

describe('customer transaction write wire workflows', () => {
  it('emits exact root-array create and strict delete requests without retries', () => {
    const createRequest = compileCustomerTransactionsWriteRequest(
      create,
      {
        customer_id: 101,
        accrue_bonus: true,
        body: [{ price: -125, created_at: 1714694400, comment: 'Purchase' }],
      },
      account.identity.accountId,
      signal,
    );
    expect(createRequest).toMatchObject({
      method: 'POST',
      path: '/api/v4/customers/101/transactions',
      effect: 'create-or-action',
      headers: { accept: 'application/json', 'content-type': 'application/json' },
      body: '[{"price":-125,"created_at":1714694400,"comment":"Purchase","request_id":"amocli-t16d-1"}]',
      signal,
    });
    expect(createRequest.query).toBeInstanceOf(URLSearchParams);
    if (!(createRequest.query instanceof URLSearchParams)) throw new Error('create query missing');
    expect(createRequest.query.toString()).toBe('accrue_bonus=true');
    expect(createRequest.retryPolicy).toBeUndefined();

    const deleteRequest = compileCustomerTransactionsWriteRequest(
      deleteById,
      { customer_id: Number.MAX_SAFE_INTEGER, transaction_id: 301 },
      account.identity.accountId,
      signal,
    );
    expect(deleteRequest).toMatchObject({
      method: 'DELETE',
      path: '/api/v4/customers/9007199254740991/transactions/301',
      effect: 'delete-or-unlink',
      headers: { accept: 'application/json' },
      signal,
    });
    expect(deleteRequest.body).toBeUndefined();
    expect(deleteRequest.retryPolicy).toBeUndefined();
  });

  it('maps financial feature gates, DELETE 204, response mismatches, and unknown outcomes', () => {
    for (const status of [402, 403]) {
      expect(
        parseCustomerTransactionsWriteResponse(create, response({ error: 'unavailable' }, status)),
      ).toMatchObject({
        outcome: 'error',
        error: { code: 'FEATURE_UNAVAILABLE', status, retryability: 'never' },
      });
    }
    expect(
      parseCustomerTransactionsWriteResponse(deleteById, response(undefined, 204)),
    ).toMatchObject({
      outcome: 'success',
    });
    expect(parseCustomerTransactionsWriteResponse(deleteById, response({}, 200))).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', retryability: 'after-reconciliation' },
    });
    expect(
      parseCustomerTransactionsWriteResponse(create, response(created), {
        responseShape: 'collection',
        count: 1,
        requestIds: [{ requestId: 'wrong', provided: true }],
      }),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', retryability: 'after-reconciliation' },
    });
    expect(
      parseCustomerTransactionsWriteResponse(create, response(created), {
        responseShape: 'collection',
        count: 1,
        requestIds: [{ requestId: 'amocli-t16d-1', provided: false }],
      }),
    ).toMatchObject({ outcome: 'success' });
  });

  it('returns unknown outcome after an already-dispatched transport failure', async () => {
    const captures: TransportRequest[] = [];
    const composition = composeCustomerTransactionsWrite(generatedRegistry, {
      request: (request, observer) => {
        captures.push(request);
        observer?.onDispatch();
        return Promise.reject(new Error('connection lost'));
      },
    });
    const handlers = createCustomerTransactionsWriteWorkflowHandlers(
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
    const operation = composition.registry.operations[create];
    if (!operation) throw new Error('create operation missing');
    const output = await handlers[create]?.({
      operation,
      arguments: { customer_id: 101, body: [{ price: 1 }] },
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
    expect(captures).toHaveLength(1);

    const preDispatch = createCustomerTransactionsWriteWorkflowHandlers(
      { request: () => Promise.reject(new Error('not dispatched')) },
      undefined,
      composition.registry,
    );
    await expect(
      preDispatch[deleteById]?.({
        operation: composition.registry.operations[deleteById]!,
        arguments: { customer_id: 101, transaction_id: 301 },
        accountId: account.identity.accountId,
        signal,
        observer: { onDispatch: () => undefined },
      }),
    ).rejects.toThrow('not dispatched');
  });
});
