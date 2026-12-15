import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { operationIdentityFromId } from '../../../../src/contracts/operation.js';
import { validateOperationInput } from '../../../../src/registry/build.js';
import { normalizeOverlay } from '../../../../src/registry/overlay.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import {
  composeCustomerConfigModeSegments,
  customerConfigModeSegmentsMutationFieldExtractors,
  customerConfigModeSegmentsOperationDefinitions,
  customerConfigModeSegmentsOperationIds,
  customerConfigModeSegmentsOverlayProjection,
  customerConfigModeSegmentsResponseValidators,
  customerModeBodySchema,
  normalizeCustomerConfigModeSegmentsOverlay,
} from '../../../../src/operations/customer-config/mode-segments-read/index.js';

const mode = customerConfigModeSegmentsOperationIds.CustomersMode_setMode;
const list = customerConfigModeSegmentsOperationIds.CustomerSegments_list;
const get = customerConfigModeSegmentsOperationIds.CustomerSegments_getById;
const composition = composeCustomerConfigModeSegments(generatedRegistry, {
  request: () => Promise.reject(new Error('unused transport')),
});
const overlay = JSON.parse(
  readFileSync(
    new URL(
      '../../../../specs/overlays/customer-config/mode-segments-read/operations.json',
      import.meta.url,
    ),
    'utf8',
  ),
) as unknown;

function segment(overrides: Record<string, unknown> = {}) {
  return {
    id: 301,
    name: 'VIP customers',
    color: '#00ff00',
    created_at: 1714694400,
    updated_at: 1714694500,
    customers_count: 12,
    custom_fields_values: [
      { field_id: 7, values: [{ value: 'VIP', enum_id: 8, enum_code: 'VIP' }] },
    ],
    _links: {},
    ...overrides,
  };
}

