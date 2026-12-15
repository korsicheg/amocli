import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { operationIdentityFromId } from '../../../../src/contracts/operation.js';
import {
  ROLES_DELETE_ACTION_FIELD_PATH,
  Roles_create,
  Roles_deleteById,
  Roles_updateById,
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
      Roles_create,
      Roles_updateById,
      Roles_deleteById,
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
    for (const operationId of [Roles_create, Roles_updateById, Roles_deleteById]) {
      expect(composition.registry.operations[operationId]?.metadata).toMatchObject({
        family: 'users-roles',
        availability: 'documented',
        implementation: 'custom-workflow',
        verification: 'wire-tested',
        risk: {
          effect:
            operationId === Roles_create
              ? 'create-or-action'
              : operationId === Roles_updateById
                ? 'update'
                : 'delete-or-unlink',
          level: 'high',
          confirmation: 'required',
          blastRadius: 'account',
          externalEffect: 'account-configuration-change',
          reversible: operationId !== Roles_deleteById,
        },
      });
    }
  });

  it('validates exact mutation fields while keeping rights source-opaque and bounded', () => {
    expect(
      validateOperationInput(composition.registry, Roles_create, {
        body: [{ name: 'Manager', rights: rights(), request_id: 'role-1' }],
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composition.registry, Roles_create, {
        body: [{ name: 'Manager', rights: null }],
      }).success,
    ).toBe(false);
    expect(validateOperationInput(composition.registry, Roles_create, { body: [] }).success).toBe(
      false,
    );
    expect(
      validateOperationInput(composition.registry, Roles_create, {
        body: [{ name: 'Manager', unsupported: true }],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composition.registry, Roles_updateById, {
        id: Number.MAX_SAFE_INTEGER,
        body: { rights: rights(), request_id: 'update-1' },
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composition.registry, Roles_updateById, {
        id: 8,
        body: { unsupported: true },
      }).success,
    ).toBe(false);
    expect(validateOperationInput(composition.registry, Roles_deleteById, { id: 8 }).success).toBe(
      true,
    );
    expect(
      validateOperationInput(composition.registry, Roles_deleteById, { id: '8' }).success,
    ).toBe(false);
    expect(validateOperationInput(composition.registry, Roles_deleteById, { id: 0 }).success).toBe(
      false,
    );
    if (typeof roleRightsSchema === 'boolean') throw new Error('role rights schema is boolean');
    expect(roleRightsSchema).toMatchObject({ type: 'object', maxProperties: 128 });
    expect(roleRightsSchema.additionalProperties).toEqual({ $ref: '#/$defs/rightsValue8' });
    expect(rolesWriteResponseValidators[Roles_updateById]?.(role()).success).toBe(true);
    expect(
      rolesWriteResponseValidators[Roles_updateById]?.({
        ...role(),
        rights: { future: undefined },
      }).success,
    ).toBe(false);
    expect(
      rolesWriteResponseValidators[Roles_updateById]?.({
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
    const createExtractor = rolesWriteMutationFieldExtractors[Roles_create];
    const updateExtractor = rolesWriteMutationFieldExtractors[Roles_updateById];
    const deleteExtractor = rolesWriteMutationFieldExtractors[Roles_deleteById];
    if (!createExtractor || !updateExtractor || !deleteExtractor) {
      throw new Error('role mutation extractor missing');
    }
    expect(createExtractor(input, composition.registry.operations[Roles_create]!)).toEqual([
      '/body/name',
      '/body/rights/future_privilege/enabled',
      '/body/rights/future_privilege/modes',
      '/body/rights/nested/preserved',
    ]);
    expect(
      updateExtractor(
        { id: 8, body: { name: 'Updated' } },
        composition.registry.operations[Roles_updateById]!,
      ),
    ).toEqual(['/body/name']);
    expect(deleteExtractor({ id: 8 }, composition.registry.operations[Roles_deleteById]!)).toEqual([
      ROLES_DELETE_ACTION_FIELD_PATH,
    ]);
  });
});
