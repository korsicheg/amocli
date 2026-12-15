import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { operationIdentityFromId } from '../../../../src/contracts/operation.js';
import {
  CUSTOMER_SEGMENT_DELETE_ACTION_FIELD_PATH,
  composeCustomerSegmentsWrite,
  customerSegmentsWriteMutationFieldExtractors,
  customerSegmentsWriteOperationDefinitions,
  customerSegmentsWriteOperationIds,
  customerSegmentsWriteOverlayProjection,
  customerSegmentsWriteResponseValidators,
  normalizeCustomerSegmentsWriteOverlay,
} from '../../../../src/operations/customer-config/segments-write/index.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import { validateOperationInput } from '../../../../src/registry/build.js';
import { normalizeOverlay } from '../../../../src/registry/overlay.js';

const create = customerSegmentsWriteOperationIds.CustomerSegments_create;
const updateById = customerSegmentsWriteOperationIds.CustomerSegments_updateById;
const deleteById = customerSegmentsWriteOperationIds.CustomerSegments_deleteById;
const composition = composeCustomerSegmentsWrite(generatedRegistry, {
  request: () => Promise.reject(new Error('unused transport')),
});
const overlay = JSON.parse(
  readFileSync(
    new URL(
      '../../../../specs/overlays/customer-config/segments-write/operations.json',
      import.meta.url,
    ),
    'utf8',
  ),
) as unknown;

function segmentResult(overrides: Record<string, unknown> = {}) {
  return {
    id: 301,
    created_at: 1714694400,
    updated_at: 1714694400,
    account_id: 12345,
    name: 'VIP',
    color: 'ae003f',
    available_products_price_types: [],
    customers_count: 0,
    custom_fields_values: [],
    _links: {},
    ...overrides,
  };
}

describe('customer segment mutation definitions', () => {
  it('owns exactly the three segment mutations and consumes the pinned overlay', () => {
    expect(Object.keys(customerSegmentsWriteOperationDefinitions)).toEqual([
      create,
      updateById,
      deleteById,
    ]);
    expect(
      Object.values(customerSegmentsWriteOperationDefinitions).map((definition) =>
        operationIdentityFromId(definition.id),
      ),
    ).toEqual([
      { product: 'amocrm', service: 'crm', method: 'POST', path: '/api/v4/customers/segments' },
      {
        product: 'amocrm',
        service: 'crm',
        method: 'PATCH',
        path: '/api/v4/customers/segments/{id}',
      },
      {
        product: 'amocrm',
        service: 'crm',
        method: 'DELETE',
        path: '/api/v4/customers/segments/{id}',
      },
    ]);
    expect(normalizeCustomerSegmentsWriteOverlay()).toEqual(
      normalizeOverlay(overlay, 't17b-customer-config-segments-write'),
    );
    expect(customerSegmentsWriteOverlayProjection).toEqual(overlay);
    expect(composition.registry.operations[create]?.metadata).toMatchObject({
      family: 'customer-statuses-segments',
      method: 'POST',
      path: '/api/v4/customers/segments',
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

  it('accepts the documented single-object create and replacement update payloads', () => {
    expect(
      validateOperationInput(composition.registry, create, {
        body: {
          name: 'VIP',
          color: 'ae003f',
          available_products_price_types: [288891],
          custom_fields_values: [
            { field_id: 7, values: [{ value: 'yes', enum_id: 8, enum_code: 'YES' }] },
            {
              field_id: 8,
              field_code: 'CHOICE',
              field_name: 'Choice',
              values: [{ enum_id: 9 }],
            },
          ],
        },
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composition.registry, create, {
        body: {
          name: 'VIP',
          custom_fields_values: Array.from({ length: 31 }, (_, index) => ({
            field_id: index + 1,
            values: [{ value: 'value' }],
          })),
        },
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composition.registry, create, {
        body: {
          name: 'VIP',
          custom_fields_values: [{ field_code: null, values: [{ value: 'value' }] }],
        },
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composition.registry, create, { body: { name: 'VIP' } }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composition.registry, create, {
        body: { name: 'VIP', request_id: 'not-supported' },
      }).success,
    ).toBe(false);
    expect(validateOperationInput(composition.registry, create, { body: [{}] }).success).toBe(
      false,
    );
    expect(validateOperationInput(composition.registry, create, { body: [] }).success).toBe(false);
    expect(
      validateOperationInput(composition.registry, create, {
        body: { name: 'VIP', conditions: [] },
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composition.registry, create, {
        body: { name: 'VIP', custom_fields_values: [{ values: [{ value: 'yes' }] }] },
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composition.registry, updateById, {
        id: Number.MAX_SAFE_INTEGER,
        body: { custom_fields_values: [] },
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composition.registry, updateById, {
        id: 301,
        body: { request_id: 'segment-update-1' },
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
        id: 0,
        body: { name: 'VIP' },
      }).success,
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

  it('requires bare create and patch response identities and keeps deletes bodyless', () => {
    expect(customerSegmentsWriteResponseValidators[create]?.(segmentResult()).success).toBe(true);
    expect(
      customerSegmentsWriteResponseValidators[create]?.(
        segmentResult({
          custom_fields_values: [
            { field_id: 7, field_code: 'PHONE', values: [{ value: '+10000000000' }] },
          ],
        }),
      ).success,
    ).toBe(true);
    expect(
      customerSegmentsWriteResponseValidators[create]?.(
        segmentResult({
          custom_fields_values: [{ field_code: null, values: [{ value: 'value' }] }],
        }),
      ).success,
    ).toBe(false);
    expect(
      customerSegmentsWriteResponseValidators[create]?.({ _embedded: { segments: [{}] } }).success,
    ).toBe(false);
    expect(customerSegmentsWriteResponseValidators[updateById]?.(segmentResult()).success).toBe(
      true,
    );
    expect(customerSegmentsWriteResponseValidators[updateById]?.({}).success).toBe(false);
    expect(customerSegmentsWriteResponseValidators[deleteById]?.({ deleted: true }).success).toBe(
      true,
    );
    expect(customerSegmentsWriteResponseValidators[deleteById]?.([]).success).toBe(false);
  });

  it('exposes trusted semantic field extractors for every mutation', () => {
    expect(Object.keys(customerSegmentsWriteMutationFieldExtractors).sort()).toEqual(
      [create, updateById, deleteById].sort(),
    );
    const createExtractor = customerSegmentsWriteMutationFieldExtractors[create];
    const deleteExtractor = customerSegmentsWriteMutationFieldExtractors[deleteById];
    const createOperation = composition.registry.operations[create];
    const deleteOperation = composition.registry.operations[deleteById];
    if (!createExtractor || !deleteExtractor || !createOperation || !deleteOperation) {
      throw new Error('customer segment mutation extractor missing');
    }
    expect(
      createExtractor(
        { body: { name: 'VIP', color: '#00ff00', available_products_price_types: [8] } },
        createOperation,
      ),
    ).toEqual(['/body/available_products_price_types', '/body/color', '/body/name']);
    expect(deleteExtractor({ id: 301 }, deleteOperation)).toEqual([
      CUSTOMER_SEGMENT_DELETE_ACTION_FIELD_PATH,
    ]);
  });
});
