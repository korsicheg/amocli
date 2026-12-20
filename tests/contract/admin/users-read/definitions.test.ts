import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { validateOperationInput } from '../../../../src/registry/build.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import { normalizeOverlay } from '../../../../src/registry/overlay.js';
import {
  composeUsersRead,
  normalizeUsersReadOverlay,
  userOperationDefinitions,
  userOperationIds,
  userResponseValidators,
} from '../../../../src/operations/admin/users-read/index.js';
import { usersReadOverlayProjection } from '../../../../src/operations/admin/users-read/overlay.js';

const composition = composeUsersRead(generatedRegistry, {
  request: () => Promise.reject(new Error('unused transport')),
});
const overlay = JSON.parse(
  readFileSync(
    new URL('../../../../specs/overlays/admin/users-read/operations.json', import.meta.url),
    'utf8',
  ),
) as unknown;

const list = userOperationIds.Users_list;
const get = userOperationIds.Users_getById;
const maxSafeInteger = Number.MAX_SAFE_INTEGER;

function user(overrides: Record<string, unknown> = {}) {
  return {
    id: 101,
    name: 'Alice Example',
    email: 'alice@example.test',
    lang: 'en',
    phone_number: null,
    amojo_id: null,
    user_rank: null,
    uuid: null,
    rights: {
      catalog_access: true,
      companies: { view: true },
      contacts: { view: true },
      group_id: 7,
      is_active: true,
      is_admin: false,
      is_free: false,
      leads: { view: true },
      mail_access: true,
      role_id: 8,
      status_rights: [
        {
          entity_type: 'leads',
          pipeline_id: 9,
          rights: { view: true },
          status_id: 10,
        },
      ],
      tasks: { view: true },
    },
    _embedded: {
      groups: [{ id: 7, name: 'Sales', uuid: 'group-7' }],
      roles: [
        {
          id: 8,
          name: 'Manager',
          rights: { is_active: true },
          _embedded: { users: [{ id: 101 }] },
          _links: {},
        },
      ],
    },
    _links: { self: { href: '/api/v4/users/101' } },
    ...overrides,
  };
}

describe('user read definitions', () => {
  it('owns exactly Users_list and Users_getById and consumes the checked-in overlay', () => {
    expect(Object.keys(userOperationDefinitions)).toEqual([list, get]);
    expect(normalizeUsersReadOverlay()).toEqual(normalizeOverlay(overlay, 't18a-users-read'));
    expect(usersReadOverlayProjection).toEqual(overlay);
    for (const operationId of [list, get]) {
      expect(composition.registry.operations[operationId]?.metadata).toMatchObject({
        family: 'users-roles',
        availability: 'documented',
        implementation: 'custom-workflow',
        verification: 'wire-tested',
        risk: { effect: 'read' },
      });
    }
  });

  it('validates strict user IDs, evidenced with and pagination, and rejects unevidenced filters', () => {
    expect(
      validateOperationInput(composition.registry, list, {
        limit: 50,
        page: 2,
        with: 'groups,roles',
      }).success,
    ).toBe(true);
    expect(validateOperationInput(composition.registry, list, {}).success).toBe(true);
    expect(
      validateOperationInput(composition.registry, list, { filter: { id: 101 } }).success,
    ).toBe(false);
    expect(validateOperationInput(composition.registry, list, { limit: 0 }).success).toBe(false);
    expect(validateOperationInput(composition.registry, list, { limit: 251 }).success).toBe(false);
    expect(validateOperationInput(composition.registry, list, { page: 0 }).success).toBe(false);
    expect(validateOperationInput(composition.registry, list, { with: '' }).success).toBe(false);
    expect(validateOperationInput(composition.registry, get, { id: 0 }).success).toBe(false);
    expect(validateOperationInput(composition.registry, get, { id: maxSafeInteger }).success).toBe(
      true,
    );
    expect(
      validateOperationInput(composition.registry, get, { id: 101, unexpected: true }).success,
    ).toBe(false);
  });

  it('keeps rights, groups, roles and additive HAL fields bounded by type', () => {
    const value = user({ additive_user_field: 'preserved' });
    expect(userResponseValidators[get]?.(value).success).toBe(true);
    expect(
      userResponseValidators[list]?.({
        _embedded: {
          users: [value],
          additive_relation: true,
        },
        _links: { self: { href: '/api/v4/users' }, additive_link: { href: '/next' } },
        _page: 1,
        _page_count: 1,
        _total_items: 1,
        additive_root: true,
      }).success,
    ).toBe(true);
    expect(userResponseValidators[get]?.({ id: '101' }).success).toBe(false);
    expect(userResponseValidators[get]?.({ id: 101, rights: { is_admin: 'yes' } }).success).toBe(
      false,
    );
    expect(
      userResponseValidators[get]?.({ id: 101, _embedded: { groups: [{ id: '7' }] } }).success,
    ).toBe(false);
    expect(
      userResponseValidators[get]?.({
        id: 101,
        _embedded: { roles: [{ id: 8, rights: { role_id: 0 } }] },
      }).success,
    ).toBe(false);
    expect(userResponseValidators[list]?.({ _embedded: { users: [] }, _page: null }).success).toBe(
      false,
    );
  });

  it.each([
    ['list', list, (value: unknown) => ({ _embedded: { users: [value] } })],
    ['by ID', get, (value: unknown) => value],
  ])('validates rights.group_id in the %s response', (_name, operationId, wrap) => {
    for (const groupId of [0, null, 1, maxSafeInteger]) {
      expect(
        userResponseValidators[operationId]?.(wrap(user({ rights: { group_id: groupId } })))
          .success,
      ).toBe(true);
    }
    for (const groupId of [-1, 0.5, '0', maxSafeInteger + 1]) {
      expect(
        userResponseValidators[operationId]?.(wrap(user({ rights: { group_id: groupId } })))
          .success,
      ).toBe(false);
    }
  });
});
