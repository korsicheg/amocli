import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { operationIdentityFromId } from '../../../../src/contracts/operation.js';
import {
  CUSTOM_FIELD_GROUPS_DELETE_ACTION_FIELD_PATH,
  customFieldGroupsCreateId,
  customFieldGroupsDeleteByIdId,
  customFieldGroupsGetByIdId,
  customFieldGroupsListId,
  customFieldGroupsUpdateByIdId,
  composeCustomFieldGroupsRegistry,
  createCustomFieldGroupsWorkflowHandlers,
  customFieldGroupOperationDefinitions,
  customFieldGroupResponseValidators,
  customFieldGroupsMutationFieldExtractors,
  customFieldGroupsOperationIds,
  normalizeCustomFieldGroupsOverlay,
  parseCustomFieldGroupsResponse,
  compileCustomFieldGroupsRequest,
} from '../../../../src/operations/metadata/custom-field-groups/index.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import { validateOperationInput } from '../../../../src/registry/build.js';
import type { BoundedHttpResponse } from '../../../../src/transport/client.js';

const composed = composeCustomFieldGroupsRegistry(generatedRegistry);
const overlay = JSON.parse(
  readFileSync(
    new URL(
      '../../../../specs/overlays/metadata/custom-field-groups/operations.json',
      import.meta.url,
    ),
    'utf8',
  ),
) as { readonly operations: Readonly<Record<string, unknown>> };

function response(
  body: unknown,
  status = 200,
  contentType = 'application/json',
): BoundedHttpResponse {
  const bytes =
    body === undefined ? new Uint8Array() : new TextEncoder().encode(JSON.stringify(body));
  return {
    status,
    statusText: status === 204 ? 'No Content' : 'OK',
    headers: new Headers(contentType === '' ? {} : { 'content-type': contentType }),
    url: 'https://example.amocrm.ru/api/v4/leads/custom_fields/groups',
    body: bytes,
    attempts: 1,
    text: () => new TextDecoder().decode(bytes),
    json: () => JSON.parse(new TextDecoder().decode(bytes)) as unknown,
  };
}

const group = { id: 42, name: 'Finance', sort: 10, is_predefined: false };

