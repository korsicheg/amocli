import { fail } from './errors.js';

type JsonRecord = Record<string, unknown>;

function isDigit(character: string | undefined): boolean {
  return character !== undefined && character >= '0' && character <= '9';
}

class JsonSyntaxError extends Error {
  readonly position: number;

  constructor(message: string, position: number) {
    super(message);
    this.position = position;
  }
}

class JsonScanner {
  private index = 0;

  constructor(private readonly input: string) {}

  scan(): void {
    this.skipWhitespace();
    this.scanValue();
    this.skipWhitespace();
    if (this.index !== this.input.length) {
      throw new JsonSyntaxError('unexpected trailing JSON input', this.index);
    }
  }

  private scanValue(): void {
    const character = this.input[this.index];
    if (character === '"') {
      this.scanString();
      return;
    }
    if (character === '{') {
      this.scanObject();
      return;
    }
    if (character === '[') {
      this.scanArray();
      return;
    }
    if (character === 't' && this.input.slice(this.index, this.index + 4) === 'true') {
      this.index += 4;
      return;
    }
    if (character === 'f' && this.input.slice(this.index, this.index + 5) === 'false') {
      this.index += 5;
      return;
    }
    if (character === 'n' && this.input.slice(this.index, this.index + 4) === 'null') {
      this.index += 4;
      return;
    }
    if (character === '-' || isDigit(character)) {
      this.scanNumber();
      return;
    }
    throw new JsonSyntaxError('expected a JSON value', this.index);
  }

  private scanObject(): void {
    this.expect('{');
    this.skipWhitespace();
    const keys = new Set<string>();
    if (this.take('}')) {
      return;
    }
    while (true) {
      this.skipWhitespace();
      if (this.input[this.index] !== '"') {
        throw new JsonSyntaxError('object keys must be JSON strings', this.index);
      }
      const key = this.scanString();
      if (keys.has(key)) {
        throw new JsonSyntaxError(`duplicate object key ${JSON.stringify(key)}`, this.index);
      }
      keys.add(key);
      this.skipWhitespace();
      this.expect(':');
      this.skipWhitespace();
      this.scanValue();
      this.skipWhitespace();
      if (this.take('}')) {
        return;
      }
      this.expect(',');
    }
  }

  private scanArray(): void {
    this.expect('[');
    this.skipWhitespace();
    if (this.take(']')) {
      return;
    }
    while (true) {
      this.skipWhitespace();
      this.scanValue();
      this.skipWhitespace();
      if (this.take(']')) {
        return;
      }
      this.expect(',');
    }
  }

  private scanString(): string {
    const start = this.index;
    this.expect('"');
    while (this.index < this.input.length) {
      const character = this.input[this.index];
      if (character === '"') {
        this.index += 1;
        const encoded = this.input.slice(start, this.index);
        try {
          return JSON.parse(encoded) as string;
        } catch {
          throw new JsonSyntaxError('invalid JSON string', start);
        }
      }
      if (character === '\\') {
        this.index += 1;
        const escape = this.input[this.index];
        if (escape === 'u') {
          this.index += 1;
          for (let count = 0; count < 4; count += 1) {
            const hex = this.input[this.index];
            if (hex === undefined || !/[0-9a-fA-F]/u.test(hex)) {
              throw new JsonSyntaxError('invalid unicode escape', this.index);
            }
            this.index += 1;
          }
        } else if (
          escape !== '"' &&
          escape !== '\\' &&
          escape !== '/' &&
          escape !== 'b' &&
          escape !== 'f' &&
          escape !== 'n' &&
          escape !== 'r' &&
          escape !== 't'
        ) {
          throw new JsonSyntaxError('invalid JSON escape', this.index);
        } else {
          this.index += 1;
        }
        continue;
      }
      if (character !== undefined && character.codePointAt(0)! <= 0x1f) {
        throw new JsonSyntaxError('JSON strings cannot contain control characters', this.index);
      }
      this.index += 1;
    }
    throw new JsonSyntaxError('unterminated JSON string', start);
  }

  private scanNumber(): void {
    const remainder = this.input.slice(this.index);
    const match = /^-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?/u.exec(remainder);
    if (match === null) {
      throw new JsonSyntaxError('invalid JSON number', this.index);
    }
    this.index += match[0].length;
  }

  private skipWhitespace(): void {
    while (
      this.input[this.index] === ' ' ||
      this.input[this.index] === '\n' ||
      this.input[this.index] === '\r' ||
      this.input[this.index] === '\t'
    ) {
      this.index += 1;
    }
  }

  private expect(character: string): void {
    if (!this.take(character)) {
      throw new JsonSyntaxError(`expected ${JSON.stringify(character)}`, this.index);
    }
  }

  private take(character: string): boolean {
    if (this.input[this.index] !== character) {
      return false;
    }
    this.index += 1;
    return true;
  }
}

function assertFiniteJson(value: unknown, path: readonly (string | number)[] = []): void {
  if (typeof value === 'number' && !Number.isFinite(value)) {
    fail('JSON numbers must be finite', path);
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => assertFiniteJson(item, [...path, index]));
    return;
  }
  if (value !== null && typeof value === 'object') {
    Object.entries(value).forEach(([key, item]) => assertFiniteJson(item, [...path, key]));
  }
}

export function parseJsonDocument(input: string | Uint8Array, source = 'JSON document'): unknown {
  let text: string;
  try {
    text =
      typeof input === 'string' ? input : new TextDecoder('utf-8', { fatal: true }).decode(input);
  } catch {
    fail(`${source} is not valid UTF-8`);
  }
  if (text.length === 0) {
    fail(`${source} is empty`);
  }
  try {
    new JsonScanner(text).scan();
  } catch (error) {
    const detail = error instanceof JsonSyntaxError ? ` at byte ${error.position}` : '';
    fail(
      `${source} is not valid JSON${detail}: ${error instanceof Error ? error.message : 'syntax error'}`,
    );
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    fail(`${source} is not valid JSON`);
  }
  assertFiniteJson(value);
  return value;
}

function canonicalValue(value: unknown, path: readonly (string | number)[] = []): unknown {
  if (Array.isArray(value)) {
    return value.map((item, index) => canonicalValue(item, [...path, index]));
  }
  if (value !== null && typeof value === 'object') {
    const result: JsonRecord = {};
    Object.entries(value)
      .sort(([left], [right]) => left.localeCompare(right))
      .forEach(([key, item]) => {
        if (item === undefined) {
          fail('undefined values cannot be serialized as JSON', [...path, key]);
        }
        result[key] = canonicalValue(item, [...path, key]);
      });
    return result;
  }
  if (typeof value === 'number' && !Number.isFinite(value)) {
    fail('JSON numbers must be finite', path);
  }
  if (value === undefined) {
    fail('undefined values cannot be serialized as JSON', path);
  }
  return value;
}

export function stableStringify(value: unknown): string {
  return JSON.stringify(canonicalValue(value), null, 2) + '\n';
}
