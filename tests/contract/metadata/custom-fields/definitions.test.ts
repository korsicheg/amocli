import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { operationIdentityFromId } from '../../../../src/contracts/operation.js';
import {
  CUSTOM_FIELDS_DELETE_ACTION_FIELD_PATH,
  CUSTOM_FIELDS_MAX_PROPERTIES,
  compileCustomFieldsRequest,
  composeCustomFieldsRegistry,
  createCustomFieldsWorkflowHandlers,
  customFieldArgumentSchemas,
  customFieldOperationDefinitions,
  customFieldResponseValidators,
  customFieldTypes,
  customFieldsCreateId,
  customFieldsDeleteByIdId,
  customFieldsGetByIdId,
  customFieldsListId,
  customFieldsMutationFieldExtractors,
  customFieldsOperationIds,
  customFieldsUpdateByIdId,
  customFieldsUpdateId,
  normalizeCustomFieldsOverlay,
  parseCustomFieldsResponse,
} from '../../../../src/operations/metadata/custom-fields/index.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import { validateOperationInput } from '../../../../src/registry/build.js';
import type { BoundedHttpResponse } from '../../../../src/transport/client.js';

const composed = composeCustomFieldsRegistry(generatedRegistry);
const overlay = JSON.parse(
  readFileSync(
    new URL('../../../../specs/overlays/metadata/custom-fields/operations.json', import.meta.url),
    'utf8',
  ),
) as { readonly operations: Readonly<Record<string, unknown>> };

function response(
  body: unknown,
  status = 200,
  contentType = 'application/hal+json',
): BoundedHttpResponse {
  const bytes =
    body === undefined ? new Uint8Array() : new TextEncoder().encode(JSON.stringify(body));
  return {
    status,
    statusText: status === 200 ? 'OK' : 'No Content',
    headers: new Headers(contentType === '' ? {} : { 'content-type': contentType }),
    url: 'https://example.amocrm.ru/api/v4/leads/custom_fields',
    body: bytes,
    attempts: 1,
    text: () => new TextDecoder().decode(bytes),
    json: () => JSON.parse(new TextDecoder().decode(bytes)) as unknown,
  };
}

const field = {
  id: 101,
  name: 'Budget',
  type: 'numeric',
  code: 'BUDGET',
  is_multiple: false,
  is_required: false,
  is_deletable: true,
  is_visible: true,
  sort: 10,
  enums: [{ id: 1, value: 'One', sort: 1, code: 'one', additive: true }],
  settings: null,
  entity_type: 'leads',
  group_id: null,
  is_predefined: false,
  is_api_only: false,
  required_statuses: [{ status_id: 11, pipeline_id: 12 }],
  nested: null,
  request_id: 'create-1',
  additive_field: true,
};

function definition(name: keyof typeof customFieldsOperationIds) {
  const item = customFieldOperationDefinitions[customFieldsOperationIds[name]];
  if (item === undefined) throw new Error(`missing custom-field definition ${name}`);
  return item;
}

