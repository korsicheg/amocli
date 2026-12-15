import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseJsonDocument } from '../../../src/registry/json.js';
import { assertLocalReference, resolveLocalReference } from '../../../src/registry/refs.js';
import { normalizeJsonSchema } from '../../../src/registry/schema.js';
import { createInputValidator, validateJsonValue } from '../../../src/registry/validator.js';
import { yamlToJson } from '../../../src/registry/yaml.js';

describe('registry JSON and schema boundaries', () => {
  it('rejects duplicate JSON object keys after escape decoding', () => {
    expect(() => parseJsonDocument('{"name":1,"na\\u006de":2}')).toThrow(/duplicate object key/iu);
  });

  it('accepts JSON values with whitespace and rejects YAML input', () => {
    expect(parseJsonDocument(' { "ok": true } ')).toEqual({ ok: true });
    expect(() => parseJsonDocument('openapi: 3.1.0\npaths: {}')).toThrow(/not valid JSON/iu);
  });

  it('rejects duplicate YAML keys before safe loading and keeps aliases disabled', async () => {
    const directory = await mkdtemp(join(tmpdir(), 't04-yaml-'));
    const duplicatePath = join(directory, 'duplicate.yaml');
    const aliasPath = join(directory, 'alias.yaml');
    try {
      await writeFile(duplicatePath, 'openapi: 3.1.0\nopenapi: 3.0.0\npaths: {}\n');
      await writeFile(aliasPath, 'value: &shared 1\ncopy: *shared\n');
      expect(() => yamlToJson(duplicatePath)).toThrow(/duplicate YAML mapping key/iu);
      expect(() => yamlToJson(aliasPath)).toThrow(/alias/iu);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it('restricts references to the current specification root', () => {
    const root = { components: { schemas: { Item: { type: 'string' } } } };
    expect(resolveLocalReference(root, '#/components/schemas/Item')).toEqual({ type: 'string' });
    expect(() => assertLocalReference('https://example.test/schema.json')).toThrow(
      /local JSON references/iu,
    );
    expect(() => resolveLocalReference(root, '#/../secret')).toThrow(/traversal/iu);
    expect(() => resolveLocalReference(root, '#/components/schemas/Missing')).toThrow(
      /escapes or misses/iu,
    );
  });

  it('normalizes local references and OpenAPI nullable and exclusive bounds', () => {
    const source = {
      $defs: { id: { type: 'integer', minimum: 0 } },
      type: 'object',
      properties: {
        id: { $ref: '#/$defs/id' },
        label: { type: 'string', nullable: true },
        score: { type: 'number', minimum: 0, exclusiveMinimum: true },
      },
    };
    const normalized = normalizeJsonSchema(source, source, '3.0');
    expect(normalized).toMatchObject({ type: 'object' });
    if (typeof normalized === 'boolean') throw new Error('expected schema object');
    expect(normalized.properties).toMatchObject({
      id: { type: 'integer', minimum: 0 },
      label: { type: ['string', 'null'] },
      score: { exclusiveMinimum: 0 },
    });
  });

  it('converts OpenAPI 3.0 exclusive bounds without retaining boolean keywords', () => {
    const normalized = normalizeJsonSchema(
      {
        type: 'number',
        minimum: 1,
        exclusiveMinimum: true,
        maximum: 9,
        exclusiveMaximum: false,
      },
      undefined,
      '3.0',
    );
    expect(normalized).toEqual({ type: 'number', exclusiveMinimum: 1, maximum: 9 });
    expect(
      normalizeJsonSchema(
        { type: 'number', minimum: 1, exclusiveMinimum: false },
        undefined,
        '3.0',
      ),
    ).toEqual({
      type: 'number',
      minimum: 1,
    });
    expect(() =>
      normalizeJsonSchema({ type: 'number', exclusiveMinimum: true }, undefined, '3.0'),
    ).toThrow(/requires.*minimum/iu);
    expect(() =>
      normalizeJsonSchema({ type: 'number', minimum: 1, exclusiveMinimum: 1 }, undefined, '3.0'),
    ).toThrow(/must be boolean/iu);
    expect(() =>
      normalizeJsonSchema({ type: 'number', minimum: 1, exclusiveMinimum: true }, undefined, '3.1'),
    ).toThrow(/must be.*finite number/iu);
    expect(
      normalizeJsonSchema(
        { type: 'number', exclusiveMinimum: 1, exclusiveMaximum: 9 },
        undefined,
        '3.1',
      ),
    ).toEqual({
      type: 'number',
      exclusiveMinimum: 1,
      exclusiveMaximum: 9,
    });
  });

  it('validates boolean not, conditionals, and dependent schemas recursively', () => {
    const validator = createInputValidator({
      type: 'object',
      properties: {
        kind: { type: 'string' },
        flag: { type: 'boolean' },
        value: { type: 'string' },
      },
      not: { const: false },
      if: { required: ['kind'], properties: { kind: { const: 'special' } } },
      then: { required: ['value'] },
      else: { properties: { value: { type: 'string', maxLength: 3 } } },
      dependentSchemas: { flag: { required: ['value'] } },
      additionalProperties: false,
    });
    expect(validator.safeParse({ kind: 'special' }).success).toBe(false);
    expect(validator.safeParse({ flag: true }).success).toBe(false);
    expect(validator.safeParse({ kind: 'special', value: 'ok' }).success).toBe(true);
    expect(validator.safeParse({ kind: 'ordinary', value: 'long' }).success).toBe(false);
    expect(createInputValidator({ not: true }).safeParse('anything').success).toBe(false);
    expect(createInputValidator({ not: false }).safeParse('anything').success).toBe(true);
  });

  it('validates every nested recursive linked and tree instance', () => {
    const linkedSchema = {
      $defs: {
        node: {
          type: 'object',
          required: ['value'],
          properties: {
            value: { type: 'integer' },
            next: { anyOf: [{ $ref: '#/$defs/node' }, { type: 'null' }] },
          },
          additionalProperties: false,
        },
      },
      $ref: '#/$defs/node',
    };
    const linked = createInputValidator(linkedSchema);
    expect(linked.safeParse({ value: 1, next: { value: 2, next: { value: 'bad' } } }).success).toBe(
      false,
    );
    expect(linked.safeParse({ value: 1, next: { value: 2, next: null } }).success).toBe(true);
    const cyclic: Record<string, unknown> = { value: 1 };
    cyclic['next'] = cyclic;
    expect(linked.safeParse(cyclic).success).toBe(true);

    const treeSchema = {
      $defs: {
        node: {
          type: 'object',
          required: ['label', 'children'],
          properties: {
            label: { type: 'string' },
            children: { type: 'array', items: { $ref: '#/$defs/node' } },
          },
          additionalProperties: false,
        },
      },
      $ref: '#/$defs/node',
    };
    const tree = createInputValidator(treeSchema);
    expect(
      tree.safeParse({
        label: 'root',
        children: [{ label: 'branch', children: [{ label: 10, children: [] }] }],
      }).success,
    ).toBe(false);
    expect(
      tree.safeParse({
        label: 'root',
        children: [{ label: 'branch', children: [{ label: 'leaf', children: [] }] }],
      }).success,
    ).toBe(true);
  });

  it('validates draft 2020-12 projections without coercion', () => {
    const validator = createInputValidator({
      type: 'object',
      properties: { id: { type: 'integer' }, enabled: { type: 'boolean' } },
      required: ['id'],
      additionalProperties: false,
    });
    expect(validator.safeParse({ id: 3, enabled: false }).success).toBe(true);
    expect(validator.safeParse({ id: '3' }).success).toBe(false);
    expect(validator.safeParse({ id: 3, extra: true }).success).toBe(false);
    expect(() => validator.parse({})).toThrow(/required property/iu);
    expect(validateJsonValue(null, { type: ['string', 'null'] }).success).toBe(true);
  });
});
