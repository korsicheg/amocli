import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { operationIdentityFromId } from '../../../../src/contracts/operation.js';
import {
  SOURCES_DELETE_ACTION_FIELD_PATH,
  sourcesCreateId,
  sourcesDeleteId,
  sourcesDeleteByIdId,
  sourcesUpdateId,
  sourcesUpdateByIdId,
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
      sourcesCreateId,
      sourcesUpdateId,
      sourcesUpdateByIdId,
      sourcesDeleteId,
      sourcesDeleteByIdId,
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
      sourcesCreateId,
      sourcesUpdateId,
      sourcesUpdateByIdId,
      sourcesDeleteId,
      sourcesDeleteByIdId,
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
          reversible: operationId !== sourcesDeleteId && operationId !== sourcesDeleteByIdId,
        },
      });
    }
  });

  it('accepts only evidenced fields and bounded batches', () => {
    expect(
      validateOperationInput(composition.registry, sourcesCreateId, {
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
      validateOperationInput(composition.registry, sourcesCreateId, { body: [{ name: 'x' }] })
        .success,
    ).toBe(false);
    expect(
      validateOperationInput(composition.registry, sourcesCreateId, {
        body: [{ name: 'x', external_id: 'x', callback: 'not-evidenced' }],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composition.registry, sourcesCreateId, {
        body: Array.from({ length: 51 }, () => ({ name: 'x', external_id: 'x' })),
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composition.registry, sourcesUpdateId, {
        body: [{ id: 42, name: 'x' }],
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composition.registry, sourcesUpdateByIdId, {
        id: 42,
        body: { default: true },
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composition.registry, sourcesUpdateByIdId, {
        id: 42,
        body: { id: 42 },
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composition.registry, sourcesDeleteId, { body: [{ id: 42 }] }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composition.registry, sourcesDeleteByIdId, { id: 42 }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composition.registry, sourcesDeleteByIdId, { id: 42, body: {} })
        .success,
    ).toBe(false);
  });

  it('requires bounded readback identity and exposes trusted mutation fields', () => {
    expect(sourcesWriteResponseValidators[sourcesCreateId]?.(collection()).success).toBe(true);
    expect(sourcesWriteResponseValidators[sourcesUpdateId]?.(collection()).success).toBe(true);
    expect(sourcesWriteResponseValidators[sourcesUpdateByIdId]?.(collection()).success).toBe(true);
    expect(sourcesWriteResponseValidators[sourcesDeleteId]?.({}).success).toBe(true);
    expect(
      sourcesWriteResponseValidators[sourcesDeleteByIdId]?.({ _links: {}, _embedded: {} }).success,
    ).toBe(true);
    expect(
      sourcesWriteResponseValidators[sourcesCreateId]?.(collection([{ name: 'no id' }])).success,
    ).toBe(false);
    expect(sourcesWriteResponseValidators[sourcesDeleteId]?.([]).success).toBe(false);

    const operations = [
      composition.registry.operations[sourcesCreateId],
      composition.registry.operations[sourcesUpdateId],
      composition.registry.operations[sourcesUpdateByIdId],
      composition.registry.operations[sourcesDeleteId],
      composition.registry.operations[sourcesDeleteByIdId],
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
        sourcesCreateId,
        sourcesUpdateId,
        sourcesUpdateByIdId,
        sourcesDeleteId,
        sourcesDeleteByIdId,
      ].sort(),
    );
  });
});