describe('custom-field lifecycle definitions', () => {
  it('owns exactly the six authoritative custom-field operations and no group operations', () => {
    const definitions = Object.values(customFieldOperationDefinitions);
    expect(definitions).toHaveLength(6);
    expect(Object.keys(customFieldArgumentSchemas)).toHaveLength(6);
    expect(Object.keys(customFieldResponseValidators)).toHaveLength(6);
    expect(Object.keys(customFieldsOperationIds)).toEqual([
      'CustomFields_list',
      'CustomFields_getById',
      'CustomFields_update',
      'CustomFields_updateById',
      'CustomFields_create',
      'CustomFields_deleteById',
    ]);
    expect(customFieldTypes).toEqual(
      expect.arrayContaining(['text', 'numeric', 'multiselect', 'chained_list', 'monetary']),
    );
    expect(definitions.map((item) => operationIdentityFromId(item.id))).toEqual([
      {
        product: 'amocrm',
        service: 'crm',
        method: 'GET',
        path: '/api/v4/{entity_type}/custom_fields',
      },
      {
        product: 'amocrm',
        service: 'crm',
        method: 'GET',
        path: '/api/v4/{entity_type}/custom_fields/{id}',
      },
      {
        product: 'amocrm',
        service: 'crm',
        method: 'PATCH',
        path: '/api/v4/{entity_type}/custom_fields',
      },
      {
        product: 'amocrm',
        service: 'crm',
        method: 'PATCH',
        path: '/api/v4/{entity_type}/custom_fields/{id}',
      },
      {
        product: 'amocrm',
        service: 'crm',
        method: 'POST',
        path: '/api/v4/{entity_type}/custom_fields',
      },
      {
        product: 'amocrm',
        service: 'crm',
        method: 'DELETE',
        path: '/api/v4/{entity_type}/custom_fields/{id}',
      },
    ]);
    expect(Object.keys(overlay.operations).sort()).toEqual(
      [customFieldsCreateId, customFieldsUpdateByIdId, customFieldsUpdateId].sort(),
    );
    const normalizedOverlay = normalizeCustomFieldsOverlay(overlay);
    for (const item of definitions) {
      expect(composed.operations[item.id]?.metadata.implementation).toBe('custom-workflow');
      expect(composed.operations[item.id]?.metadata.verification).toBe('wire-tested');
      expect(composed.operations[item.id]?.response?.schema).toBe(item.response.schema);
    }
    expect(composed.operations[customFieldsDeleteByIdId]?.metadata.risk).toMatchObject({
      effect: 'delete-or-unlink',
      level: 'high',
      confirmation: 'required',
    });
    expect(normalizedOverlay.operations[customFieldsUpdateId]?.requestBodySchema).toBeDefined();
    expect(Object.keys(customFieldOperationDefinitions).some((id) => id.includes('/groups'))).toBe(
      false,
    );
  });

  it('closes entity and numeric ID inputs and rejects unsupported filter/order parameters', () => {
    const list = definition('CustomFields_list');
    const get = definition('CustomFields_getById');
    const update = definition('CustomFields_update');
    const updateById = definition('CustomFields_updateById');
    const create = definition('CustomFields_create');
    const remove = definition('CustomFields_deleteById');
    expect(
      validateOperationInput(composed, list.id, {
        entity_type: 'contacts',
        limit: 250,
        page: 2,
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composed, get.id, { entity_type: 'companies', id: 101 }).success,
    ).toBe(true);
    expect(validateOperationInput(composed, list.id, { entity_type: 'segments' }).success).toBe(
      false,
    );
    expect(
      validateOperationInput(composed, list.id, { entity_type: 'leads', filter: {} }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, list.id, { entity_type: 'leads', order: {} }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, get.id, { entity_type: 'leads', id: '101' }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, get.id, {
        entity_type: 'leads',
        id: Number.MAX_SAFE_INTEGER + 1,
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, create.id, {
        entity_type: 'leads',
        body: [{ name: 'Text', type: 'text', settings: { visible: true } }],
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composed, create.id, {
        entity_type: 'leads',
        body: [{ name: 'Select', type: 'multiselect', enums: [{ value: 'A', sort: 1 }] }],
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composed, create.id, {
        entity_type: 'leads',
        body: [{ name: 'Missing type' }],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, create.id, {
        entity_type: 'leads',
        body: [{ name: 'Unknown type', type: 'made_up' }],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, create.id, {
        entity_type: 'leads',
        body: [{ name: 'Unknown', type: 'text', unsupported: true }],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, create.id, {
        entity_type: 'leads',
        body: [{ name: 'Bad settings', type: 'text', settings: null }],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, update.id, {
        entity_type: 'leads',
        body: [
          { id: 1, name: 'Updated', type: 'chained_list', enums: [{ value: 'A', extra: true }] },
        ],
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composed, update.id, {
        entity_type: 'leads',
        body: [{ name: 'Missing id' }],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, updateById.id, {
        entity_type: 'leads',
        id: 1,
        body: { type: 'tracking_data', settings: { callback: 'x' } },
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composed, updateById.id, {
        entity_type: 'leads',
        id: 1,
        body: { id: 2 },
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, remove.id, { entity_type: 'leads', id: 1 }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composed, remove.id, { entity_type: 'leads', id: 1, body: {} })
        .success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, update.id, {
        entity_type: 'leads',
        body: Array.from({ length: 50 }, (_, index) => ({ id: index + 1 })),
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composed, update.id, {
        entity_type: 'leads',
        body: Array.from({ length: 51 }, (_, index) => ({ id: index + 1 })),
      }).success,
    ).toBe(false);
  });

  it('compiles exact paths, root bodies, correlation inputs, extractors, and retry policy', () => {
    const signal = new AbortController().signal;
    const listRequest = compileCustomFieldsRequest(
      customFieldsListId,
      { entity_type: 'leads', limit: 2, page: 3 },
      '12345',
      signal,
      composed.operations[customFieldsListId],
    );
    expect(listRequest).toMatchObject({
      method: 'GET',
      path: '/api/v4/leads/custom_fields',
      effect: 'read',
      headers: { accept: 'application/hal+json' },
    });
    expect((listRequest.query as URLSearchParams).toString()).toBe('limit=2&page=3');
    expect(listRequest.retryPolicy).toMatchObject({
      mode: 'safe-only',
      maxAttempts: 3,
      retryableMethods: ['GET'],
      retryableEffects: ['read'],
    });
    const getRequest = compileCustomFieldsRequest(
      customFieldsGetByIdId,
      { entity_type: 'contacts', id: 42 },
      '12345',
      signal,
      composed.operations[customFieldsGetByIdId],
    );
    expect(getRequest.path).toBe('/api/v4/contacts/custom_fields/42');
    expect(getRequest.retryPolicy).toBeDefined();
    const updateRequest = compileCustomFieldsRequest(
      customFieldsUpdateId,
      { entity_type: 'leads', body: [{ id: 7, name: 'Updated' }] },
      '12345',
      signal,
      composed.operations[customFieldsUpdateId],
    );
    expect(updateRequest).toMatchObject({
      method: 'PATCH',
      path: '/api/v4/leads/custom_fields',
      effect: 'update',
      headers: { accept: 'application/hal+json', 'content-type': 'application/json' },
      body: '[{"id":7,"name":"Updated"}]',
    });
    expect(updateRequest.retryPolicy).toBeUndefined();
    const updateByIdRequest = compileCustomFieldsRequest(
      customFieldsUpdateByIdId,
      { entity_type: 'companies', id: 8, body: { type: 'numeric' } },
      '12345',
      signal,
      composed.operations[customFieldsUpdateByIdId],
    );
    expect(updateByIdRequest.path).toBe('/api/v4/companies/custom_fields/8');
    expect(updateByIdRequest.retryPolicy).toBeUndefined();
    const createRequest = compileCustomFieldsRequest(
      customFieldsCreateId,
      { entity_type: 'customers', body: [{ request_id: 'create-1', name: 'New', type: 'text' }] },
      '12345',
      signal,
      composed.operations[customFieldsCreateId],
    );
    expect(createRequest).toMatchObject({
      method: 'POST',
      path: '/api/v4/customers/custom_fields',
      body: '[{"request_id":"create-1","name":"New","type":"text"}]',
    });
    expect(createRequest.retryPolicy).toBeUndefined();
    const deleteRequest = compileCustomFieldsRequest(
      customFieldsDeleteByIdId,
      { entity_type: 'contacts', id: 9 },
      '12345',
      signal,
      composed.operations[customFieldsDeleteByIdId],
    );
    expect(deleteRequest).toMatchObject({
      method: 'DELETE',
      path: '/api/v4/contacts/custom_fields/9',
      effect: 'delete-or-unlink',
    });
    expect(deleteRequest.body).toBeUndefined();
    expect(deleteRequest.retryPolicy).toBeUndefined();
    expect(Object.keys(customFieldsMutationFieldExtractors).sort()).toEqual(
      [
        customFieldsCreateId,
        customFieldsDeleteByIdId,
        customFieldsUpdateByIdId,
        customFieldsUpdateId,
      ].sort(),
    );
    expect(
      customFieldsMutationFieldExtractors[customFieldsUpdateId]?.(
        {
          body: [{ id: 7, name: 'Updated', settings: { currency: 'RUB' } }],
        },
        composed.operations[customFieldsUpdateId]!,
      ),
    ).toEqual(['/body/id', '/body/name', '/body/settings/currency']);
    expect(
      customFieldsMutationFieldExtractors[customFieldsDeleteByIdId]?.(
        { entity_type: 'contacts', id: 9 },
        composed.operations[customFieldsDeleteByIdId]!,
      ),
    ).toEqual([CUSTOM_FIELDS_DELETE_ACTION_FIELD_PATH]);
  });

  it('validates HAL responses, correlates writes, handles delete 204, and normalizes errors', () => {
    const createResponse = parseCustomFieldsResponse(
      customFieldsCreateId,
      response({ _embedded: { custom_fields: [{ ...field, request_id: 'create-1' }] } }, 201),
      {
        kind: 'create',
        count: 1,
        requestIds: [{ requestId: 'create-1', provided: true }],
      },
    );
    expect(createResponse).toMatchObject({ outcome: 'success' });
    expect(
      parseCustomFieldsResponse(
        customFieldsUpdateId,
        response({
          _embedded: {
            custom_fields: [
              { ...field, id: 101, request_id: '0' },
              { ...field, id: 102, request_id: '1' },
            ],
          },
        }),
        {
          kind: 'update',
          count: 2,
          requestIds: [
            { requestId: '0', provided: false },
            { requestId: '1', provided: false },
          ],
        },
      ),
    ).toMatchObject({ outcome: 'success' });
    expect(
      parseCustomFieldsResponse(
        customFieldsUpdateByIdId,
        response({ _embedded: { custom_fields: [{ ...field, id: 103 }] } }),
        { kind: 'update-by-id', entityId: 103 },
      ),
    ).toMatchObject({ outcome: 'success' });
    expect(
      parseCustomFieldsResponse(customFieldsDeleteByIdId, response(undefined, 204)),
    ).toMatchObject({
      outcome: 'success',
    });
    expect(parseCustomFieldsResponse(customFieldsListId, response(undefined, 204))).toMatchObject({
      outcome: 'success',
    });
    expect(
      customFieldResponseValidators[customFieldsListId]?.({
        _page: 1,
        _links: { self: { href: '/api/v4/leads/custom_fields' } },
        _embedded: { custom_fields: [field] },
        additive_root: true,
      }).success,
    ).toBe(true);
    expect(customFieldResponseValidators[customFieldsGetByIdId]?.(field).success).toBe(true);
    expect(
      customFieldResponseValidators[customFieldsGetByIdId]?.({ ...field, id: 0 }).success,
    ).toBe(false);
    expect(
      customFieldResponseValidators[customFieldsGetByIdId]?.({
        ...field,
        settings: Object.fromEntries(
          Array.from({ length: CUSTOM_FIELDS_MAX_PROPERTIES + 1 }, (_, index) => [
            `key-${index}`,
            true,
          ]),
        ),
      }).success,
    ).toBe(false);
    expect(
      parseCustomFieldsResponse(customFieldsListId, response({ error: 'bad' }, 422)),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'VALIDATION_ERROR', retryability: 'never' },
    });
    expect(
      parseCustomFieldsResponse(customFieldsListId, response({ error: 'auth' }, 401)),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'AUTHENTICATION_ERROR', retryability: 'never' },
    });
    expect(
      parseCustomFieldsResponse(customFieldsListId, response({ error: 'busy' }, 429)),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'THROTTLED', retryability: 'safe' },
    });
    expect(
      parseCustomFieldsResponse(customFieldsDeleteByIdId, response({ error: 'busy' }, 429)),
    ).toMatchObject({ outcome: 'error', error: { code: 'THROTTLED', retryability: 'never' } });
    expect(parseCustomFieldsResponse(customFieldsCreateId, response(undefined, 204))).toMatchObject(
      {
        outcome: 'error',
        error: { code: 'UPSTREAM_FAILURE' },
      },
    );
    expect(
      parseCustomFieldsResponse(customFieldsListId, response({}, 200, 'text/plain')),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'UPSTREAM_FAILURE' },
    });
    expect(parseCustomFieldsResponse(customFieldsListId, response('{not-json}'))).toMatchObject({
      outcome: 'error',
      error: { code: 'UPSTREAM_FAILURE' },
    });
  });

  it('creates handlers for exactly the six definitions', () => {
    const handlers = createCustomFieldsWorkflowHandlers({
      request: () => Promise.reject(new Error('unused')),
    });
    expect(Object.keys(handlers).sort()).toEqual(
      Object.keys(customFieldOperationDefinitions).sort(),
    );
  });
});
