import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import { operationIdentityFromId } from '../../../../src/contracts/operation.js';
import { validateOperationInput } from '../../../../src/registry/build.js';
import type { ExecutorTransport } from '../../../../src/executor/index.js';
import {
  catalogArgumentSchemas,
  catalogOperationDefinitions,
  catalogOperationIds,
  catalogResponseValidators,
  compileCatalogRequest,
  composeCatalogs,
  normalizeCatalogOverlay,
  parseCatalogResponse,
} from '../../../../src/operations/catalogs/catalogs/index.js';
import { catalogOverlayProjection } from '../../../../src/operations/catalogs/catalogs/overlay.js';

const unusedTransport: ExecutorTransport = {
  request: () => Promise.reject(new Error('unused transport')),
};
const composition = composeCatalogs(generatedRegistry, unusedTransport);
const composed = composition.registry;
const definitions = Object.values(catalogOperationDefinitions);
const maxSafeInteger = Number.MAX_SAFE_INTEGER;
const overlay = JSON.parse(
  readFileSync(
    new URL('../../../../specs/overlays/catalogs/catalogs/operations.json', import.meta.url),
    'utf8',
  ),
) as {
  readonly operations: Readonly<
    Record<string, { readonly rawBody?: boolean; readonly requestBodySchema?: unknown }>
  >;
};

function response(body: unknown, status = 200, contentType = 'application/hal+json') {
  const bytes = new TextEncoder().encode(JSON.stringify(body));
  return {
    status,
    statusText: 'OK',
    headers: new Headers({ 'content-type': contentType }),
    url: 'https://example.amocrm.ru/api/v4/catalogs',
    body: bytes,
    attempts: 1,
    text: () => new TextDecoder().decode(bytes),
    json: () => JSON.parse(new TextDecoder().decode(bytes)) as unknown,
  };
}

