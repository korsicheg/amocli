import { OperationIdSchema, type OperationId } from '../contracts/operation.js';
import { ExecutorConfigurationError } from './errors.js';
import type { MutationFieldExtractor, MutationFieldExtractors } from './types.js';

export const MAX_MUTATED_FIELDS = 1_000;
export const MAX_MUTATED_FIELD_PATH_LENGTH = 128;
const MAX_MUTATED_FIELD_NODES = 20_000;

export class MutatedFieldExtractionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MutatedFieldExtractionError';
  }
}

export function escapeJsonPointerSegment(segment: string): string {
  return segment.replaceAll('~', '~0').replaceAll('/', '~1');
}

function fieldPath(path: string, segment: string): string {
  const result = `${path}/${escapeJsonPointerSegment(segment)}`;
  if (result.length > MAX_MUTATED_FIELD_PATH_LENGTH) {
    throw new MutatedFieldExtractionError('mutated field path is too long');
  }
  return result;
}

function addField(fields: Set<string>, path: string): void {
  if (path.length === 0) return;
  if (path.length > MAX_MUTATED_FIELD_PATH_LENGTH) {
    throw new MutatedFieldExtractionError('mutated field path is too long');
  }
  fields.add(path);
  if (fields.size > MAX_MUTATED_FIELDS) {
    throw new MutatedFieldExtractionError('too many mutated fields');
  }
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Reflect.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function assertCanonicalJsonPointer(path: string): void {
  if (
    path.length === 0 ||
    path.length > MAX_MUTATED_FIELD_PATH_LENGTH ||
    !path.startsWith('/') ||
    /~(?![01])/u.test(path)
  ) {
    throw new MutatedFieldExtractionError('mutated field path is invalid');
  }
}

export function normalizeMutatedFieldPaths(input: readonly string[]): readonly string[] {
  if (!Array.isArray(input)) {
    throw new MutatedFieldExtractionError('mutated fields are invalid');
  }
  const fields = new Set<string>();
  for (const field of input) {
    if (typeof field !== 'string') {
      throw new MutatedFieldExtractionError('mutated field is invalid');
    }
    assertCanonicalJsonPointer(field);
    fields.add(field);
    if (fields.size > MAX_MUTATED_FIELDS) {
      throw new MutatedFieldExtractionError('too many mutated fields');
    }
  }
  return Object.freeze([...fields].sort());
}

export function extractMutatedFieldPaths(input: unknown): readonly string[] {
  const fields = new Set<string>();
  const active = new WeakSet<object>();
  let nodes = 0;

  function visit(value: unknown, path: string): void {
    if (value === undefined) return;
    if (value === null) {
      addField(fields, path);
      return;
    }
    if (typeof value !== 'object') {
      if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') {
        throw new MutatedFieldExtractionError('mutated fields contain an unsupported value');
      }
      addField(fields, path);
      return;
    }
    if (active.has(value)) throw new MutatedFieldExtractionError('mutated fields contain a cycle');
    if (++nodes > MAX_MUTATED_FIELD_NODES) {
      throw new MutatedFieldExtractionError('mutated fields contain too many nodes');
    }
    active.add(value);
    try {
      if (Array.isArray(value)) {
        if (value.length === 0) {
          addField(fields, path);
          return;
        }
        for (let index = 0; index < value.length; index += 1) {
          visit(value[index], path);
        }
        return;
      }
      if (!isPlainRecord(value)) {
        throw new MutatedFieldExtractionError('mutated fields contain an unsupported object');
      }
      const keys = Object.keys(value);
      if (keys.length === 0) {
        addField(fields, path);
        return;
      }
      for (const key of keys) {
        const nestedValue = value[key];
        if (nestedValue === undefined) continue;
        visit(nestedValue, fieldPath(path, key));
      }
    } finally {
      active.delete(value);
    }
  }

  try {
    visit(input, '');
  } catch (error) {
    if (error instanceof MutatedFieldExtractionError) throw error;
    throw new MutatedFieldExtractionError('mutated fields are invalid');
  }
  return Object.freeze([...fields].sort());
}

export function collectBodyMutatedFieldPaths(argumentsValue: unknown): readonly string[] {
  const argumentsRecord = isPlainRecord(argumentsValue) ? argumentsValue : undefined;
  return extractMutatedFieldPaths({ body: argumentsRecord?.['body'] });
}

function isMapLike(value: unknown): value is ReadonlyMap<unknown, unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { entries?: unknown }).entries === 'function'
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Reflect.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return false;
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== 'string') return false;
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (descriptor === undefined || !('value' in descriptor)) return false;
  }
  return true;
}

export function normalizeMutationFieldExtractors(
  input: MutationFieldExtractors | undefined,
): ReadonlyMap<OperationId, MutationFieldExtractor> {
  if (input === undefined) return new Map();
  let entries: readonly (readonly [unknown, unknown])[];
  try {
    if (isMapLike(input)) entries = [...input.entries()];
    else if (isRecord(input)) entries = Object.keys(input).map((key) => [key, input[key]] as const);
    else throw new ExecutorConfigurationError('mutation field extractor map is invalid');
  } catch (error) {
    if (error instanceof ExecutorConfigurationError) throw error;
    throw new ExecutorConfigurationError('mutation field extractor map is invalid');
  }

  const normalized = new Map<OperationId, MutationFieldExtractor>();
  for (const [key, extractor] of entries) {
    const operationId = OperationIdSchema.safeParse(key);
    if (!operationId.success || typeof extractor !== 'function') {
      throw new ExecutorConfigurationError('mutation field extractor map is invalid');
    }
    if (normalized.has(operationId.data)) {
      throw new ExecutorConfigurationError(
        'mutation field extractor map contains duplicate operations',
      );
    }
    normalized.set(operationId.data, extractor as MutationFieldExtractor);
  }
  return normalized;
}