describe('custom-field-group definitions', () => {
  it('owns exactly the five group operations and consumes the overlay', () => {
    expect(Object.values(customFieldGroupOperationDefinitions)).toHaveLength(5);
    expect(Object.keys(customFieldGroupsOperationIds)).toEqual([
      'CustomFieldGroups_list',
      'CustomFieldGroups_getById',
      'CustomFieldGroups_updateById',
      'CustomFieldGroups_create',
      'CustomFieldGroups_deleteById',
    ]);
    expect(Object.keys(overlay.operations).sort()).toEqual(
      Object.keys(customFieldGroupOperationDefinitions).sort(),
    );
    expect(normalizeCustomFieldGroupsOverlay(overlay).operations).toEqual(
      normalizeCustomFieldGroupsOverlay().operations,
    );
    expect(
      Object.values(customFieldGroupOperationDefinitions).map((item) =>
        operationIdentityFromId(item.id),
      ),
    ).toEqual([
      {
        product: 'amocrm',
        service: 'crm',
        method: 'GET',
        path: '/api/v4/{entity_type}/custom_fields/groups',
      },
      {
        product: 'amocrm',
        service: 'crm',
        method: 'GET',
        path: '/api/v4/{entity_type}/custom_fields/groups/{id}',
      },
      {
        product: 'amocrm',
        service: 'crm',
        method: 'PATCH',
        path: '/api/v4/{entity_type}/custom_fields/groups/{id}',
      },
      {
        product: 'amocrm',
        service: 'crm',
        method: 'POST',
        path: '/api/v4/{entity_type}/custom_fields/groups',
      },
      {
        product: 'amocrm',
        service: 'crm',
        method: 'DELETE',
        path: '/api/v4/{entity_type}/custom_fields/groups/{id}',
      },
    ]);
    for (const definition of Object.values(customFieldGroupOperationDefinitions)) {
      expect(composed.operations[definition.id]?.metadata.implementation).toBe('custom-workflow');
      expect(composed.operations[definition.id]?.metadata.verification).toBe('wire-tested');
      expect(composed.operations[definition.id]?.response?.schema).toBe(definition.response.schema);
    }
    expect(composed.operations[customFieldGroupsDeleteByIdId]?.metadata.risk).toMatchObject({
      effect: 'delete-or-unlink',
      level: 'high',
      confirmation: 'required',
      reversible: false,
    });
  });

  it('validates strict entity types, numeric IDs, bounded pagination, and official fields', () => {
    expect(
      validateOperationInput(composed, customFieldGroupsListId, {
        entity_type: 'leads',
        limit: 250,
        page: 2,
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composed, customFieldGroupsListId, { entity_type: 'catalogs:42' })
        .success,
    ).toBe(true);
    expect(
      validateOperationInput(composed, customFieldGroupsListId, {
        entity_type: `catalogs:${Number.MAX_SAFE_INTEGER}`,
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composed, customFieldGroupsListId, { entity_type: 'catalogs:0' })
        .success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, customFieldGroupsListId, {
        entity_type: 'catalogs:9007199254740992',
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composed, customFieldGroupsListId, { entity_type: 'segments' })
        .success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, customFieldGroupsGetByIdId, {
        entity_type: 'contacts',
        id: 42,
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composed, customFieldGroupsGetByIdId, {
        entity_type: 'contacts',
        id: '42',
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, customFieldGroupsGetByIdId, {
        entity_type: 'contacts',
        id: 0,
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, customFieldGroupsGetByIdId, {
        entity_type: 'contacts',
        id: Number.MAX_SAFE_INTEGER + 1,
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, customFieldGroupsCreateId, {
        entity_type: 'leads',
        body: [{ name: 'Finance', sort: 10, request_id: 'group-1' }],
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composed, customFieldGroupsCreateId, {
        entity_type: 'leads',
        body: [{ name: 'Finance', unsupported: true }],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, customFieldGroupsCreateId, {
        entity_type: 'leads',
        body: [],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, customFieldGroupsUpdateByIdId, {
        entity_type: 'companies',
        id: 9,
        body: { name: 'Updated' },
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composed, customFieldGroupsUpdateByIdId, {
        entity_type: 'companies',
        id: 9,
        body: { is_predefined: true },
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, customFieldGroupsDeleteByIdId, {
        entity_type: 'customers',
        id: 9,
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composed, customFieldGroupsDeleteByIdId, {
        entity_type: 'customers',
        id: 9,
        body: {},
      }).success,
    ).toBe(false);
  });

  it('compiles exact paths, bodies, retry policy, and mutation field extractors', () => {
    const signal = new AbortController().signal;
    const list = compileCustomFieldGroupsRequest(
      customFieldGroupsListId,
      { entity_type: 'catalogs:42', limit: 25, page: 2 },
      '12345',
      signal,
      composed.operations[customFieldGroupsListId],
    );
    expect(list).toMatchObject({
      method: 'GET',
      path: '/api/v4/catalogs/42/custom_fields/groups',

      effect: 'read',
      headers: { accept: 'application/json' },
    });
    expect((list.query as URLSearchParams).toString()).toBe('limit=25&page=2');
    expect(list.retryPolicy).toMatchObject({ maxAttempts: 3, retryableMethods: ['GET'] });

    const get = compileCustomFieldGroupsRequest(
      customFieldGroupsGetByIdId,
      { entity_type: 'contacts', id: 42 },
      '12345',
      signal,
      composed.operations[customFieldGroupsGetByIdId],
    );
    expect(get.path).toBe('/api/v4/contacts/custom_fields/groups/42');
    expect(get.retryPolicy).toBeDefined();

    const update = compileCustomFieldGroupsRequest(
      customFieldGroupsUpdateByIdId,
      { entity_type: 'companies', id: 9, body: { name: 'Updated', sort: 2 } },
      '12345',
      signal,
      composed.operations[customFieldGroupsUpdateByIdId],
    );
    expect(update).toMatchObject({
      method: 'PATCH',
      path: '/api/v4/companies/custom_fields/groups/9',
      effect: 'update',
      body: '{"name":"Updated","sort":2}',
    });
    expect(update.retryPolicy).toBeUndefined();

    const create = compileCustomFieldGroupsRequest(
      customFieldGroupsCreateId,
      { entity_type: 'customers', body: [{ name: 'New' }] },
      '12345',
      signal,
      composed.operations[customFieldGroupsCreateId],
    );
    expect(create).toMatchObject({
      method: 'POST',
      path: '/api/v4/customers/custom_fields/groups',
      body: '[{"name":"New","request_id":"amocli-t14d-1"}]',
    });
    expect(create.retryPolicy).toBeUndefined();

    const remove = compileCustomFieldGroupsRequest(
      customFieldGroupsDeleteByIdId,
      { entity_type: 'contacts', id: 11 },
      '12345',
      signal,
      composed.operations[customFieldGroupsDeleteByIdId],
    );
    expect(remove).toMatchObject({
      method: 'DELETE',
      path: '/api/v4/contacts/custom_fields/groups/11',
      effect: 'delete-or-unlink',
    });
    expect(remove.body).toBeUndefined();
    expect(remove.retryPolicy).toBeUndefined();
    expect(Object.keys(customFieldGroupsMutationFieldExtractors).sort()).toEqual(
      [
        customFieldGroupsCreateId,
        customFieldGroupsDeleteByIdId,
        customFieldGroupsUpdateByIdId,
      ].sort(),
    );
    expect(
      customFieldGroupsMutationFieldExtractors[customFieldGroupsUpdateByIdId]?.(
        { body: { name: 'Updated', sort: 3 } },
        composed.operations[customFieldGroupsUpdateByIdId]!,
      ),
    ).toEqual(['/body/name', '/body/sort']);
    expect(
      customFieldGroupsMutationFieldExtractors[customFieldGroupsDeleteByIdId]?.(
        { entity_type: 'contacts', id: 11 },
        composed.operations[customFieldGroupsDeleteByIdId]!,
      ),
    ).toEqual([CUSTOM_FIELD_GROUPS_DELETE_ACTION_FIELD_PATH]);
  });

  it('validates responses, correlates creates and updates, and handles DELETE 204', () => {
    expect(
      parseCustomFieldGroupsResponse(
        customFieldGroupsListId,
        response({
          _embedded: { groups: [group] },
          _page: 1,
          _links: {},
        }),
      ),
    ).toMatchObject({ outcome: 'success' });
    expect(
      parseCustomFieldGroupsResponse(customFieldGroupsGetByIdId, response(group)),
    ).toMatchObject({ outcome: 'success' });
    expect(
      parseCustomFieldGroupsResponse(
        customFieldGroupsCreateId,
        response(
          {
            _embedded: { groups: [{ id: 43, name: 'New', request_id: 'amocli-t14d-1' }] },
          },
          200,
        ),
        {
          kind: 'create',
          count: 1,
          requestIds: [{ requestId: 'amocli-t14d-1', provided: false }],
        },
      ),
    ).toMatchObject({ outcome: 'success' });
    expect(
      parseCustomFieldGroupsResponse(customFieldGroupsUpdateByIdId, response({ id: 42 }), {
        kind: 'update-by-id',
        entityId: 42,
      }),
    ).toMatchObject({ outcome: 'success' });
    expect(
      parseCustomFieldGroupsResponse(customFieldGroupsUpdateByIdId, response({ id: 99 }), {
        kind: 'update-by-id',
        entityId: 42,
      }),
    ).toMatchObject({ outcome: 'error', error: { code: 'UPSTREAM_FAILURE' } });
    expect(
      parseCustomFieldGroupsResponse(customFieldGroupsDeleteByIdId, response(undefined, 204)),
    ).toMatchObject({ outcome: 'success' });
    expect(
      parseCustomFieldGroupsResponse(customFieldGroupsUpdateByIdId, response(undefined)),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', retryability: 'after-reconciliation' },
    });
    expect(customFieldGroupResponseValidators[customFieldGroupsGetByIdId]?.(group).success).toBe(
      true,
    );
    expect(
      customFieldGroupResponseValidators[customFieldGroupsGetByIdId]?.({ ...group, id: 0 }).success,
    ).toBe(false);
  });

  it('exports one handler for each owned operation', () => {
    const handlers = createCustomFieldGroupsWorkflowHandlers({
      request: () => Promise.reject(new Error('unused')),
    });
    expect(Object.keys(handlers).sort()).toEqual(
      Object.keys(customFieldGroupOperationDefinitions).sort(),
    );
  });
});
