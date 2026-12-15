import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { operationIdentityFromId } from '../../../../src/contracts/operation.js';
import { validateOperationInput } from '../../../../src/registry/build.js';
import { normalizeOverlay } from '../../../../src/registry/overlay.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import {
  CUSTOMER_TRANSACTION_DELETE_ACTION_FIELD_PATH,
  composeCustomerTransactionsWrite,
  customerTransactionsWriteMutationFieldExtractors,
  customerTransactionsWriteOperationDefinitions,
  customerTransactionsWriteOperationIds,
  customerTransactionsWriteOverlayProjection,
  customerTransactionsWriteResponseValidators,
  normalizeCustomerTransactionsWriteOverlay,
} from '../../../../src/operations/customers/transactions-write/index.js';

const create = customerTransactionsWriteOperationIds.CustomerTransactions_create;
const deleteById = customerTransactionsWriteOperationIds.CustomerTransactions_deleteById;
const composition = composeCustomerTransactionsWrite(generatedRegistry, {
  request: () => Promise.reject(new Error('unused transport')),
});
const overlay = JSON.parse(
  readFileSync(
    new URL(
      '../../../../specs/overlays/customers/transactions-write/operations.json',
      import.meta.url,
    ),
    'utf8',
  ),
) as unknown;

function transactionResponse(requestId = 't1') {
  return {
    _embedded: {
      transactions: [{ id: 301, request_id: requestId, _links: {} }],
    },
    _links: {},
  };
}

describe('customer transaction write definitions', () => {
  it('owns exactly the create and delete operations and consumes the overlay', () => {
    expect(Object.keys(customerTransactionsWriteOperationDefinitions)).toEqual([
      create,
      deleteById,
    ]);
    expect(
      Object.values(customerTransactionsWriteOperationDefinitions).map((definition) =>
        operationIdentityFromId(definition.id),
      ),
    ).toEqual([
      {
        product: 'amocrm',
        service: 'crm',
        method: 'POST',
        path: '/api/v4/customers/{customer_id}/transactions',
      },
      {
        product: 'amocrm',
        service: 'crm',
        method: 'DELETE',
        path: '/api/v4/customers/{customer_id}/transactions/{transaction_id}',
      },
    ]);
    expect(normalizeCustomerTransactionsWriteOverlay()).toEqual(
      normalizeOverlay(overlay, 't16d-customers-transactions-write'),
    );
    expect(customerTransactionsWriteOverlayProjection).toEqual(overlay);
    for (const operationId of [create, deleteById]) {
      expect(composition.registry.operations[operationId]?.metadata).toMatchObject({
        availability: 'feature-gated',
        implementation: 'custom-workflow',
        verification: 'wire-tested',
        risk: {
          effect: operationId === create ? 'create-or-action' : 'delete-or-unlink',
          level: 'high',
          blastRadius: 'customer',
          externalEffect: 'financial-record-change',
          confirmation: 'always',
        },
      });
    }
  });

  it('validates strict IDs, official transaction fields, root arrays, and query projection', () => {
    expect(
      validateOperationInput(composition.registry, create, {
        customer_id: 101,
        accrue_bonus: true,
        body: [
          {
            price: -125,
            created_at: 1714694400,
            created_by: 7,
            comment: 'Purchase',
            request_id: 't1',
          },
        ],
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composition.registry, create, {
        customer_id: Number.MAX_SAFE_INTEGER,
        body: [{ price: 0 }],
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composition.registry, create, { customer_id: 0, body: [{ price: 1 }] })
        .success,
    ).toBe(false);
    expect(
      validateOperationInput(composition.registry, create, {
        customer_id: '101',
        body: [{ price: 1 }],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composition.registry, create, {
        customer_id: 101,
        body: [{ price: 1.25 }],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composition.registry, create, {
        customer_id: 101,
        body: [{ price: 1, created_at: '2024-01-01' }],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composition.registry, create, {
        customer_id: 101,
        body: [{ price: 1, unknown: true }],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composition.registry, create, { customer_id: 101, body: {} }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composition.registry, create, {
        customer_id: 101,
        body: Array.from({ length: 51 }, () => ({ price: 1 })),
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composition.registry, deleteById, {
        customer_id: 101,
        transaction_id: 301,
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composition.registry, deleteById, {
        customer_id: 0,
        transaction_id: 301,
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composition.registry, deleteById, {
        customer_id: 101,
        transaction_id: 0,
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composition.registry, deleteById, {
        customer_id: 101,
        transaction_id: '301',
      }).success,
    ).toBe(false);
  });

  it('requires create response correlation and exposes semantic mutation fields', () => {
    expect(
      customerTransactionsWriteResponseValidators[create]?.(transactionResponse()).success,
    ).toBe(true);
    expect(
      customerTransactionsWriteResponseValidators[create]?.({
        _embedded: { transactions: [{ id: '301', request_id: 't1' }] },
      }).success,
    ).toBe(false);
    expect(customerTransactionsWriteResponseValidators[deleteById]?.({}).success).toBe(true);
    const createExtractor = customerTransactionsWriteMutationFieldExtractors[create];
    const deleteExtractor = customerTransactionsWriteMutationFieldExtractors[deleteById];
    const createOperation = composition.registry.operations[create];
    const deleteOperation = composition.registry.operations[deleteById];
    if (!createExtractor || !deleteExtractor || !createOperation || !deleteOperation) {
      throw new Error('transaction mutation extractor missing');
    }
    expect(
      createExtractor({ body: [{ price: 1, comment: 'x', created_at: 1 }] }, createOperation),
    ).toEqual(['/body/comment', '/body/created_at', '/body/price']);
    expect(deleteExtractor({ customer_id: 101, transaction_id: 301 }, deleteOperation)).toEqual([
      CUSTOMER_TRANSACTION_DELETE_ACTION_FIELD_PATH,
    ]);
  });
});
