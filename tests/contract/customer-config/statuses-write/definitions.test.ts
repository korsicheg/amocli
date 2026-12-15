import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { operationIdentityFromId } from '../../../../src/contracts/operation.js';
import {
  CUSTOMER_STATUS_DELETE_ACTION_FIELD_PATH,
  composeCustomerStatusesWrite,
  customerStatusesWriteMutationFieldExtractors,
  customerStatusesWriteOperationDefinitions,
  customerStatusesWriteOperationIds,
  customerStatusesWriteOverlayProjection,
  customerStatusesWriteResponseValidators,
  normalizeCustomerStatusesWriteOverlay,
} from '../../../../src/operations/customer-config/statuses-write/index.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import { validateOperationInput } from '../../../../src/registry/build.js';
import { normalizeOverlay } from '../../../../src/registry/overlay.js';

const create = customerStatusesWriteOperationIds.CustomerStatuses_create;
const updateById = customerStatusesWriteOperationIds.CustomerStatuses_updateById;
const deleteById = customerStatusesWriteOperationIds.CustomerStatuses_deleteById;
const composition = composeCustomerStatusesWrite(generatedRegistry, {
  request: () => Promise.reject(new Error('unused transport')),
});
const overlay = JSON.parse(
  readFileSync(
    new URL(
      '../../../../specs/overlays/customer-config/statuses-write/operations.json',
      import.meta.url,
    ),
    'utf8',
  ),
) as unknown;

function statusResult(requestId = 's1') {
  return {
    _embedded: { statuses: [{ id: 301, request_id: requestId, _links: {} }] },
    _links: {},
  };
}

function updatedStatus() {
  return {
    id: 301,
    name: 'Qualified',
    sort: 10,
    is_default: false,
    conditions: [],
    color: '#00ff00',
    type: 0,
    account_id: 12345,
    request_id: 'status-update-1',
    _links: {},
  };
}