describe('customer config mode and segment definitions', () => {
  it('owns exactly the mode write and two segment reads and consumes the overlay', () => {
    expect(Object.keys(customerConfigModeSegmentsOperationDefinitions)).toEqual([mode, list, get]);
    expect(
      Object.values(customerConfigModeSegmentsOperationDefinitions).map((definition) =>
        operationIdentityFromId(definition.id),
      ),
    ).toEqual([
      { product: 'amocrm', service: 'crm', method: 'PATCH', path: '/api/v4/customers/mode' },
      { product: 'amocrm', service: 'crm', method: 'GET', path: '/api/v4/customers/segments' },
      {
        product: 'amocrm',
        service: 'crm',
        method: 'GET',
        path: '/api/v4/customers/segments/{id}',
      },
    ]);
    expect(normalizeCustomerConfigModeSegmentsOverlay()).toEqual(
      normalizeOverlay(overlay, 't17a-customer-config-mode-segments-read'),
    );
    expect(customerConfigModeSegmentsOverlayProjection).toEqual(overlay);
    expect(composition.registry.operations[mode]?.metadata).toMatchObject({
      family: 'customers',
      method: 'PATCH',
      path: '/api/v4/customers/mode',
      availability: 'feature-gated',
      implementation: 'custom-workflow',
      verification: 'wire-tested',
      risk: {
        effect: 'update',
        level: 'medium',
        reversible: true,
        blastRadius: 'batch-or-account',
        externalEffect: 'internal-crm-change',
        confirmation: 'conditional',
      },
    });
    for (const operationId of [list, get]) {
      expect(composition.registry.operations[operationId]?.metadata).toMatchObject({
        family: 'customer-statuses-segments',
        method: 'GET',
        availability: 'feature-gated',
        implementation: 'custom-workflow',
        verification: 'wire-tested',
        risk: {
          effect: 'read',
          level: 'low',
          blastRadius: 'single',
          externalEffect: 'none',
          confirmation: 'never',
        },
      });
    }
    expect(customerModeBodySchema).toMatchObject({
      type: 'object',
      required: ['is_enabled', 'mode'],
      additionalProperties: false,
      maxProperties: 2,
    });
  });

  it('validates strict mode fields and bounded segment identifiers', () => {
    expect(
      validateOperationInput(composition.registry, mode, {
        body: { is_enabled: true, mode: 'segments' },
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composition.registry, mode, {
        body: { is_enabled: false, mode: 'periodicity' },
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composition.registry, mode, { body: { mode: 'segments' } }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composition.registry, mode, {
        body: { is_enabled: true, mode: 'unknown' },
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composition.registry, mode, {
        body: { is_enabled: true, mode: 'segments', extra: true },
      }).success,
    ).toBe(false);
    expect(validateOperationInput(composition.registry, mode, { body: {} }).success).toBe(false);
    expect(validateOperationInput(composition.registry, list, {}).success).toBe(true);
    expect(validateOperationInput(composition.registry, list, { extra: true }).success).toBe(false);
    expect(validateOperationInput(composition.registry, get, { id: 1 }).success).toBe(true);
    expect(
      validateOperationInput(composition.registry, get, { id: Number.MAX_SAFE_INTEGER }).success,
    ).toBe(true);
    expect(validateOperationInput(composition.registry, get, { id: 0 }).success).toBe(false);
    expect(validateOperationInput(composition.registry, get, { id: 1.5 }).success).toBe(false);
    expect(validateOperationInput(composition.registry, get, { id: '1' }).success).toBe(false);
  });

  it('requires segment identifiers while accepting bounded additive HAL fields', () => {
    expect(customerConfigModeSegmentsResponseValidators[get]?.(segment()).success).toBe(true);
    expect(
      customerConfigModeSegmentsResponseValidators[get]?.(
        segment({
          custom_fields_values: [
            { field_id: 7, field_code: 'PHONE', values: [{ value: '+10000000000' }] },
          ],
        }),
      ).success,
    ).toBe(true);
    expect(
      customerConfigModeSegmentsResponseValidators[list]?.({
        _embedded: { segments: [segment()] },
        _links: { self: { href: '/api/v4/customers/segments' } },
      }).success,
    ).toBe(true);
    expect(
      customerConfigModeSegmentsResponseValidators[get]?.({ name: 'Missing ID' }).success,
    ).toBe(false);
    expect(customerConfigModeSegmentsResponseValidators[get]?.(segment({ id: 0 })).success).toBe(
      false,
    );
    expect(
      customerConfigModeSegmentsResponseValidators[get]?.(
        segment({ customers_count: Number.MAX_SAFE_INTEGER + 1 }),
      ).success,
    ).toBe(false);
    expect(
      customerConfigModeSegmentsResponseValidators[get]?.(
        segment({ custom_fields_values: [{ values: [{ value: null }] }] }),
      ).success,
    ).toBe(false);
    expect(
      customerConfigModeSegmentsResponseValidators[get]?.(
        segment({ custom_fields_values: [{ field_code: null, values: [{ value: 'value' }] }] }),
      ).success,
    ).toBe(false);
    expect(
      customerConfigModeSegmentsResponseValidators[get]?.(
        segment({
          custom_fields_values: Array.from({ length: 31 }, (_, index) => ({
            field_id: index + 1,
            values: [{ value: 'value' }],
          })),
        }),
      ).success,
    ).toBe(false);
    expect(
      customerConfigModeSegmentsResponseValidators[mode]?.({
        is_enabled: true,
        mode: 'segments',
        extra: 'preserved',
      }).success,
    ).toBe(true);
    expect(customerConfigModeSegmentsResponseValidators[mode]?.({ mode: 'segments' }).success).toBe(
      false,
    );
  });

  it('exposes a trusted extractor only for the configuration write', () => {
    expect(Object.keys(customerConfigModeSegmentsMutationFieldExtractors)).toEqual([mode]);
    const extractor = customerConfigModeSegmentsMutationFieldExtractors[mode];
    const operation = composition.registry.operations[mode];
    if (extractor === undefined || operation === undefined)
      throw new Error('mode extractor missing');
    expect(extractor({ body: { is_enabled: true, mode: 'segments' } }, operation)).toEqual([
      '/body/is_enabled',
      '/body/mode',
    ]);
  });
});
