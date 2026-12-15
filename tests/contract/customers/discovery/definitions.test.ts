import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import { validateOperationInput } from '../../../../src/registry/build.js';
import { normalizeOverlay } from '../../../../src/registry/overlay.js';
import {
  composeCustomers,
  customerOperationDefinitions,
  customerOperationIds,
  customerResponseValidators,
  normalizeCustomerOverlay,
} from '../../../../src/operations/customers/discovery/index.js';
import { customerOverlayProjection } from '../../../../src/operations/customers/discovery/overlay.js';

const composition = composeCustomers(generatedRegistry, {
  request: () => Promise.reject(new Error('unused transport')),
});
const overlay = JSON.parse(
  readFileSync(
    new URL('../../../../specs/overlays/customers/discovery/operations.json', import.meta.url),
    'utf8',
  ),
) as unknown;

const list = customerOperationIds.Customers_list;
const get = customerOperationIds.Customers_getById;
const maxSafeInteger = Number.MAX_SAFE_INTEGER;

function customer(overrides: Record<string, unknown> = {}) {
  return {
    id: 101,
    name: 'Acme Customer',
    next_price: null,
    next_price_with_minor_units: 125.5,
    ltv: 1000,
    ltv_with_minor_units: 1000.25,
    average_check: null,
    average_check_with_minor_units: 250.75,
    custom_fields_values: null,
    _embedded: {
      contacts: [{ id: 11, _links: {} }],
      companies: [],
      catalog_elements: [],
      segments: [],
      tags: [],
    },
    ...overrides,
  };
}

describe('customer discovery definitions', () => {
  it('composes exactly the two feature-gated reads and consumes the checked-in overlay', () => {
    expect(Object.keys(customerOperationDefinitions)).toEqual([list, get]);
    expect(normalizeCustomerOverlay()).toEqual(
      normalizeOverlay(overlay, 't16a-customers-discovery'),
    );
    expect(customerOverlayProjection).toEqual(overlay);
    expect(customerOverlayProjection.source_metadata.sdk_behavior.array_query_encoding).toBe(
      'bracket-suffix',
    );
    expect(
      customerOverlayProjection.source_metadata.response_behavior.integer_money_fields,
    ).toEqual(['next_price', 'ltv', 'average_check']);
    for (const operationId of [list, get]) {
      expect(composition.registry.operations[operationId]?.metadata).toMatchObject({
        availability: 'feature-gated',
        implementation: 'custom-workflow',
        verification: 'wire-tested',
      });
    }
  });

  it('validates strict evidenced IDs, filters, ordering, pagination and with', () => {
    expect(
      validateOperationInput(composition.registry, list, {
        filter: {
          id: [1, 2],
          name: ['Acme'],
          created_at: { from: 1, to: 2 },
          custom_fields_values: { '7': ['VIP'] },
        },
        limit: 50,
        order: { created_at: 'asc' },
        page: 2,
        query: 'Acme',
        with: 'contacts,companies',
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composition.registry, list, { filter: { made_up: 1 } }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composition.registry, list, { filter: { id: [0] } }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composition.registry, list, { order: { made_up: 'asc' } }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composition.registry, list, { order: { id: 'up' } }).success,
    ).toBe(false);
    expect(validateOperationInput(composition.registry, list, { limit: 0 }).success).toBe(false);
    expect(validateOperationInput(composition.registry, list, { page: 0 }).success).toBe(false);
    expect(validateOperationInput(composition.registry, list, { with: '' }).success).toBe(false);
    expect(validateOperationInput(composition.registry, get, { id: 0 }).success).toBe(false);
    expect(validateOperationInput(composition.registry, get, { id: maxSafeInteger }).success).toBe(
      true,
    );
    expect(
      validateOperationInput(composition.registry, get, { id: 7, with: 'segments' }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composition.registry, get, { id: 7, unexpected: true }).success,
    ).toBe(false);
  });

  it('accepts additive HAL links, embedded relations, nullable and minor-unit monetary fields', () => {
    const value = {
      ...customer({ extra_customer_field: 'preserved' }),
      _links: { self: { href: '/api/v4/customers/101' } },
    };
    expect(customerResponseValidators[get]?.(value).success).toBe(true);
    expect(
      customerResponseValidators[get]?.({
        id: 101,
        next_price: -1,
        ltv: -2,
        average_check: -3,
        next_price_with_minor_units: -1.25,
        ltv_with_minor_units: -2.5,
        average_check_with_minor_units: -3.75,
      }).success,
    ).toBe(true);
    expect(customerResponseValidators[get]?.({ id: 101, next_price: 1.25 }).success).toBe(false);
    expect(
      customerResponseValidators[list]?.({
        _embedded: { customers: [value] },
        _links: { self: { href: '/api/v4/customers' } },
        _page: 1,
      }).success,
    ).toBe(true);
    expect(customerResponseValidators[list]?.({ _embedded: { customers: [] } }).success).toBe(true);
    expect(customerResponseValidators[get]?.({ id: '101' }).success).toBe(false);
  });
});
