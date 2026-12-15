const DANGEROUS_KEYS = new Set(['__proto__', 'prototype', 'constructor']);
const MAX_DEPTH = 10;
const MAX_NODES = 20_000;
const MAX_STRING_LENGTH = 8_192;

export function isSafeDataTree(input: unknown): boolean {
  const active = new WeakSet<object>();
  let nodes = 0;

  function visit(value: unknown, depth: number): boolean {
    if (value === undefined || value === null || typeof value === 'boolean') return true;
    if (typeof value === 'number') return Number.isFinite(value);
    if (typeof value === 'string') return value.length <= MAX_STRING_LENGTH;
    if (typeof value !== 'object') return false;
    if (depth > MAX_DEPTH || active.has(value) || ++nodes > MAX_NODES) return false;
    active.add(value);

    let keys: readonly (string | symbol)[];
    try {
      keys = Reflect.ownKeys(value);
    } catch {
      return false;
    }

    if (Array.isArray(value)) {
      let prototype: object | null;
      try {
        prototype = Reflect.getPrototypeOf(value);
      } catch {
        return false;
      }
      if (prototype !== Array.prototype || value.length > MAX_NODES) {
        active.delete(value);
        return false;
      }
      for (const key of keys) {
        if (typeof key === 'symbol' || (key !== 'length' && !/^(0|[1-9][0-9]*)$/.test(key))) {
          active.delete(value);
          return false;
        }
      }
      for (let index = 0; index < value.length; index += 1) {
        const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
        if (!descriptor || !('value' in descriptor) || !visit(descriptor.value, depth + 1)) {
          active.delete(value);
          return false;
        }
      }
      active.delete(value);
      return true;
    }

    let prototype: object | null;
    try {
      prototype = Reflect.getPrototypeOf(value);
    } catch {
      return false;
    }
    if (prototype !== Object.prototype && prototype !== null) return false;

    for (const key of keys) {
      if (typeof key !== 'string' || DANGEROUS_KEYS.has(key)) {
        active.delete(value);
        return false;
      }
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (!descriptor || !('value' in descriptor) || !visit(descriptor.value, depth + 1)) {
        active.delete(value);
        return false;
      }
    }
    active.delete(value);
    return true;
  }

  return visit(input, 0);
}

export function isPlainRecord(input: unknown): input is Record<string, unknown> {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) return false;
  try {
    const prototype = Reflect.getPrototypeOf(input);
    return prototype === Object.prototype || prototype === null;
  } catch {
    return false;
  }
}

export function cloneSafeDataTree(input: unknown): unknown {
  if (input === undefined || input === null || typeof input !== 'object') return input;
  if (Array.isArray(input)) {
    const result: unknown[] = [];
    result.length = input.length;
    for (let index = 0; index < input.length; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(input, String(index));
      result[index] = cloneSafeDataTree(descriptor?.value);
    }
    return result;
  }
  const result: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
  for (const key of Object.keys(input)) {
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    result[key] = cloneSafeDataTree(descriptor?.value);
  }
  return result;
}

export function deepFreeze<T>(value: T): T {
  if (value === null || typeof value !== 'object') return value;
  if (Object.isFrozen(value)) return value;
  Object.freeze(value);
  for (const child of Object.values(value as Record<string, unknown>)) deepFreeze(child);
  return value;
}
