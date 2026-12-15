import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { operationIdentityFromId } from '../../../../src/contracts/operation.js';
import {
  SOURCES_DELETE_ACTION_FIELD_PATH,
  Sources_create,
  Sources_delete,
  Sources_deleteById,
  Sources_update,
  Sources_updateById,
  composeSourcesWrite,
  extractSourcesWriteMutationFieldPaths,
  normalizeSourcesWriteOverlay,
  sourcesWriteMutationFieldExtractors,
  sourcesWriteOperationDefinitions,
  sourcesWriteOverlayProjection,
  sourcesWriteResponseValidators,
} from '../../../../src/operations/admin/sources-write/index.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import { validateOperationInput } from '../../../../src/registry/build.js';
import { normalizeOverlay } from '../../../../src/registry/overlay.js';

const composition = composeSourcesWrite(generatedRegistry, {
  request: () => Promise.reject(new Error('unused transport')),
});
const overlay = JSON.parse(
  readFileSync(
    new URL('../../../../specs/overlays/admin/sources-write/operations.json', import.meta.url),
    'utf8',
  ),
) as unknown;

function services() {
  return [{ type: 'webform', config: { callback: 'https://example.test/hook', enabled: true } }];
}

function source(overrides: Record<string, unknown> = {}) {
  return {
    id: 42,
    name: 'Website source',
    pipeline_id: 7,
    external_id: 'website-42',
    default: false,
    origin_code: 'website',
    services: services(),
    request_id: 'source-1',
    _links: {},
    ...overrides,
  };
}

function collection(items: readonly Record<string, unknown>[] = [source()]) {
  return { _embedded: { sources: items }, _links: {}, _total_items: items.length };
}

describe('sources-write definitions', () => {
  it('owns the exact five pinned operations and risk classifications', () => {
    expect(Object.keys(sourcesWriteOperationDefinitions)).toEqual([
      Sources_create,
      Sources_update,
      Sources_updateById,
      Sources_delete,
      Sources_deleteById,
    ]);
    expect(
      Object.values(sourcesWriteOperationDefinitions).map((definition) =>
        operationIdentityFromId(definition.id),
      ),
    ).toEqual([
      { product: 'amocrm', service: 'crm', method: 'POST', path: '/api/v4/sources' },
      { product: 'amocrm', service: 'crm', method: 'PATCH', path: '/api/v4/sources' },
      { product: 'amocrm', service: 'crm', method: 'PATCH', path: '/api/v4/sources/{id}' },
      { product: 'amocrm', service: 'crm', method: 'DELETE', path: '/api/v4/sources' },
      { product: 'amocrm', service: 'crm', method: 'DELETE', path: '/api/v4/sources/{id}' },
    ]);
    expect(normalizeSourcesWriteOverlay()).toEqual(normalizeOverlay(overlay, 't18f-sources-write'));
    expect(sourcesWriteOverlayProjection).toEqual(overlay);
    for (const operationId of [
      Sources_create,
      Sources_update,
      Sources_updateById,
      Sources_delete,
      Sources_deleteById,
    ]) {
      expect(composition.registry.operations[operationId]?.metadata).toMatchObject({
        family: 'sources',
        availability: 'documented',
        implementation: 'custom-workflow',
        verification: 'wire-tested',
        risk: {
          level: 'high',
          confirmation: 'required',
          blastRadius: 'account',
          externalEffect: 'account-configuration-change',
          reversible: operationId !== Sources_delete && operationId !== Sources_deleteById,
        },
      });
    }
  });

  it('accepts only evidenced fields and bounded batches', () => {
    expect(
      validateOperationInput(composition.registry, Sources_create, {
        body: [
          {
            name: 'Website source',
            external_id: 'website-42',
            pipeline_id: null,
            default: false,
            origin_code: null,
            services: services(),
            request_id: 'source-1',
          },
        ],
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composition.registry, Sources_create, { body: [{ name: 'x' }] })
        .success,
    ).toBe(false);
    expect(
      validateOperationInput(composition.registry, Sources_create, {
        body: [{ name: 'x', external_id: 'x', callback: 'not-evidenced' }],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composition.registry, Sources_create, {
        body: Array.from({ length: 51 }, () => ({ name: 'x', external_id: 'x' })),
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composition.registry, Sources_update, {
        body: [{ id: 42, name: 'x' }],
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composition.registry, Sources_updateById, {
        id: 42,
        body: { default: true },
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composition.registry, Sources_updateById, { id: 42, body: { id: 42 } })
        .success,
    ).toBe(false);
    expect(
      validateOperationInput(composition.registry, Sources_delete, { body: [{ id: 42 }] }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composition.registry, Sources_deleteById, { id: 42 }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composition.registry, Sources_deleteById, { id: 42, body: {} })
        .success,
    ).toBe(false);
  });

  it('requires bounded readback identity and exposes trusted mutation fields', () => {
    expect(sourcesWriteResponseValidators[Sources_create]?.(collection()).success).toBe(true);
    expect(sourcesWriteResponseValidators[Sources_update]?.(collection()).success).toBe(true);
    expect(sourcesWriteResponseValidators[Sources_updateById]?.(collection()).success).toBe(true);
    expect(sourcesWriteResponseValidators[Sources_delete]?.({}).success).toBe(true);
    expect(
      sourcesWriteResponseValidators[Sources_deleteById]?.({ _links: {}, _embedded: {} }).success,
    ).toBe(true);
    expect(
      sourcesWriteResponseValidators[Sources_create]?.(collection([{ name: 'no id' }])).success,
    ).toBe(false);
    expect(sourcesWriteResponseValidators[Sources_delete]?.([]).success).toBe(false);

    const operations = [
      composition.registry.operations[Sources_create],
      composition.registry.operations[Sources_update],
      composition.registry.operations[Sources_updateById],
      composition.registry.operations[Sources_delete],
      composition.registry.operations[Sources_deleteById],
    ];
    if (operations.some((operation) => operation === undefined)) {
      throw new Error('source mutation operation missing');
    }
    expect(
      extractSourcesWriteMutationFieldPaths(
        { body: [{ name: 'Source', external_id: 'x', request_id: 'r' }] },
        operations[0]!,
      ),
    ).toEqual(['/body/external_id', '/body/name']);
    expect(
      extractSourcesWriteMutationFieldPaths(
        { body: [{ id: 42, name: 'Updated', request_id: 'r' }] },
        operations[1]!,
      ),
    ).toEqual(['/body/name']);
    expect(
      extractSourcesWriteMutationFieldPaths(
        { id: 42, body: { name: 'Updated', request_id: 'r' } },
        operations[2]!,
      ),
    ).toEqual(['/body/name']);
    expect(extractSourcesWriteMutationFieldPaths({ body: [{ id: 42 }] }, operations[3]!)).toEqual([
      SOURCES_DELETE_ACTION_FIELD_PATH,
    ]);
    expect(extractSourcesWriteMutationFieldPaths({ id: 42 }, operations[4]!)).toEqual([
      SOURCES_DELETE_ACTION_FIELD_PATH,
    ]);
    expect(Object.keys(sourcesWriteMutationFieldExtractors).sort()).toEqual(
      [
        Sources_create,
        Sources_update,
        Sources_updateById,
        Sources_delete,
        Sources_deleteById,
      ].sort(),
    );
  });
});
