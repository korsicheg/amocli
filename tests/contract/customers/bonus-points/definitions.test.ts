import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { operationIdentityFromId } from '../../../../src/contracts/operation.js';
import { validateOperationInput } from '../../../../src/registry/build.js';
import { normalizeOverlay } from '../../../../src/registry/overlay.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import {
  composeCustomerBonusPoints,
  customerBonusPointsMutationFieldExtractors,
  customerBonusPointsOperationDefinitions,
  customerBonusPointsOperationIds,
  customerBonusPointsResponseValidators,
  customerBonusPointsOverlayProjection,
  normalizeCustomerBonusPointsOverlay,
} from '../../../../src/operations/customers/bonus-points/index.js';

const change = customerBonusPointsOperationIds.CustomerBonusPoints_change;
const composition = composeCustomerBonusPoints(generatedRegistry, {
  request: () => Promise.reject(new Error('unused transport')),
});
const overlay = JSON.parse(
  readFileSync(
    new URL('../../../../specs/overlays/customers/bonus-points/operations.json', import.meta.url),
    'utf8',
  ),
) as unknown;

function input(body: unknown, customer_id: unknown = 101) {
  return { customer_id, body };
}

describe('customer bonus points definitions', () => {
  it('owns exactly CustomerBonusPoints_change, consumes the overlay, and preserves the gate', () => {
    expect(Object.keys(customerBonusPointsOperationDefinitions)).toEqual([change]);
    expect(operationIdentityFromId(change)).toEqual({
      product: 'amocrm',
      service: 'crm',
      method: 'POST',
      path: '/api/v4/customers/{customer_id}/bonus_points',
    });
    expect(normalizeCustomerBonusPointsOverlay()).toEqual(
      normalizeOverlay(overlay, 't16e-customers-bonus-points'),
    );
    expect(customerBonusPointsOverlayProjection).toEqual(overlay);
    expect(composition.registry.operations[change]?.metadata).toMatchObject({
      family: 'customers',
      method: 'POST',
      path: '/api/v4/customers/{customer_id}/bonus_points',
      availability: 'feature-gated',
      implementation: 'custom-workflow',
      verification: 'wire-tested',
      risk: {
        effect: 'create-or-action',
        level: 'high',
        blastRadius: 'customer',
        externalEffect: 'financial-record-change',
        confirmation: 'always',
        reversible: false,
      },
    });
    expect(composition.registry.operations[change]?.request.body).toMatchObject({
      required: true,
      mediaType: 'application/json',
      rawBodyUnwrapped: false,
    });
    expect(composition.registry.operations[change]?.response).toMatchObject({
      mediaType: 'application/hal+json',
    });
  });

  it('validates strict customer IDs, one evidenced integer earn or redeem amount, and no extra fields', () => {
    expect(validateOperationInput(composition.registry, change, input({ earn: 500 })).success).toBe(
      true,
    );
    expect(
      validateOperationInput(composition.registry, change, input({ redeem: 500 })).success,
    ).toBe(true);
    expect(
      validateOperationInput(composition.registry, change, input({ earn: Number.MAX_SAFE_INTEGER }))
        .success,
    ).toBe(true);
    expect(validateOperationInput(composition.registry, change, input({ earn: 0 })).success).toBe(
      true,
    );
    for (const value of [-1, Number.MAX_SAFE_INTEGER + 1, 1.5, '500']) {
      expect(
        validateOperationInput(composition.registry, change, input({ earn: value })).success,
      ).toBe(false);
      expect(
        validateOperationInput(composition.registry, change, input({ redeem: value })).success,
      ).toBe(false);
    }
    expect(validateOperationInput(composition.registry, change, input({})).success).toBe(false);
    expect(
      validateOperationInput(composition.registry, change, input({ earn: 1, redeem: 1 })).success,
    ).toBe(false);
    expect(
      validateOperationInput(
        composition.registry,
        change,
        input({ earn: 1, operation_type: 'manual' }),
      ).success,
    ).toBe(false);
    expect(
      validateOperationInput(
        composition.registry,
        change,
        input({ redeem: 1, reason: 'adjustment' }),
      ).success,
    ).toBe(false);
    expect(
      validateOperationInput(composition.registry, change, input({ earn: 1 }, 0)).success,
    ).toBe(false);
    expect(
      validateOperationInput(
        composition.registry,
        change,
        input({ earn: 1 }, Number.MAX_SAFE_INTEGER),
      ).success,
    ).toBe(true);
    expect(
      validateOperationInput(composition.registry, change, input({ earn: 1 }, '101')).success,
    ).toBe(false);
    expect(
      validateOperationInput(composition.registry, change, input({ earn: 1 }, 1.1)).success,
    ).toBe(false);
  });

  it('requires the integer response balance and exposes semantic mutation fields', () => {
    expect(customerBonusPointsResponseValidators[change]?.({ bonus_points: 534 }).success).toBe(
      true,
    );
    expect(
      customerBonusPointsResponseValidators[change]?.({ bonus_points: Number.MAX_SAFE_INTEGER })
        .success,
    ).toBe(true);
    expect(customerBonusPointsResponseValidators[change]?.({ bonus_points: -1 }).success).toBe(
      false,
    );
    expect(customerBonusPointsResponseValidators[change]?.({ bonus_points: 534.5 }).success).toBe(
      false,
    );
    expect(customerBonusPointsResponseValidators[change]?.({ bonus_points: '534' }).success).toBe(
      false,
    );
    expect(customerBonusPointsResponseValidators[change]?.({}).success).toBe(false);
    const extractor = customerBonusPointsMutationFieldExtractors[change];
    const operation = composition.registry.operations[change];
    if (extractor === undefined || operation === undefined)
      throw new Error('bonus points extractor missing');
    expect(extractor({ customer_id: 101, body: { earn: 500 } }, operation)).toEqual(['/body/earn']);
    expect(extractor({ customer_id: 101, body: { redeem: 250 } }, operation)).toEqual([
      '/body/redeem',
    ]);
  });
});
