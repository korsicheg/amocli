import { describe, expect, it } from 'vitest';
import { matchesMediaType } from '../../src/operations/media-type.js';

describe('matchesMediaType', () => {
  it('matches accepted types case-insensitively and ignores parameters', () => {
    expect(
      matchesMediaType(
        ' Application/Hal+JSON ; charset=UTF-8',
        'application/json',
        'APPLICATION/HAL+JSON',
      ),
    ).toBe(true);
    expect(matchesMediaType('application/json', 'application/json', 'application/hal+json')).toBe(
      true,
    );
  });

  it('rejects missing and unaccepted types', () => {
    expect(matchesMediaType(null, 'application/json')).toBe(false);
    expect(
      matchesMediaType('application/problem+json', 'application/json', 'application/hal+json'),
    ).toBe(false);
    expect(matchesMediaType('application/json')).toBe(false);
  });
});
