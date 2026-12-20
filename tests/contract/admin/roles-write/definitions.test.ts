import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { operationIdentityFromId } from '../../../../src/contracts/operation.js';
import {
  ROLES_DELETE_ACTION_FIELD_PATH,
  rolesCreateId,
  rolesDeleteByIdId,
  rolesUpdateByIdId,
  composeRolesWrite,
  correlateRolesCreateArguments,
  normalizeRolesWriteOverlay,
  roleRightsSchema,
  rolesWriteMutationFieldExtractors,
  rolesWriteOperationDefinitions,
  rolesWriteOverlayProjection,
  rolesWriteResponseValidators,
} from '../../../../src/operations/admin/roles-write/index.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import { validateOperationInput } from '../../../../src/registry/build.js';
import { normalizeOverlay } from '../../../../src/registry/overlay.js';

const composition = composeRolesWrite(generatedRegistry, {
  request: () => Promise.reject(new Error('unused transport')),
});
const overlay = JSON.parse(
  readFileSync(
    new URL('../../../../specs/overlays/admin/roles-write/operations.json', import.meta.url),
    'utf8',
  ),
) as unknown;

function rights() {
  return {
    future_privilege: {
      enabled: true,
      modes: ['unknown', null, 3],
    },
    nested: { preserved: 'source-opaque' },
  };
}

function role(overrides: Record<string, unknown> = {}) {
  return {
    id: 8,
    name: 'Manager',
    rights: rights(),
    _embedded: { users: [{ id: 101 }] },
    _links: {},
    ...overrides,
  };
}

describe('roles-write definitions', () => {
  it('owns exactly the three role mutation operations and consumes the overlay', () => {
    expect(Object.keys(rolesWriteOperationDefinitions)).toEqual([
      rolesCreateId,
      rolesUpdateByIdId,
      rolesDeleteByIdId,
    ]);
    expect(
      Object.values(rolesWriteOperationDefinitions).map((item) => operationIdentityFromId(item.id)),
    ).toEqual([
      { product: 'amocrm', service: 'crm', method: 'POST', path: '/api/v4/roles' },
      { product: 'amocrm', service: 'crm', method: 'PATCH', path: '/api/v4/roles/{id}' },
      { product: 'amocrm', service: 'crm', method: 'DELETE', path: '/api/v4/roles/{id}' },
    ]);
    expect(normalizeRolesWriteOverlay()).toEqual(normalizeOverlay(overlay, 't18d-roles-write'));
    expect(rolesWriteOverlayProjection).toEqual(overlay);
    for (const operationId of [rolesCreateId, rolesUpdateByIdId, rolesDeleteByIdId]) {
      expect(composition.registry.operations[operationId]?.metadata).toMatchObject({
        family: 'users-roles',
        availability: 'documented',
        implementation: 'custom-workflow',
        verification: 'wire-tested',
        risk: {
          effect:
            operationId === rolesCreateId
              ? 'create-or-action'
              : operationId === rolesUpdateByIdId
                ? 'update'
                : 'delete-or-unlink',
          level: 'high',
          confirmation: 'required',
          blastRadius: 'account',
          externalEffect: 'account-configuration-change',
          reversible: operationId !== rolesDeleteByIdId,
        },
      });
    }
  });

  it('validates exact mutation fields while keeping rights source-opaque and bounded', () => {
    expect(
      validateOperationInput(composition.registry, rolesCreateId, {
        body: [{ name: 'Manager', rights: rights(), request_id: 'role-1' }],
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composition.registry, rolesCreateId, {
        body: [{ name: 'Manager', rights: null }],
      }).success,
    ).toBe(false);
    expect(validateOperationInput(composition.registry, rolesCreateId, { body: [] }).success).toBe(
      false,
    );
    expect(
      validateOperationInput(composition.registry, rolesCreateId, {
        body: [{ name: 'Manager', unsupported: true }],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composition.registry, rolesUpdateByIdId, {
        id: Number.MAX_SAFE_INTEGER,
        body: { rights: rights(), request_id: 'update-1' },
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composition.registry, rolesUpdateByIdId, {
        id: 8,
        body: { unsupported: true },
      }).success,
    ).toBe(false);
    expect(validateOperationInput(composition.registry, rolesDeleteByIdId, { id: 8 }).success).toBe(
      true,
    );
    expect(
      validateOperationInput(composition.registry, rolesDeleteByIdId, { id: '8' }).success,
    ).toBe(false);
    expect(validateOperationInput(composition.registry, rolesDeleteByIdId, { id: 0 }).success).toBe(
      false,
    );
    if (typeof roleRightsSchema === 'boolean') throw new Error('role rights schema is boolean');
    expect(roleRightsSchema).toMatchObject({ type: 'object', maxProperties: 128 });
    expect(roleRightsSchema.additionalProperties).toEqual({ $ref: '#/$defs/rightsValue8' });
    expect(rolesWriteResponseValidators[rolesUpdateByIdId]?.(role()).success).toBe(true);
    expect(
      rolesWriteResponseValidators[rolesUpdateByIdId]?.({
        ...role(),
        rights: { future: undefined },
      }).success,
    ).toBe(false);
    expect(
      rolesWriteResponseValidators[rolesUpdateByIdId]?.({
        ...role(),
        rights: Object.fromEntries(
          Array.from({ length: 129 }, (_, index) => [`right_${index}`, true]),
        ),
      }).success,
    ).toBe(false);
  });

  it('correlates creates without changing the submitted body and extracts trusted fields', () => {
    const input = { body: [{ name: 'Manager', rights: rights() }] };
    const normalized = correlateRolesCreateArguments(input);
    expect(normalized.arguments).not.toBe(input);
    expect(normalized.arguments).toEqual(input);
    expect(normalized.correlation).toEqual({
      kind: 'create',
      count: 1,
      requestIds: [{ requestId: 'amocli-t18d-1', provided: false }],
    });
    const createExtractor = rolesWriteMutationFieldExtractors[rolesCreateId];
    const updateExtractor = rolesWriteMutationFieldExtractors[rolesUpdateByIdId];
    const deleteExtractor = rolesWriteMutationFieldExtractors[rolesDeleteByIdId];
    if (!createExtractor || !updateExtractor || !deleteExtractor) {
      throw new Error('role mutation extractor missing');
    }
    expect(createExtractor(input, composition.registry.operations[rolesCreateId]!)).toEqual([
      '/body/name',
      '/body/rights/future_privilege/enabled',
      '/body/rights/future_privilege/modes',
      '/body/rights/nested/preserved',
    ]);
    expect(
      updateExtractor(
        { id: 8, body: { name: 'Updated' } },
        composition.registry.operations[rolesUpdateByIdId]!,
      ),
    ).toEqual(['/body/name']);
    expect(deleteExtractor({ id: 8 }, composition.registry.operations[rolesDeleteByIdId]!)).toEqual(
      [ROLES_DELETE_ACTION_FIELD_PATH],
    );
  });
});
