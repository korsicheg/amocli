import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { operationIdentityFromId } from '../../../../src/contracts/operation.js';
import {
  catalogElementArgumentSchemas,
  catalogElementMutationFieldExtractors,
  catalogElementOperationDefinitions,
  catalogElementsOperationIds,
  catalogElementResponseValidators,
  catalogElementsCreateId,
  catalogElementsGetByIdId,
  catalogElementsListId,
  catalogElementsUpdateByIdId,
  catalogElementsUpdateId,
  compileCatalogElementRequest,
  composeCatalogElements,
  normalizeCatalogElementsOverlay,
  parseCatalogElementResponse,
} from '../../../../src/operations/catalogs/elements/index.js';
import { catalogElementsOverlayProjection } from '../../../../src/operations/catalogs/elements/overlay.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import type { BoundedHttpResponse } from '../../../../src/transport/client.js';
import { validateOperationInput } from '../../../../src/registry/build.js';
import type { ExecutorTransport } from '../../../../src/executor/index.js';

const unusedTransport: ExecutorTransport = {
  request: () => Promise.reject(new Error('unused transport')),
};
const composition = composeCatalogElements(generatedRegistry, unusedTransport);
const composed = composition.registry;
const definitions = Object.values(catalogElementOperationDefinitions);
const maxSafeInteger = Number.MAX_SAFE_INTEGER;
const overlay = JSON.parse(
  readFileSync(
    new URL('../../../../specs/overlays/catalogs/elements/operations.json', import.meta.url),
    'utf8',
  ),
) as {
  readonly operations: Readonly<
    Record<string, { readonly rawBody?: boolean; readonly requestBodySchema?: unknown }>
  >;
};

function response(
  body: unknown,
  status = 200,
  contentType = 'application/hal+json',
): BoundedHttpResponse {
  const bytes =
    body === undefined ? new Uint8Array() : new TextEncoder().encode(JSON.stringify(body));
  return {
    status,
    statusText: status === 204 ? 'No Content' : 'OK',
    headers: new Headers({ 'content-type': contentType }),
    url: 'https://example.amocrm.ru/api/v4/catalogs/9/elements',
    body: bytes,
    attempts: 1,
    text: () => new TextDecoder().decode(bytes),
    json: () => JSON.parse(new TextDecoder().decode(bytes)) as unknown,
  };
}

const element = {
  id: 701,
  catalog_id: 9,
  account_id: 12345,
  name: 'Phone',
  is_deleted: null,
  custom_fields_values: null,
  _embedded: { warning: null },
  _links: { self: { href: '/api/v4/catalogs/9/elements/701' } },
};

function definition(name: keyof typeof catalogElementsOperationIds) {
  const item = catalogElementOperationDefinitions[catalogElementsOperationIds[name]];
  if (item === undefined) throw new Error(`missing catalog element definition ${name}`);
  return item;
}

