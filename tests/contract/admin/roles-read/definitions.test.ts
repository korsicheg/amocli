import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { operationIdentityFromId } from '../../../../src/contracts/operation.js';
import {
  composeRolesReadOperations,
  normalizeRolesReadOverlay,
  roleOperationDefinitions,
  roleResponseValidators,
  rolesReadOperationIds,
  roleRightsSchema,
} from '../../../../src/operations/admin/roles-read/index.js';
import { rolesReadOverlayProjection } from '../../../../src/operations/admin/roles-read/overlay.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import { validateOperationInput } from '../../../../src/registry/build.js';
import { normalizeOverlay } from '../../../../src/registry/overlay.js';

const composition = composeRolesReadOperations(generatedRegistry, {
  request: () => Promise.reject(new Error('unused transport')),
});
const overlay = JSON.parse(
  readFileSync(
    new URL('../../../../specs/overlays/admin/roles-read/operations.json', import.meta.url),
    'utf8',
  ),
) as unknown;

const list = rolesReadOperationIds.Roles_list;
const get = rolesReadOperationIds.Roles_getById;
const maxSafeInteger = Number.MAX_SAFE_INTEGER;

function rights() {
  return {
    catalog_access: true,
    companies: { view: 'A', edit: 'M', add: 'D', delete: 'A', export: 'G' },
    contacts: { view: 'A', edit: 'M', add: 'D', delete: 'A', export: 'G' },
    group_id: 7,
    is_active: true,
    is_admin: false,
    is_free: false,
    leads: { view: 'A', edit: 'M', add: 'D', delete: 'A', export: 'G' },
    mail_access: true,
    role_id: null,
    status_rights: [
      {
        entity_type: 'leads',
        pipeline_id: 9,
        status_id: 10,
        rights: { view: 'A', edit: 'D', delete: 'A', export: 'D' },
      },
    ],
    tasks: { edit: 'A', delete: 'D' },
  };
}

function role(overrides: Record<string, unknown> = {}) {
  return {
    id: 8,
    name: 'Manager',
    rights: rights(),
    _embedded: { users: [{ id: 101 }, { id: 102 }] },
    _links: { self: { href: '/api/v4/roles/8' } },
    ...overrides,
  };
}

describe('role read definitions', () => {
  it('owns exactly Roles_list and Roles_getById and consumes the golden overlay', () => {
    expect(Object.keys(roleOperationDefinitions)).toEqual([list, get]);
    expect(normalizeRolesReadOverlay()).toEqual(normalizeOverlay(overlay, 't18c-roles-read'));
    expect(rolesReadOverlayProjection).toEqual(overlay);
    const responseBehavior = (
      (overlay as Record<string, unknown>)['source_metadata'] as Record<string, unknown>
    )['response_behavior'] as Record<string, unknown>;
    expect(responseBehavior).toMatchObject({
      rights_projection: 'source-opaque-bounded-json-safe-map',
      rights_max_properties: 128,
      rights_max_depth: 8,
    });
    expect(responseBehavior['rights_action_values']).toBeUndefined();
    expect(operationIdentityFromId(list)).toEqual({
      product: 'amocrm',
      service: 'crm',
      method: 'GET',
      path: '/api/v4/roles',
    });
    expect(operationIdentityFromId(get)).toEqual({
      product: 'amocrm',
      service: 'crm',
      method: 'GET',
      path: '/api/v4/roles/{id}',
    });
    for (const operationId of [list, get]) {
      expect(composition.registry.operations[operationId]?.metadata).toMatchObject({
        family: 'users-roles',
        availability: 'documented',
        implementation: 'custom-workflow',
        verification: 'wire-tested',
        risk: {
          effect: 'read',
          level: 'low',
          confirmation: 'never',
          blastRadius: 'single',
          externalEffect: 'none',
          reversible: true,
        },
      });
    }
  });

  it('validates strict role IDs, evidenced with and bounded pagination', () => {
    expect(
      validateOperationInput(composition.registry, list, {
        limit: 50,
        page: 2,
        with: 'users',
      }).success,
    ).toBe(true);
    expect(validateOperationInput(composition.registry, list, {}).success).toBe(true);
    expect(validateOperationInput(composition.registry, list, { filter: { id: 8 } }).success).toBe(
      false,
    );
    expect(validateOperationInput(composition.registry, list, { limit: 0 }).success).toBe(false);
    expect(validateOperationInput(composition.registry, list, { limit: 251 }).success).toBe(false);
    expect(validateOperationInput(composition.registry, list, { page: 0 }).success).toBe(false);
    expect(validateOperationInput(composition.registry, list, { with: '' }).success).toBe(false);
    expect(validateOperationInput(composition.registry, get, { id: 0 }).success).toBe(false);
    expect(validateOperationInput(composition.registry, get, { id: maxSafeInteger }).success).toBe(
      true,
    );
    expect(
      validateOperationInput(composition.registry, get, { id: 8, unexpected: true }).success,
    ).toBe(false);
  });

  it('keeps role rights source-opaque while bounding JSON-safe additive values', () => {
    const value = role({
      additive_role_field: 'preserved',
      rights: {
        is_admin: 'unknown-future-value',
        leads: 'all',
        future_nested: { enabled: 'maybe', scopes: ['read', null, false] },
        future_array: [1, { mode: 'preview' }],
      },
    });
    expect(roleResponseValidators[get]?.(value).success).toBe(true);
    expect(
      roleResponseValidators[list]?.({
        _embedded: { roles: [value], additive_relation: true },
        _links: { self: { href: '/api/v4/roles' }, additive_link: { href: '/next' } },
        _page: 1,
        _page_count: 1,
        _total_items: 1,
        additive_root: true,
      }).success,
    ).toBe(true);
    expect(roleResponseValidators[get]?.({ id: '8' }).success).toBe(false);
    expect(roleResponseValidators[get]?.({ id: 8, rights: { future: undefined } }).success).toBe(
      false,
    );
    expect(roleResponseValidators[get]?.({ id: 8, rights: { future: Number.NaN } }).success).toBe(
      false,
    );
    expect(
      roleResponseValidators[get]?.({
        id: 8,
        rights: Object.fromEntries(
          Array.from({ length: 129 }, (_, index) => [`future_${index}`, true]),
        ),
      }).success,
    ).toBe(false);
    expect(
      roleResponseValidators[get]?.({
        id: 8,
        rights: { future: Array.from({ length: 129 }, () => true) },
      }).success,
    ).toBe(false);
    expect(
      roleResponseValidators[get]?.({ id: 8, _embedded: { users: [{ id: '101' }] } }).success,
    ).toBe(false);
    expect(roleResponseValidators[list]?.({ _embedded: { roles: [] }, _page: null }).success).toBe(
      false,
    );
    if (typeof roleRightsSchema === 'boolean') throw new Error('role rights schema is boolean');
    expect(roleRightsSchema).toMatchObject({ type: 'object', maxProperties: 128 });
    expect(roleRightsSchema.additionalProperties).toBeTypeOf('object');
  });
});
