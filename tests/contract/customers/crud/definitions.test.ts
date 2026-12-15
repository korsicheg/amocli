import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { operationIdentityFromId } from '../../../../src/contracts/operation.js';
import {
  composeCustomerCrud,
  customerCrudMutationFieldExtractors,
  customerCrudOperationDefinitions,
  customerCrudOperationIds,
  customerCrudResponseValidators,
  CUSTOMERS_CRUD_BATCH_MAX,
  normalizeCustomerCrudOverlay,
} from '../../../../src/operations/customers/crud/index.js';
import { customersOverlayProjection } from '../../../../src/operations/customers/crud/overlay.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import { validateOperationInput } from '../../../../src/registry/build.js';
import { normalizeOverlay } from '../../../../src/registry/overlay.js';

const composition = composeCustomerCrud(generatedRegistry, {
  request: () => Promise.reject(new Error('unused transport')),
});
const composed = composition.registry;
const definitions = Object.values(customerCrudOperationDefinitions);
const overlay = JSON.parse(
  readFileSync(
    new URL('../../../../specs/overlays/customers/crud/operations.json', import.meta.url),
    'utf8',
  ),
) as unknown;

const create = customerCrudOperationIds.Customers_create;
const update = customerCrudOperationIds.Customers_update;
const updateById = customerCrudOperationIds.Customers_updateById;

function response(value: unknown) {
  return value;
}

describe('customer CRUD definitions', () => {
  it('owns exactly the three feature-gated mutations and consumes the overlay', () => {
    expect(definitions).toHaveLength(3);
    expect(definitions.map((definition) => operationIdentityFromId(definition.id))).toEqual([
      { product: 'amocrm', service: 'crm', method: 'POST', path: '/api/v4/customers' },
      { product: 'amocrm', service: 'crm', method: 'PATCH', path: '/api/v4/customers' },
      { product: 'amocrm', service: 'crm', method: 'PATCH', path: '/api/v4/customers/{id}' },
    ]);
    expect(normalizeCustomerCrudOverlay()).toEqual(
      normalizeOverlay(overlay, 't16b-customers-crud'),
    );
    expect(customersOverlayProjection).toEqual(overlay);
    for (const operationId of [create, update, updateById]) {
      expect(composed.operations[operationId]?.metadata).toMatchObject({
        availability: 'feature-gated',
        implementation: 'custom-workflow',
        verification: 'wire-tested',
      });
      expect(composed.operations[operationId]?.request.body?.schema).toEqual(
        overlay &&
          (overlay as { operations: Record<string, { requestBodySchema?: unknown }> }).operations[
            operationId
          ]?.requestBodySchema,
      );
    }
  });

  it('enforces official customer fields, money, custom fields, and root-array forms', () => {
    expect(
      validateOperationInput(composed, create, {
        body: [
          {
            request_id: 'c1',
            name: 'Customer',
            next_price: -100,
            next_date: 1714694400,
            periodicity: 30,
            responsible_user_id: 0,
            custom_fields_values: [
              { field_code: 'VIP', values: [{ value: 'yes', enum_code: 'YES' }] },
              { field_id: 7, values: [{ value: 1, enum_id: 8 }] },
            ],
            tags_to_add: [{ name: 'vip' }],
            _embedded: { segments: [{ id: 3 }] },
          },
        ],
      }).success,
    ).toBe(true);
    expect(validateOperationInput(composed, create, { body: [{}] }).success).toBe(true);
    expect(validateOperationInput(composed, create, { body: [{ next_price: 1.25 }] }).success).toBe(
      false,
    );
    expect(
      validateOperationInput(composed, create, {
        body: [{ custom_fields_values: [{ field_id: 7, values: [{ value: null }] }] }],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, create, {
        body: [{ custom_fields_values: [{ field_id: 7, field_code: 'VIP', values: [] }] }],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, create, {
        body: [{ _embedded: { contacts: [{ id: 1 }] } }],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, update, {
        body: [{ id: 10, next_price: 0, _embedded: { tags: null, segments: null } }],
      }).success,
    ).toBe(true);
    expect(validateOperationInput(composed, update, { body: [] }).success).toBe(false);
    expect(validateOperationInput(composed, update, { body: [{ id: 0 }] }).success).toBe(false);
    expect(
      validateOperationInput(composed, updateById, { id: 10, body: { name: 'Updated' } }).success,
    ).toBe(true);
    expect(validateOperationInput(composed, updateById, { id: 10, body: { id: 10 } }).success).toBe(
      false,
    );
    expect(validateOperationInput(composed, updateById, { id: 0, body: {} }).success).toBe(false);
    expect(
      validateOperationInput(composed, create, {
        body: Array.from({ length: CUSTOMERS_CRUD_BATCH_MAX + 1 }, () => ({})),
      }).success,
    ).toBe(false);
  });

  it('requires collection readback shapes and operation-specific correlation fields', () => {
    expect(
      customerCrudResponseValidators[create]?.({
        _embedded: { customers: [{ id: 101, request_id: 'c1' }] },
        _links: {},
      }).success,
    ).toBe(true);
    expect(
      customerCrudResponseValidators[update]?.({
        _embedded: { customers: [{ id: 101, updated_at: 1714694400 }] },
      }).success,
    ).toBe(true);
    expect(customerCrudResponseValidators[updateById]?.({ id: 101 }).success).toBe(false);
    expect(customerCrudResponseValidators[create]?.({ id: 101 }).success).toBe(false);
    expect(
      customerCrudResponseValidators[update]?.({
        _embedded: { customers: [{ id: '101', updated_at: 1 }] },
      }).success,
    ).toBe(false);
    expect(response({ _embedded: { customers: [] } })).toEqual({
      _embedded: { customers: [] },
    });
  });

  it('exposes one field extractor for every mutation', () => {
    expect(Object.keys(customerCrudMutationFieldExtractors).sort()).toEqual(
      [create, update, updateById].sort(),
    );
    const extractor = customerCrudMutationFieldExtractors[create];
    const operation = composed.operations[create];
    if (extractor === undefined || operation === undefined) throw new Error('extractor missing');
    expect(extractor({ body: [{ name: 'Customer' }] }, operation)).toContain('/body/name');
  });
});