describe('customer status mutation definitions', () => {
  it('owns exactly the three status mutations and consumes the pinned overlay', () => {
    expect(Object.keys(customerStatusesWriteOperationDefinitions)).toEqual([
      create,
      updateById,
      deleteById,
    ]);
    expect(
      Object.values(customerStatusesWriteOperationDefinitions).map((definition) =>
        operationIdentityFromId(definition.id),
      ),
    ).toEqual([
      { product: 'amocrm', service: 'crm', method: 'POST', path: '/api/v4/customers/statuses' },
      {
        product: 'amocrm',
        service: 'crm',
        method: 'PATCH',
        path: '/api/v4/customers/statuses/{id}',
      },
      {
        product: 'amocrm',
        service: 'crm',
        method: 'DELETE',
        path: '/api/v4/customers/statuses/{id}',
      },
    ]);
    expect(normalizeCustomerStatusesWriteOverlay()).toEqual(
      normalizeOverlay(overlay, 't17d-customer-config-statuses-write'),
    );
    expect(customerStatusesWriteOverlayProjection).toEqual(overlay);
    expect(composition.registry.operations[create]?.metadata).toMatchObject({
      family: 'customer-statuses-segments',
      method: 'POST',
      path: '/api/v4/customers/statuses',
      availability: 'feature-gated',
      implementation: 'custom-workflow',
      verification: 'wire-tested',
      risk: {
        effect: 'create-or-action',
        level: 'medium',
        reversible: true,
        blastRadius: 'batch-or-account',
        externalEffect: 'internal-crm-change',
        confirmation: 'conditional',
      },
    });
    expect(composition.registry.operations[updateById]?.metadata).toMatchObject({
      method: 'PATCH',
      path: '/api/v4/customers/statuses/{id}',
      availability: 'feature-gated',
      implementation: 'custom-workflow',
      verification: 'wire-tested',
      risk: {
        effect: 'update',
        level: 'medium',
        reversible: true,
        blastRadius: 'single',
        externalEffect: 'internal-crm-change',
        confirmation: 'conditional',
      },
    });
    expect(composition.registry.operations[deleteById]?.metadata).toMatchObject({
      method: 'DELETE',
      path: '/api/v4/customers/statuses/{id}',
      availability: 'feature-gated',
      implementation: 'custom-workflow',
      verification: 'wire-tested',
      risk: {
        effect: 'delete-or-unlink',
        level: 'high',
        reversible: false,
        blastRadius: 'single',
        externalEffect: 'internal-crm-change',
        confirmation: 'required',
      },
    });
  });

  it('enforces documented status create and patch fields', () => {
    expect(
      validateOperationInput(composition.registry, create, {
        body: [
          {
            request_id: 's1',
            name: 'Qualified',
            sort: 10,
            color: '#00ff00',
          },
        ],
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composition.registry, create, { body: [{ name: 'Qualified' }] })
        .success,
    ).toBe(false);
    expect(validateOperationInput(composition.registry, create, { body: [{}] }).success).toBe(
      false,
    );
    expect(validateOperationInput(composition.registry, create, { body: [] }).success).toBe(false);
    expect(
      validateOperationInput(composition.registry, create, {
        body: [{ name: 'Qualified', type: 'regular' }],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composition.registry, create, {
        body: [{ name: 'Qualified', pipeline_id: 1 }],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composition.registry, create, {
        body: [{ name: 'Qualified', sort: Number.MAX_SAFE_INTEGER + 1 }],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composition.registry, create, {
        body: Array.from({ length: 51 }, () => ({ name: 'Qualified' })),
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composition.registry, updateById, {
        id: Number.MAX_SAFE_INTEGER,
        body: { sort: -Number.MAX_SAFE_INTEGER },
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composition.registry, updateById, {
        id: 301,
        body: { request_id: 'status-update-1' },
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composition.registry, updateById, { id: 301, body: {} }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composition.registry, updateById, {
        id: 301,
        body: { id: 301 },
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composition.registry, updateById, {
        id: 301,
        body: { type: 'regular' },
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composition.registry, updateById, { id: 0, body: {} }).success,
    ).toBe(false);
    expect(validateOperationInput(composition.registry, deleteById, { id: 301 }).success).toBe(
      true,
    );
    expect(validateOperationInput(composition.registry, deleteById, { id: 0 }).success).toBe(false);
    expect(validateOperationInput(composition.registry, deleteById, { id: '301' }).success).toBe(
      false,
    );
    expect(
      validateOperationInput(composition.registry, deleteById, { id: 301, body: {} }).success,
    ).toBe(false);
  });

  it('requires create and patch response identities and keeps deletes bodyless', () => {
    expect(customerStatusesWriteResponseValidators[create]?.(statusResult()).success).toBe(true);
    expect(
      customerStatusesWriteResponseValidators[create]?.({ _embedded: { statuses: [{}] } }).success,
    ).toBe(false);
    expect(customerStatusesWriteResponseValidators[updateById]?.(updatedStatus()).success).toBe(
      true,
    );
    expect(customerStatusesWriteResponseValidators[updateById]?.({}).success).toBe(false);
    expect(customerStatusesWriteResponseValidators[deleteById]?.({ deleted: true }).success).toBe(
      true,
    );
    expect(customerStatusesWriteResponseValidators[deleteById]?.([]).success).toBe(false);
  });

  it('exposes trusted semantic field extractors for every mutation', () => {
    expect(Object.keys(customerStatusesWriteMutationFieldExtractors).sort()).toEqual(
      [create, updateById, deleteById].sort(),
    );
    const createExtractor = customerStatusesWriteMutationFieldExtractors[create];
    const deleteExtractor = customerStatusesWriteMutationFieldExtractors[deleteById];
    const createOperation = composition.registry.operations[create];
    const deleteOperation = composition.registry.operations[deleteById];
    if (!createExtractor || !deleteExtractor || !createOperation || !deleteOperation) {
      throw new Error('customer status mutation extractor missing');
    }
    expect(
      createExtractor(
        { body: [{ name: 'Qualified', sort: 10, color: '#00ff00' }] },
        createOperation,
      ),
    ).toEqual(['/body/color', '/body/name', '/body/sort']);
    expect(deleteExtractor({ id: 301 }, deleteOperation)).toEqual([
      CUSTOMER_STATUS_DELETE_ACTION_FIELD_PATH,
    ]);
  });
});