describe('catalog lifecycle operation definitions', () => {
  it('owns exactly the five authoritative catalog lifecycle operations', () => {
    expect(definitions).toHaveLength(5);
    expect(Object.keys(catalogArgumentSchemas)).toHaveLength(5);
    expect(Object.keys(catalogResponseValidators)).toHaveLength(5);
    expect(definitions.map((item) => operationIdentityFromId(item.id))).toEqual([
      { product: 'amocrm', service: 'crm', method: 'GET', path: '/api/v4/catalogs' },
      { product: 'amocrm', service: 'crm', method: 'GET', path: '/api/v4/catalogs/{id}' },
      { product: 'amocrm', service: 'crm', method: 'PATCH', path: '/api/v4/catalogs' },
      { product: 'amocrm', service: 'crm', method: 'PATCH', path: '/api/v4/catalogs/{id}' },
      { product: 'amocrm', service: 'crm', method: 'POST', path: '/api/v4/catalogs' },
    ]);
    for (const definition of definitions) {
      expect(composed.operations[definition.id]?.metadata.implementation).toBe('custom-workflow');
      expect(composed.operations[definition.id]?.metadata.verification).toBe('wire-tested');
    }
  });

  it('consumes the five-operation overlay and preserves its request projections', () => {
    expect(Object.keys(overlay.operations).sort()).toEqual(
      definitions.map((definition) => definition.id).sort(),
    );
    expect(normalizeCatalogOverlay(catalogOverlayProjection).operations).toBeDefined();
    for (const definition of definitions) {
      expect(overlay.operations[definition.id]?.rawBody).toBe(false);
      expect(composed.operations[definition.id]?.request.body?.schema ?? null).toEqual(
        overlay.operations[definition.id]?.requestBodySchema ?? null,
      );
    }
  });

  it('accepts only evidenced catalog queries and strict lifecycle fields', () => {
    const list = catalogOperationIds.Catalogs_list;
    const get = catalogOperationIds.Catalogs_getById;
    const update = catalogOperationIds.Catalogs_update;
    const updateById = catalogOperationIds.Catalogs_updateById;
    const create = catalogOperationIds.Catalogs_create;

    expect(
      validateOperationInput(composed, list, { filter: { type: 'products' }, limit: 50, page: 2 })
        .success,
    ).toBe(true);
    expect(validateOperationInput(composed, list, { with: 'contacts' }).success).toBe(false);
    expect(validateOperationInput(composed, list, { filter: { name: 'products' } }).success).toBe(
      false,
    );
    expect(validateOperationInput(composed, get, { id: 1 }).success).toBe(true);
    expect(validateOperationInput(composed, get, { id: 0 }).success).toBe(false);
    expect(validateOperationInput(composed, get, { id: maxSafeInteger }).success).toBe(true);

    expect(
      validateOperationInput(composed, update, {
        body: [{ id: 10, name: 'Products', request_id: 'u1' }],
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composed, update, { body: [{ id: 10, type: 'products' }] }).success,
    ).toBe(false);
    expect(validateOperationInput(composed, update, { body: [] }).success).toBe(false);
    expect(
      validateOperationInput(composed, updateById, { id: 10, body: { name: 'Products' } }).success,
    ).toBe(true);
    expect(validateOperationInput(composed, updateById, { id: 10, body: { id: 10 } }).success).toBe(
      false,
    );
    expect(
      validateOperationInput(composed, create, { body: [{ name: 'Products', type: 'products' }] })
        .success,
    ).toBe(true);
    expect(
      validateOperationInput(composed, create, { body: [{ name: 'Products', made_up: true }] })
        .success,
    ).toBe(false);
  });

  it('compiles golden wire requests with HAL reads, root-array mutations, and no mutation retries', () => {
    const signal = new AbortController().signal;
    const list = compileCatalogRequest(
      catalogOperationIds.Catalogs_list,
      { filter: { type: 'products' }, limit: 50, page: 2 },
      '12345',
      signal,
    );
    expect(list).toMatchObject({
      method: 'GET',
      path: '/api/v4/catalogs',
      effect: 'read',
      headers: { accept: 'application/hal+json' },
    });
    expect(list.query).toBeInstanceOf(URLSearchParams);
    if (!(list.query instanceof URLSearchParams)) throw new Error('catalog list query is missing');
    expect(list.query.toString()).toBe('filter%5Btype%5D=products&limit=50&page=2');
    expect(list.retryPolicy).toMatchObject({
      mode: 'safe-only',
      maxAttempts: 3,
      retryableMethods: ['GET'],
      retryableEffects: ['read'],
    });

    const get = compileCatalogRequest(
      catalogOperationIds.Catalogs_getById,
      { id: maxSafeInteger },
      '12345',
      signal,
    );
    expect(get).toMatchObject({
      method: 'GET',
      path: '/api/v4/catalogs/9007199254740991',
      headers: { accept: 'application/hal+json' },
    });
    expect(get.retryPolicy).toMatchObject({ maxAttempts: 3 });

    const update = compileCatalogRequest(
      catalogOperationIds.Catalogs_update,
      { body: [{ id: 10, name: 'Products', request_id: 'u1' }] },
      '12345',
      signal,
      composed.operations[catalogOperationIds.Catalogs_update],
    );
    expect(update).toMatchObject({
      method: 'PATCH',
      path: '/api/v4/catalogs',
      effect: 'update',
      headers: { accept: 'application/hal+json', 'content-type': 'application/json' },
      body: '[{"id":10,"name":"Products","request_id":"u1"}]',
    });
    expect(update.retryPolicy).toBeUndefined();

    const updateById = compileCatalogRequest(
      catalogOperationIds.Catalogs_updateById,
      { id: 10, body: { name: 'Products 2' } },
      '12345',
      signal,
      composed.operations[catalogOperationIds.Catalogs_updateById],
    );
    expect(updateById).toMatchObject({
      method: 'PATCH',
      path: '/api/v4/catalogs/10',
      effect: 'update',
      body: '{"name":"Products 2"}',
    });
    expect(updateById.retryPolicy).toBeUndefined();

    const create = compileCatalogRequest(
      catalogOperationIds.Catalogs_create,
      { body: [{ name: 'Products', request_id: 'c1' }] },
      '12345',
      signal,
      composed.operations[catalogOperationIds.Catalogs_create],
    );
    expect(create).toMatchObject({
      method: 'POST',
      path: '/api/v4/catalogs',
      effect: 'create-or-action',
      body: '[{"name":"Products","request_id":"c1"}]',
    });
    expect(create.retryPolicy).toBeUndefined();
  });

  it('keeps responses HAL-compatible, preserves nullable is_deleted, and distinguishes correlation failures', () => {
    const catalog = {
      id: 10,
      name: 'Products',
      is_deleted: null,
      request_id: 'c1',
      additive: true,
    };
    const list = {
      _embedded: { catalogs: [catalog] },
      _links: { self: { href: '/api/v4/catalogs' } },
    };
    expect(catalogResponseValidators[catalogOperationIds.Catalogs_list]?.(list).success).toBe(true);
    expect(
      catalogResponseValidators[catalogOperationIds.Catalogs_getById]?.({
        id: 10,
        is_deleted: null,
      }).success,
    ).toBe(true);
    expect(
      catalogResponseValidators[catalogOperationIds.Catalogs_getById]?.({ id: '10' }).success,
    ).toBe(false);
    expect(parseCatalogResponse(catalogOperationIds.Catalogs_list, response(list))).toMatchObject({
      outcome: 'success',
      value: list,
    });
    expect(
      parseCatalogResponse(
        catalogOperationIds.Catalogs_list,
        response({}, 200, 'application/json'),
      ),
    ).toMatchObject({ outcome: 'error', error: { code: 'UPSTREAM_FAILURE' } });
    expect(
      parseCatalogResponse(catalogOperationIds.Catalogs_list, {
        ...response(undefined, 204),
        body: new Uint8Array(),
      }),
    ).toMatchObject({ outcome: 'success' });
    expect(
      parseCatalogResponse(
        catalogOperationIds.Catalogs_create,
        response({ _embedded: { catalogs: [{ id: 10 }] } }),
        { count: 1, requestIds: ['expected'] },
      ),
    ).toMatchObject({ outcome: 'error', error: { code: 'UPSTREAM_FAILURE' } });
    expect(
      parseCatalogResponse(
        catalogOperationIds.Catalogs_update,
        response({ _embedded: { catalogs: [{ id: 10, request_id: 'u1' }] } }),
        { count: 1, entityIds: [11], requestIds: ['u1'] },
      ),
    ).toMatchObject({ outcome: 'error', error: { code: 'UPSTREAM_FAILURE' } });
    expect(
      parseCatalogResponse(catalogOperationIds.Catalogs_update, response({ error: 'bad' }, 422)),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'VALIDATION_ERROR', retryability: 'never' },
    });
  });
});
