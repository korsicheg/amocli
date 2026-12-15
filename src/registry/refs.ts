import { fail } from './errors.js';
import type { JsonSchema, UnknownRecord } from './types.js';

export function isRecord(value: unknown): value is UnknownRecord {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function decodePointerSegment(segment: string, path: readonly (string | number)[]): string {
  let decoded = '';
  for (let index = 0; index < segment.length; index += 1) {
    const character = segment[index];
    if (character !== '~') {
      decoded += character;
      continue;
    }
    const escape = segment[index + 1];
    if (escape === '0') {
      decoded += '~';
      index += 1;
    } else if (escape === '1') {
      decoded += '/';
      index += 1;
    } else {
      fail('local JSON references contain an invalid pointer escape', path);
    }
  }
  if (decoded === '.' || decoded === '..') {
    fail('local JSON references cannot contain path traversal segments', path);
  }
  return decoded;
}

function pointerSegments(reference: string, path: readonly (string | number)[]): string[] {
  if (reference === '#') {
    return [];
  }
  let fragment: string;
  try {
    fragment = decodeURIComponent(reference.slice(1));
  } catch {
    fail('local JSON references contain an invalid URI fragment', path);
  }
  if (!fragment.startsWith('/')) {
    fail('local JSON references must use a JSON Pointer fragment', path);
  }
  return fragment
    .slice(1)
    .split('/')
    .map((segment) => decodePointerSegment(segment, path));
}

export function assertLocalReference(
  reference: unknown,
  path: readonly (string | number)[] = [],
): asserts reference is string {
  if (typeof reference !== 'string' || !reference.startsWith('#')) {
    fail('only local JSON references rooted in the current specification are allowed', path);
  }
  pointerSegments(reference, path);
}

export function resolveLocalReference(
  root: unknown,
  reference: string,
  path: readonly (string | number)[] = [],
): unknown {
  assertLocalReference(reference, path);
  if (reference === '#') {
    return root;
  }
  let current: unknown = root;
  const segments = pointerSegments(reference, path);
  for (const segment of segments) {
    if (Array.isArray(current)) {
      if (!/^(?:0|[1-9][0-9]*)$/u.test(segment)) {
        fail(`local JSON reference segment ${JSON.stringify(segment)} is not an array index`, path);
      }
      const index = Number(segment);
      if (!Number.isSafeInteger(index) || index >= current.length) {
        fail(
          `local JSON reference segment ${JSON.stringify(segment)} is outside the specification root`,
          path,
        );
      }
      current = current[index];
    } else if (isRecord(current) && Object.hasOwn(current, segment)) {
      current = current[segment];
    } else {
      fail(
        `local JSON reference ${JSON.stringify(reference)} escapes or misses the specification root`,
        path,
      );
    }
  }
  return current;
}

export function validateBoundedReferences(root: unknown): void {
  const active = new Set<object>();
  const visit = (value: unknown, path: readonly (string | number)[]): void => {
    if (value === null || typeof value !== 'object') {
      return;
    }
    if (active.has(value)) {
      return;
    }
    active.add(value);
    if (Array.isArray(value)) {
      value.forEach((item, index) => visit(item, [...path, index]));
    } else {
      Object.entries(value).forEach(([key, item]) => {
        if (key === '$ref' || key === '$dynamicRef' || key === '$recursiveRef') {
          assertLocalReference(item, [...path, key]);
          resolveLocalReference(root, item, [...path, key]);
        }
        visit(item, [...path, key]);
      });
    }
    active.delete(value);
  };
  visit(root, []);
}

export function resolveSchemaReference(
  root: unknown,
  schema: JsonSchema,
  path: readonly (string | number)[] = [],
): JsonSchema | null {
  if (!isRecord(schema) || typeof schema.$ref !== 'string') {
    return null;
  }
  const resolved = resolveLocalReference(root, schema.$ref, [...path, '$ref']);
  if (typeof resolved !== 'boolean' && !isRecord(resolved)) {
    fail('a schema reference must resolve to a schema object or boolean schema', [...path, '$ref']);
  }
  return resolved;
}