describe('catalog element lifecycle definitions', () => {
  it('owns exactly the five catalog element operations and consumes the overlay', () => {
    expect(definitions).toHaveLength(5);
    expect(Object.keys(catalogElementArgumentSchemas)).toHaveLength(5);
    expect(Object.keys(catalogElementResponseValidators)).toHaveLength(5);
    expect(definitions.map((item) => operationIdentityFromId(item.id))).toEqual([
      {
        product: 'amocrm',
        service: 'crm',
        method: 'GET',
        path: '/api/v4/catalogs/{catalog_id}/elements',
      },
      {
        product: 'amocrm',
        service: 'crm',
        method: 'GET',
        path: '/api/v4/catalogs/{catalog_id}/elements/{id}',
      },
      {
        product: 'amocrm',
        service: 'crm',
        method: 'PATCH',
        path: '/api/v4/catalogs/{catalog_id}/elements',
      },
      {
        product: 'amocrm',
        service: 'crm',
        method: 'PATCH',
        path: '/api/v4/catalogs/{catalog_id}/elements/{id}',
      },
      {
        product: 'amocrm',
        service: 'crm',
        method: 'POST',
        path: '/api/v4/catalogs/{catalog_id}/elements',
      },
    ]);
    expect(Object.keys(overlay.operations).sort()).toEqual(
      definitions.map((item) => item.id).sort(),
    );
    expect(
      normalizeCatalogElementsOverlay(catalogElementsOverlayProjection).operations,
    ).toBeDefined();
    for (const item of definitions) {
      expect(composed.operations[item.id]?.metadata.implementation).toBe('custom-workflow');
      expect(composed.operations[item.id]?.metadata.verification).toBe('wire-tested');
      expect(composed.operations[item.id]?.response?.schema).toBe(item.response.schema);
      expect(overlay.operations[item.id]?.rawBody).toBe(false);
    }
    for (const operationId of [
      catalogElementsUpdateId,
      catalogElementsUpdateByIdId,
      catalogElementsCreateId,
    ]) {
      expect(composed.operations[operationId]?.request.body?.schema).toEqual(
        overlay.operations[operationId]?.requestBodySchema,
      );
    }
  });

  it('keeps catalog and element IDs strict and accepts only documented reads and fields', () => {
    const list = definition('CatalogElements_list');
    const get = definition('CatalogElements_getById');
    const update = definition('CatalogElements_update');
    const updateById = definition('CatalogElements_updateById');
    const create = definition('CatalogElements_create');

    expect(
      validateOperationInput(composed, list.id, {
        catalog_id: maxSafeInteger,
        filter: { id: [701, 702] },
        limit: 50,
        order: { updated_at: 'desc' },
        page: 2,
        query: 'Phone',
        with: 'invoice_link',
      }).success,
    ).toBe(true);
    expect(validateOperationInput(composed, list.id, { catalog_id: 0 }).success).toBe(false);
    expect(validateOperationInput(composed, list.id, { catalog_id: '9' }).success).toBe(false);
    expect(
      validateOperationInput(composed, list.id, { catalog_id: 9, filter: { name: 'Phone' } })
        .success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, list.id, { catalog_id: 9, order: { name: 'asc' } }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, list.id, { catalog_id: 9, with: 'contacts' }).success,
    ).toBe(false);
    expect(validateOperationInput(composed, list.id, { catalog_id: 9, query: '' }).success).toBe(
      false,
    );
    expect(
      validateOperationInput(composed, get.id, { catalog_id: 9, id: 701, with: 'invoice_link' })
        .success,
    ).toBe(true);
    expect(validateOperationInput(composed, get.id, { catalog_id: 9, id: 0 }).success).toBe(false);
    expect(validateOperationInput(composed, get.id, { catalog_id: 0, id: 701 }).success).toBe(
      false,
    );

    const customFields = [{ field_id: 88, values: [{ value: { sku: 'P-1', quantity: 2 } }] }];
    expect(
      validateOperationInput(composed, update.id, {
        catalog_id: 9,
        body: [{ id: 701, name: 'Phone 2', custom_fields_values: customFields }],
      }).success,
    ).toBe(true);
    expect(validateOperationInput(composed, update.id, { catalog_id: 9, body: [] }).success).toBe(
      false,
    );
    expect(
      validateOperationInput(composed, update.id, { catalog_id: 9, body: [{ id: 0, name: 'Bad' }] })
        .success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, update.id, {
        catalog_id: 9,
        body: [{ id: 701, made_up: true }],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, updateById.id, {
        catalog_id: 9,
        id: 701,
        body: { name: 'Phone 3' },
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composed, updateById.id, { catalog_id: 9, id: 701, body: { id: 701 } })
        .success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, updateById.id, { catalog_id: 9, id: 701, body: {} }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composed, create.id, {
        catalog_id: 9,
        body: [
          {
            name: 'Phone',
            custom_fields_values: [{ field_code: 'SKU', values: [{ value: 'P-1' }] }],
          },
        ],
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composed, create.id, {
        catalog_id: 9,
        body: [{ name: 'Phone', made_up: true }],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, create.id, {
        catalog_id: 9,
        body: [{ custom_fields_values: [] }],
      }).success,
    ).toBe(false);
  });

  it('compiles deterministic filter/order/with requests, safe read retries, root arrays, and no write retries', () => {
    const signal = new AbortController().signal;
    const list = compileCatalogElementRequest(
      catalogElementsListId,
      {
        catalog_id: 9,
        filter: { id: [701, 702] },
        limit: 50,
        order: { id: 'asc' },
        page: 2,
        query: 701,
        with: 'invoice_link',
      },
      '12345',
      signal,
    );
    expect(list).toMatchObject({
      method: 'GET',
      path: '/api/v4/catalogs/9/elements',
      effect: 'read',
      headers: { accept: 'application/hal+json' },
    });
    expect(list.query).toBeInstanceOf(URLSearchParams);
    if (!(list.query instanceof URLSearchParams))
      throw new Error('catalog element query is missing');
    expect(list.query.toString()).toBe(
      'filter%5Bid%5D=701&filter%5Bid%5D=702&limit=50&order%5Bid%5D=asc&page=2&query=701&with=invoice_link',
    );
    expect(list.retryPolicy).toMatchObject({
      mode: 'safe-only',
      maxAttempts: 3,
      retryableMethods: ['GET'],
      retryableEffects: ['read'],
    });

    const get = compileCatalogElementRequest(
      catalogElementsGetByIdId,
      { catalog_id: 9, id: maxSafeInteger, with: 'invoice_link' },
      '12345',
      signal,
    );
    expect(get).toMatchObject({
      method: 'GET',
      path: '/api/v4/catalogs/9/elements/9007199254740991',
    });
    expect(get.query).toBeInstanceOf(URLSearchParams);
    if (!(get.query instanceof URLSearchParams))
      throw new Error('catalog element get query is missing');
    expect(get.query.toString()).toBe('with=invoice_link');
    expect(get.retryPolicy).toMatchObject({ maxAttempts: 3 });

    const update = compileCatalogElementRequest(
      catalogElementsUpdateId,
      {
        catalog_id: 9,
        body: [
          { id: 701, name: 'Phone' },
          { id: 702, name: 'Tablet' },
        ],
      },
      '12345',
      signal,
      composed.operations[catalogElementsUpdateId],
    );
    expect(update).toMatchObject({
      method: 'PATCH',
      path: '/api/v4/catalogs/9/elements',
      effect: 'update',
      headers: { accept: 'application/hal+json', 'content-type': 'application/json' },
      body: '[{"id":701,"name":"Phone"},{"id":702,"name":"Tablet"}]',
    });
    expect(update.retryPolicy).toBeUndefined();

    const updateById = compileCatalogElementRequest(
      catalogElementsUpdateByIdId,
      { catalog_id: 9, id: 701, body: { name: 'Phone 2' } },
      '12345',
      signal,
      composed.operations[catalogElementsUpdateByIdId],
    );
    expect(updateById).toMatchObject({
      method: 'PATCH',
      path: '/api/v4/catalogs/9/elements/701',
      body: '{"name":"Phone 2"}',
    });
    expect(updateById.retryPolicy).toBeUndefined();

    const create = compileCatalogElementRequest(
      catalogElementsCreateId,
      { catalog_id: 9, body: [{ name: 'New phone' }] },
      '12345',
      signal,
      composed.operations[catalogElementsCreateId],
    );
    expect(create).toMatchObject({
      method: 'POST',
      path: '/api/v4/catalogs/9/elements',
      effect: 'create-or-action',
      body: '[{"name":"New phone","request_id":"amocli-t15b-1"}]',
    });
    expect(create.retryPolicy).toBeUndefined();
  });

  it('preserves nullable HAL fields and rejects media, schema, correlation, and upstream errors', () => {
    const list = { _page: 1, _embedded: { elements: [element] }, _links: {} };
    expect(catalogElementResponseValidators[catalogElementsListId]?.(list).success).toBe(true);
    expect(
      catalogElementResponseValidators[catalogElementsGetByIdId]?.({
        ...element,
        invoice_link: null,
      }).success,
    ).toBe(true);
    expect(
      catalogElementResponseValidators[catalogElementsGetByIdId]?.({ ...element, id: '701' })
        .success,
    ).toBe(false);
    expect(parseCatalogElementResponse(catalogElementsListId, response(list))).toMatchObject({
      outcome: 'success',
      value: list,
    });
    expect(
      parseCatalogElementResponse(catalogElementsListId, response(list, 200, 'application/json')),
    ).toMatchObject({ outcome: 'error', error: { code: 'UPSTREAM_FAILURE' } });
    expect(
      parseCatalogElementResponse(catalogElementsListId, {
        ...response(undefined, 204),
        body: new Uint8Array(),
      }),
    ).toMatchObject({ outcome: 'success' });
    expect(
      parseCatalogElementResponse(
        catalogElementsListId,
        response({ _embedded: { elements: [{ id: 'bad' }] } }),
      ),
    ).toMatchObject({ outcome: 'error', error: { code: 'UPSTREAM_FAILURE' } });
    expect(
      parseCatalogElementResponse(
        catalogElementsCreateId,
        response({ _embedded: { elements: [{ id: 701 }] } }),
        { responseShape: 'collection', count: 1, catalogId: 9, requestIds: ['expected'] },
      ),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', retryability: 'after-reconciliation' },
    });
    expect(
      parseCatalogElementResponse(
        catalogElementsUpdateId,
        response({ _embedded: { elements: [{ id: 702, catalog_id: 9 }] } }),
        { responseShape: 'collection', count: 1, catalogId: 9, entityIds: [701] },
      ),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', retryability: 'after-reconciliation' },
    });
    expect(
      parseCatalogElementResponse(
        catalogElementsUpdateId,
        response({ _embedded: { elements: [] } }, 200, 'application/json'),
      ),
    ).toMatchObject({
      outcome: 'error',
      error: {
        code: 'UNKNOWN_OUTCOME',
        retryability: 'after-reconciliation',
        details: { reason: 'response-media-type-invalid' },
      },
    });
    expect(
      parseCatalogElementResponse(catalogElementsUpdateId, {
        ...response({ _embedded: { elements: [] } }),
        json: () => {
          throw new SyntaxError('malformed JSON');
        },
      }),
    ).toMatchObject({
      outcome: 'error',
      error: {
        code: 'UNKNOWN_OUTCOME',
        retryability: 'after-reconciliation',
        details: { reason: 'response-json-invalid' },
      },
    });
    expect(
      parseCatalogElementResponse(
        catalogElementsUpdateId,
        response({ _embedded: { elements: [{ id: 'bad' }] } }),
      ),
    ).toMatchObject({
      outcome: 'error',
      error: {
        code: 'UNKNOWN_OUTCOME',
        retryability: 'after-reconciliation',
        details: { reason: 'response-schema-invalid' },
      },
    });
    expect(
      parseCatalogElementResponse(catalogElementsUpdateId, {
        ...response(undefined, 204),
        body: new Uint8Array(),
      }),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', retryability: 'after-reconciliation' },
    });
    expect(
      parseCatalogElementResponse(catalogElementsUpdateId, response({ error: 'bad' }, 422)),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'VALIDATION_ERROR', retryability: 'never' },
    });
    expect(
      parseCatalogElementResponse(catalogElementsUpdateId, response({ error: 'auth' }, 401)),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'AUTHENTICATION_ERROR', retryability: 'never' },
    });
    expect(
      parseCatalogElementResponse(catalogElementsUpdateId, response({ error: 'timeout' }, 408)),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'TIMEOUT', retryability: 'after-reconciliation' },
    });
  });

  it('exports exactly five handlers and mutation field extractors', () => {
    expect(Object.keys(composition.customWorkflowHandlers).sort()).toEqual(
      definitions.map((item) => item.id).sort(),
    );
    expect(Object.keys(catalogElementMutationFieldExtractors).sort()).toEqual(
      [catalogElementsUpdateId, catalogElementsUpdateByIdId, catalogElementsCreateId].sort(),
    );
  });
});
