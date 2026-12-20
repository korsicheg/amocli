import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { operationIdentityFromId } from '../../../../src/contracts/operation.js';
import {
  composeSourcesReadOperations,
  normalizeSourcesReadOverlay,
  sourceExternalIdSchema,
  sourceOperationDefinitions,
  sourceResponseValidators,
  sourceServicesSchema,
  sourcesReadOperationIds,
} from '../../../../src/operations/admin/sources-read/index.js';
import { sourcesReadOverlayProjection } from '../../../../src/operations/admin/sources-read/overlay.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import { validateOperationInput } from '../../../../src/registry/build.js';
import { normalizeOverlay } from '../../../../src/registry/overlay.js';

const composition = composeSourcesReadOperations(generatedRegistry, {
  request: () => Promise.reject(new Error('unused transport')),
});
const overlay = JSON.parse(
  readFileSync(
    new URL('../../../../specs/overlays/admin/sources-read/operations.json', import.meta.url),
    'utf8',
  ),
) as unknown;

const list = sourcesReadOperationIds.Sources_list;
const get = sourcesReadOperationIds.Sources_getById;
const maxSafeInteger = Number.MAX_SAFE_INTEGER;

function source(overrides: Record<string, unknown> = {}) {
  return {
    id: 42,
    name: 'Website source',
    pipeline_id: 7,
    external_id: 'website-42',
    default: false,
    origin_code: 'website',
    services: [
      {
        type: 'whatsapp',
        pages: [{ id: 'page-1', name: 'Inbox', link: 'https://example.test/inbox' }],
        params: { future_channel_flag: true },
      },
    ],
    _links: { self: { href: '/api/v4/sources/42' } },
    ...overrides,
  };
}

describe('source read definitions', () => {
  it('owns exactly Sources_list and Sources_getById and consumes the pinned overlay', () => {
    expect(Object.keys(sourceOperationDefinitions)).toEqual([list, get]);
    expect(normalizeSourcesReadOverlay()).toEqual(normalizeOverlay(overlay, 't18e-sources-read'));
    expect(sourcesReadOverlayProjection).toEqual(overlay);
    expect(operationIdentityFromId(list)).toEqual({
      product: 'amocrm',
      service: 'crm',
      method: 'GET',
      path: '/api/v4/sources',
    });
    expect(operationIdentityFromId(get)).toEqual({
      product: 'amocrm',
      service: 'crm',
      method: 'GET',
      path: '/api/v4/sources/{id}',
    });
    for (const operationId of [list, get]) {
      expect(composition.registry.operations[operationId]?.metadata).toMatchObject({
        family: 'sources',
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

  it('keeps the source filter exact and does not invent pagination or website-button arguments', () => {
    expect(
      validateOperationInput(composition.registry, list, {
        filter: { external_id: ['website-42', 7, false] },
      }).success,
    ).toBe(true);
    expect(validateOperationInput(composition.registry, list, {}).success).toBe(true);
    expect(validateOperationInput(composition.registry, list, { filter: {} }).success).toBe(true);
    expect(validateOperationInput(composition.registry, list, { limit: 50 }).success).toBe(false);
    expect(validateOperationInput(composition.registry, list, { page: 2 }).success).toBe(false);
    expect(validateOperationInput(composition.registry, list, { filter: { id: 42 } }).success).toBe(
      false,
    );
    expect(
      validateOperationInput(composition.registry, list, {
        filter: { external_id: Array.from({ length: 251 }, () => 'source') },
      }).success,
    ).toBe(false);
    expect(validateOperationInput(composition.registry, get, { id: maxSafeInteger }).success).toBe(
      true,
    );
    expect(validateOperationInput(composition.registry, get, { id: 0 }).success).toBe(false);
    expect(
      validateOperationInput(composition.registry, get, { id: 42, with: 'services' }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composition.registry, get, { id: 42, unexpected: true }).success,
    ).toBe(false);
  });

  it('preserves opaque identifiers and bounded service/channel projections without coercion', () => {
    for (const externalId of ['phone-1', 17, true]) {
      expect(sourceResponseValidators[get]?.(source({ external_id: externalId })).success).toBe(
        true,
      );
    }
    expect(
      sourceResponseValidators[list]?.({
        _embedded: {
          sources: [
            source({ external_id: 17, origin_code: null }),
            source({ external_id: false, services: ['whatsapp', 'email'] }),
          ],
          future_relation: { channel_id: 'opaque-channel' },
        },
        _links: { self: { href: '/api/v4/sources' } },
        _total_items: 2,
        future_root: true,
      }).success,
    ).toBe(true);
    expect(sourceResponseValidators[get]?.({ id: '42' }).success).toBe(false);
    expect(sourceResponseValidators[get]?.(source({ external_id: {} })).success).toBe(false);
    expect(sourceResponseValidators[get]?.(source({ pipeline_id: 0 })).success).toBe(false);
    expect(
      sourceResponseValidators[get]?.(
        source({ services: [{ future: Array.from({ length: 129 }, () => true) }] }),
      ).success,
    ).toBe(false);
    expect(
      sourceResponseValidators[get]?.(
        source({
          services: [Object.fromEntries(Array.from({ length: 129 }, (_, i) => [`k${i}`, true]))],
        }),
      ).success,
    ).toBe(false);
    expect(
      sourceResponseValidators[list]?.({ _embedded: { sources: [] }, _total_items: -1 }).success,
    ).toBe(false);
    if (typeof sourceExternalIdSchema === 'boolean' || typeof sourceServicesSchema === 'boolean') {
      throw new Error('source schemas are unexpectedly boolean');
    }
    expect(typeof sourceExternalIdSchema).toBe('object');
    expect(typeof sourceServicesSchema).toBe('object');
  });
});
