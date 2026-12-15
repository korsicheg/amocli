import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { operationIdentityFromId } from '../../../../src/contracts/operation.js';
import { validateOperationInput } from '../../../../src/registry/build.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import { normalizeOverlay } from '../../../../src/registry/overlay.js';
import {
  composeCustomerTransactionsRead,
  customerTransactionsReadOperationDefinitions,
  customerTransactionsReadOperationIds,
  customerTransactionsReadResponseValidators,
  normalizeCustomerTransactionsReadOverlay,
  parseCustomerTransactionsReadResponse,
} from '../../../../src/operations/customers/transactions-read/index.js';
import { customerTransactionsReadOverlayProjection } from '../../../../src/operations/customers/transactions-read/overlay.js';
import type { BoundedHttpResponse } from '../../../../src/transport/client.js';

const list = customerTransactionsReadOperationIds.CustomerTransactions_list;
const listByCustomer = customerTransactionsReadOperationIds.CustomerTransactions_listByCustomer;
const composition = composeCustomerTransactionsRead(generatedRegistry, {
  request: () => Promise.reject(new Error('unused transport')),
});
const overlay = JSON.parse(
  readFileSync(
    new URL(
      '../../../../specs/overlays/customers/transactions-read/operations.json',
      import.meta.url,
    ),
    'utf8',
  ),
) as unknown;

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

const transaction = {
  id: 301,
  customer_id: 101,
  price: -100,
  comment: 'Purchase',
  created_at: 1714694400,
  created_by: 7,
  _links: { self: { href: '/api/v4/customers/101/transactions/301' } },
  extra_transaction_field: 'preserved',
};

const collection = {
  _embedded: { transactions: [transaction] },
  _links: { self: { href: '/api/v4/customers/transactions' } },
  _page: 2,
  extra_collection_field: true,
};

describe('customer transaction read definitions', () => {
  it('owns exactly the two feature-gated high-sensitivity reads and consumes the overlay', () => {
    expect(Object.keys(customerTransactionsReadOperationDefinitions)).toEqual([
      list,
      listByCustomer,
    ]);
    expect(
      Object.values(customerTransactionsReadOperationDefinitions).map((item) =>
        operationIdentityFromId(item.id),
      ),
    ).toEqual([
      { product: 'amocrm', service: 'crm', method: 'GET', path: '/api/v4/customers/transactions' },
      {
        product: 'amocrm',
        service: 'crm',
        method: 'GET',
        path: '/api/v4/customers/{customer_id}/transactions',
      },
    ]);
    expect(
      customerTransactionsReadOperationDefinitions[list]?.request.parameters.map(
        (parameter) => parameter.name,
      ),
    ).toEqual(['filter', 'limit', 'page']);
    expect(
      customerTransactionsReadOperationDefinitions[listByCustomer]?.request.parameters.map(
        (parameter) => parameter.name,
      ),
    ).toEqual(['customer_id', 'filter', 'limit', 'page']);
    expect(normalizeCustomerTransactionsReadOverlay()).toEqual(
      normalizeOverlay(overlay, 't16c-customers-transactions-read'),
    );
    expect(customerTransactionsReadOverlayProjection).toEqual(overlay);
    for (const operationId of [list, listByCustomer]) {
      expect(composition.registry.operations[operationId]?.metadata).toMatchObject({
        availability: 'feature-gated',
        implementation: 'custom-workflow',
        verification: 'wire-tested',
        risk: {
          level: 'high',
          blastRadius: 'customer',
          externalEffect: 'financial-record-change',
          confirmation: 'always',
        },
      });
    }
  });

  it('validates strict customer IDs, bounded opaque filters, and pagination only', () => {
    expect(
      validateOperationInput(composition.registry, list, {
        filter: {
          targets: [101, 202],
          window: { from: 1714694400, to: 1714780800 },
          amount: { from: -100, to: 500 },
          arbitrary: { nested: ['value', { enabled: true }] },
        },
        limit: 50,
        page: 2,
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composition.registry, list, { filter: { made_up: 1 } }).success,
    ).toBe(true);
    expect(validateOperationInput(composition.registry, list, { filter: [] }).success).toBe(false);
    expect(
      validateOperationInput(composition.registry, list, { filter: { value: undefined } }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composition.registry, list, {
        filter: Object.fromEntries(
          Array.from({ length: 101 }, (_, index) => [`key${index}`, index]),
        ),
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composition.registry, list, { order: { created_at: 'desc' } }).success,
    ).toBe(false);
    expect(validateOperationInput(composition.registry, list, { limit: 0 }).success).toBe(false);
    expect(validateOperationInput(composition.registry, list, { page: 0 }).success).toBe(false);
    expect(
      validateOperationInput(composition.registry, listByCustomer, { customer_id: 0 }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composition.registry, listByCustomer, { customer_id: '101' }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composition.registry, listByCustomer, {
        customer_id: Number.MAX_SAFE_INTEGER,
        filter: { any_key: { from: 1, to: 2 } },
      }).success,
    ).toBe(true);
  });

  it('accepts documented additive transaction responses and both compatible JSON media types', () => {
    expect(customerTransactionsReadResponseValidators[list]?.(collection).success).toBe(true);
    expect(customerTransactionsReadResponseValidators[listByCustomer]?.(collection).success).toBe(
      true,
    );
    expect(
      customerTransactionsReadResponseValidators[list]?.({
        _embedded: {
          transactions: [{ id: 301, customer_id: 101, price: 100, created_at: 1714694400 }],
        },
        _links: {},
      }).success,
    ).toBe(true);
    expect(
      customerTransactionsReadResponseValidators[list]?.({
        _embedded: { transactions: [{ ...transaction, id: '301' }] },
      }).success,
    ).toBe(false);
    expect(
      customerTransactionsReadResponseValidators[list]?.({
        _embedded: { transactions: [{ ...transaction, customer_id: 0 }] },
      }).success,
    ).toBe(false);
    expect(
      customerTransactionsReadResponseValidators[list]?.({
        _embedded: { transactions: [{ ...transaction, price: 1.25 }] },
      }).success,
    ).toBe(false);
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

  it('maps documented feature-gated and upstream validation failures', () => {
    for (const status of [402, 403]) {
      expect(
        parseCustomerTransactionsReadResponse(list, response({ error: 'unavailable' }, status)),
      ).toMatchObject({
        outcome: 'error',
        error: { code: 'FEATURE_UNAVAILABLE', status },
      });
    }
    expect(
      parseCustomerTransactionsReadResponse(list, response({ error: 'invalid' }, 422)),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'VALIDATION_ERROR', status: 422 },
    });
  });
});
