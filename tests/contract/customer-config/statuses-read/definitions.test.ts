import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { operationIdentityFromId } from '../../../../src/contracts/operation.js';
import { validateOperationInput } from '../../../../src/registry/build.js';
import { normalizeOverlay } from '../../../../src/registry/overlay.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import {
  composeCustomerStatusesRead,
  customerStatusPositiveIdSchema,
  customerStatusResponseSchema,
  customerStatusesReadOperationDefinitions,
  customerStatusesReadOperationIds,
  customerStatusesReadOverlayProjection,
  customerStatusesReadResponseValidators,
  normalizeCustomerStatusesReadOverlay,
} from '../../../../src/operations/customer-config/statuses-read/index.js';

const list = customerStatusesReadOperationIds.CustomerStatuses_list;
const get = customerStatusesReadOperationIds.CustomerStatuses_getById;
const composition = composeCustomerStatusesRead(generatedRegistry, {
  request: () => Promise.reject(new Error('unused transport')),
});
const overlay = JSON.parse(
  readFileSync(
    new URL(
      '../../../../specs/overlays/customer-config/statuses-read/operations.json',
      import.meta.url,
    ),
    'utf8',
  ),
) as unknown;

function status(overrides: Record<string, unknown> = {}) {
  return {
    id: 301,
    name: 'Qualified',
    sort: 10,
    is_default: false,
    conditions: [],
    color: '#00ff00',
    type: 0,
    account_id: 12345,
    _links: {},
    ...overrides,
  };
}

describe('customer status read definitions', () => {
  it('owns exactly CustomerStatuses_list and CustomerStatuses_getById and consumes the overlay', () => {
    expect(Object.keys(customerStatusesReadOperationDefinitions)).toEqual([list, get]);
    expect(
      Object.values(customerStatusesReadOperationDefinitions).map((definition) =>
        operationIdentityFromId(definition.id),
      ),
    ).toEqual([
      { product: 'amocrm', service: 'crm', method: 'GET', path: '/api/v4/customers/statuses' },
      {
        product: 'amocrm',
        service: 'crm',
        method: 'GET',
        path: '/api/v4/customers/statuses/{id}',
      },
    ]);
    expect(normalizeCustomerStatusesReadOverlay()).toEqual(
      normalizeOverlay(overlay, 't17c-customer-config-statuses-read'),
    );
    expect(customerStatusesReadOverlayProjection).toEqual(overlay);
    for (const operationId of [list, get]) {
      expect(composition.registry.operations[operationId]?.metadata).toMatchObject({
        family: 'customer-statuses-segments',
        method: 'GET',
        path:
          operationId === list ? '/api/v4/customers/statuses' : '/api/v4/customers/statuses/{id}',
        availability: 'feature-gated',
        implementation: 'custom-workflow',
        verification: 'wire-tested',
        risk: {
          effect: 'read',
          level: 'low',
          blastRadius: 'single',
          externalEffect: 'none',
          confirmation: 'never',
          reversible: true,
        },
      });
    }
  });

  it('accepts no query parameters, validates positive status IDs, and preserves sort bounds', () => {
    expect(validateOperationInput(composition.registry, list, {}).success).toBe(true);
    expect(validateOperationInput(composition.registry, list, { limit: 50 }).success).toBe(false);
    expect(
      validateOperationInput(composition.registry, list, { filter: { id: 301 } }).success,
    ).toBe(false);
    expect(validateOperationInput(composition.registry, get, { id: 1 }).success).toBe(true);
    expect(
      validateOperationInput(composition.registry, get, { id: Number.MAX_SAFE_INTEGER }).success,
    ).toBe(true);
    expect(validateOperationInput(composition.registry, get, { id: 0 }).success).toBe(false);
    expect(validateOperationInput(composition.registry, get, { id: 1.5 }).success).toBe(false);
    expect(validateOperationInput(composition.registry, get, { id: '301' }).success).toBe(false);
    expect(
      validateOperationInput(composition.registry, get, { id: 301, with: 'segments' }).success,
    ).toBe(false);
    expect(customerStatusPositiveIdSchema).toMatchObject({ type: 'integer', format: 'int64' });
    expect(customerStatusResponseSchema).toMatchObject({ type: 'object', required: ['id'] });
  });

  it('keeps response fields bounded, preserves ordering, and rejects missing or invalid IDs', () => {
    expect(
      customerStatusesReadResponseValidators[get]?.(status({ sort: -Number.MAX_SAFE_INTEGER }))
        .success,
    ).toBe(true);
    expect(
      customerStatusesReadResponseValidators[get]?.(status({ sort: Number.MAX_SAFE_INTEGER }))
        .success,
    ).toBe(true);
    expect(customerStatusesReadResponseValidators[get]?.(status({ id: 0 })).success).toBe(false);
    expect(customerStatusesReadResponseValidators[get]?.(status({ id: '301' })).success).toBe(
      false,
    );
    expect(
      customerStatusesReadResponseValidators[get]?.(status({ sort: Number.MAX_SAFE_INTEGER + 1 }))
        .success,
    ).toBe(false);
    for (const type of [0, 1, 2, 3, 4]) {
      expect(customerStatusesReadResponseValidators[get]?.(status({ type })).success).toBe(true);
    }
    expect(customerStatusesReadResponseValidators[get]?.(status({ type: 5 })).success).toBe(false);
    expect(
      customerStatusesReadResponseValidators[get]?.(
        status({ conditions: [[{ type: 'before_purchase', match: { value: 0 } }]] }),
      ).success,
    ).toBe(true);
    expect(customerStatusesReadResponseValidators[get]?.({ name: 'Missing ID' }).success).toBe(
      false,
    );
    expect(
      customerStatusesReadResponseValidators[list]?.({
        _embedded: { statuses: [status({ sort: 1 }), status({ sort: 2 })] },
        _links: { self: { href: '/api/v4/customers/statuses' } },
        future_field: 'preserved',
      }).success,
    ).toBe(true);
    expect(
      customerStatusesReadResponseValidators[list]?.({ _embedded: { statuses: [] } }).success,
    ).toBe(true);
    expect(customerStatusesReadResponseValidators[list]?.({ _embedded: {} }).success).toBe(false);
    expect(
      customerStatusesReadResponseValidators[list]?.({
        _embedded: { statuses: Array.from({ length: 251 }, () => status()) },
      }).success,
    ).toBe(false);
  });
});
