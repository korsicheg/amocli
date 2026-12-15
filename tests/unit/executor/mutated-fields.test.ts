import { describe, expect, it } from 'vitest';
import {
  MAX_MUTATED_FIELDS,
  MAX_MUTATED_FIELD_PATH_LENGTH,
  MutatedFieldExtractionError,
  collectBodyMutatedFieldPaths,
  extractMutatedFieldPaths,
  normalizeMutationFieldExtractors,
  normalizeMutatedFieldPaths,
} from '../../../src/executor/index.js';
import { canonicalOperationId, type OperationId } from '../../../src/contracts/index.js';
import type { MutationFieldExtractor } from '../../../src/executor/index.js';

const operationId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'PATCH',
  path: '/api/v4/leads/{id}',
});

const extractor: MutationFieldExtractor = () => ['/body/name'];

describe('mutated field paths', () => {
  it('extracts sorted logical JSON-pointer paths without array indices', () => {
    const fields = extractMutatedFieldPaths({
      body: [
        {
          'a/b': { '~name': null },
          emptyObject: {},
          emptyArray: [],
          values: ['first', 'second'],
        },
        {
          'a/b': { '~name': null },
          emptyObject: {},
        },
      ],
      omitted: undefined,
    });

    expect(fields).toEqual([
      '/body/a~1b/~0name',
      '/body/emptyArray',
      '/body/emptyObject',
      '/body/values',
    ]);
    expect(Object.isFrozen(fields)).toBe(true);
  });

  it('collects only validated body paths and ignores caller fields', () => {
    expect(
      collectBodyMutatedFieldPaths({
        id: 42,
        fields: ['/body/not-trusted'],
        body: { name: 'Ada', nested: { value: true } },
      }),
    ).toEqual(['/body/name', '/body/nested/value']);
  });

  it('preserves null and empty root members and rejects unsupported values', () => {
    expect(extractMutatedFieldPaths({ body: null, metadata: { empty: {} } })).toEqual([
      '/body',
      '/metadata/empty',
    ]);
    expect(extractMutatedFieldPaths({ body: [] })).toEqual(['/body']);
    expect(() => extractMutatedFieldPaths({ body: BigInt(1) })).toThrow(
      MutatedFieldExtractionError,
    );

    const cyclic: Record<string, unknown> = {};
    cyclic['self'] = cyclic;
    expect(() => extractMutatedFieldPaths(cyclic)).toThrow(MutatedFieldExtractionError);
  });

  it('enforces path and field bounds', () => {
    const exactKey = 'a'.repeat(MAX_MUTATED_FIELD_PATH_LENGTH - 1);
    expect(extractMutatedFieldPaths({ [exactKey]: true })).toEqual([`/${exactKey}`]);
    expect(() =>
      extractMutatedFieldPaths({ ['a'.repeat(MAX_MUTATED_FIELD_PATH_LENGTH)]: true }),
    ).toThrow(MutatedFieldExtractionError);

    const tooMany = Object.fromEntries(
      Array.from({ length: MAX_MUTATED_FIELDS + 1 }, (_, index) => [`field-${index}`, true]),
    );
    expect(() => extractMutatedFieldPaths(tooMany)).toThrow(MutatedFieldExtractionError);
  });

  it('normalizes, validates, deduplicates, and sorts extractor output', () => {
    const fields = normalizeMutatedFieldPaths(['/body/z', '/body/a', '/body/z']);
    expect(fields).toEqual(['/body/a', '/body/z']);
    expect(Object.isFrozen(fields)).toBe(true);
    expect(() => normalizeMutatedFieldPaths(['body/name'])).toThrow(MutatedFieldExtractionError);
    expect(() => normalizeMutatedFieldPaths(['/body/~invalid'])).toThrow(
      MutatedFieldExtractionError,
    );
    expect(() => normalizeMutatedFieldPaths(['/'.concat('a'.repeat(128))])).toThrow(
      MutatedFieldExtractionError,
    );
  });
});

describe('mutation field extractor maps', () => {
  it('normalizes record and map inputs into copied trusted maps', () => {
    const fromRecord = normalizeMutationFieldExtractors({ [operationId]: extractor });
    const fromMap = normalizeMutationFieldExtractors(new Map([[operationId, extractor]]));

    expect(fromRecord.get(operationId)).toBe(extractor);
    expect(fromMap.get(operationId)).toBe(extractor);
  });

  it('rejects invalid and duplicate extractor entries', () => {
    expect(() => normalizeMutationFieldExtractors({ invalid: extractor })).toThrow(
      'extractor map is invalid',
    );
    expect(() =>
      normalizeMutationFieldExtractors({ [operationId]: 'not-a-function' } as never),
    ).toThrow('extractor map is invalid');

    const duplicateEntries = {
      entries: () => [
        [operationId, extractor],
        [operationId, extractor],
      ],
    } as unknown as ReadonlyMap<OperationId, MutationFieldExtractor>;
    expect(() => normalizeMutationFieldExtractors(duplicateEntries)).toThrow(
      'duplicate operations',
    );
  });
});
