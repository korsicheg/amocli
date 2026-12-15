import { fail } from './errors.js';
import { isRecord, resolveLocalReference } from './refs.js';
import type { JsonSchema, OpenApiDialect, UnknownRecord } from './types.js';

const schemaKeywords = new Set([
  'additionalItems',
  'additionalProperties',
  'allOf',
  'anyOf',
  'contains',
  'contentEncoding',
  'contentMediaType',
  'contentSchema',
  'default',
  'dependentRequired',
  'dependentSchemas',
  'deprecated',
  'description',
  'else',
  'examples',
  'exclusiveMaximum',
  'exclusiveMinimum',
  'format',
  'if',
  'items',
  'maxContains',
  'maximum',
  'maxItems',
  'maxLength',
  'maxProperties',
  'minContains',
  'minimum',
  'minItems',
  'minLength',
  'minProperties',
  'multipleOf',
  'not',
  'oneOf',
  'pattern',
  'patternProperties',
  'prefixItems',
  'properties',
  'propertyNames',
  'readOnly',
  'required',
  'then',
  'title',
  'type',
  'unevaluatedItems',
  'unevaluatedProperties',
  'uniqueItems',
  'writeOnly',
  '$comment',
  '$defs',
  '$id',
  '$ref',
  '$schema',
  '$anchor',
  '$dynamicAnchor',
  '$dynamicRef',
  '$vocabulary',
  '$recursiveRef',
  '$recursiveAnchor',
  'nullable',
  'example',
  'discriminator',
  'externalDocs',
  'xml',
]);

const typeNames = new Set(['array', 'boolean', 'integer', 'null', 'number', 'object', 'string']);

function schemaObject(input: unknown, path: readonly (string | number)[]): UnknownRecord {
  if (!isRecord(input)) {
    fail('a JSON Schema must be an object or boolean schema', path);
  }
  return input;
}

function assertStringArray(
  value: unknown,
  path: readonly (string | number)[],
  unique: boolean,
): void {
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) {
    fail('schema value must be an array of strings', path);
  }
  if (unique && new Set(value).size !== value.length) {
    fail('schema string arrays must not contain duplicates', path);
  }
}

function validateDialectExclusive(
  value: unknown,
  dialect: OpenApiDialect,
  keyword: 'exclusiveMinimum' | 'exclusiveMaximum',
  path: readonly (string | number)[],
): void {
  const valid =
    dialect === '3.0'
      ? typeof value === 'boolean'
      : typeof value === 'number' && Number.isFinite(value);
  if (!valid) {
    fail(`${keyword} must be boolean in OpenAPI 3.0 and a finite number in OpenAPI 3.1`, [
      ...path,
      keyword,
    ]);
  }
}

function validateSchemaShape(
  input: JsonSchema,
  root: unknown,
  path: readonly (string | number)[],
  dialect: OpenApiDialect,
  active: Set<unknown>,
): void {
  if (typeof input === 'boolean') {
    return;
  }
  if (active.has(input)) {
    return;
  }
  active.add(input);
  const object = schemaObject(input, path);
  if (object.exclusiveMinimum !== undefined) {
    validateDialectExclusive(object.exclusiveMinimum, dialect, 'exclusiveMinimum', path);
  }
  if (object.exclusiveMaximum !== undefined) {
    validateDialectExclusive(object.exclusiveMaximum, dialect, 'exclusiveMaximum', path);
  }
  if (object.nullable !== undefined && typeof object.nullable !== 'boolean') {
    fail('OpenAPI nullable must be boolean', [...path, 'nullable']);
  }
  if (object.$ref !== undefined) {
    if (typeof object.$ref !== 'string') {
      fail('schema $ref must be a string', [...path, '$ref']);
    }
    const target = resolveLocalReference(root, object.$ref, [...path, '$ref']);
    if (typeof target !== 'boolean' && !isRecord(target)) {
      fail('schema $ref must resolve to an object or boolean schema', [...path, '$ref']);
    }
  }
  if (object.$dynamicRef !== undefined) {
    if (typeof object.$dynamicRef !== 'string') {
      fail('schema $dynamicRef must be a string', [...path, '$dynamicRef']);
    }
    resolveLocalReference(root, object.$dynamicRef, [...path, '$dynamicRef']);
  }
  if (object.type !== undefined) {
    if (typeof object.type === 'string') {
      if (!typeNames.has(object.type)) {
        fail(`unsupported JSON Schema type ${JSON.stringify(object.type)}`, [...path, 'type']);
      }
    } else {
      assertStringArray(object.type, [...path, 'type'], true);
      (object.type as unknown[]).forEach((item, index) => {
        if (typeof item === 'string' && !typeNames.has(item)) {
          fail(`unsupported JSON Schema type ${JSON.stringify(item)}`, [...path, 'type', index]);
        }
      });
    }
  }
  if (object.required !== undefined) {
    assertStringArray(object.required, [...path, 'required'], true);
  }
  if (object.properties !== undefined) {
    if (!isRecord(object.properties)) {
      fail('schema properties must be an object', [...path, 'properties']);
    }
    Object.entries(object.properties).forEach(([key, value]) =>
      validateSchemaShape(value as JsonSchema, root, [...path, 'properties', key], dialect, active),
    );
  }
  for (const keyword of ['$defs', 'patternProperties', 'dependentSchemas'] as const) {
    const value = object[keyword];
    if (value !== undefined) {
      if (!isRecord(value)) {
        fail(`schema ${keyword} must be an object`, [...path, keyword]);
      }
      Object.entries(value).forEach(([key, item]) =>
        validateSchemaShape(item as JsonSchema, root, [...path, keyword, key], dialect, active),
      );
    }
  }
  for (const keyword of [
    'items',
    'contains',
    'additionalProperties',
    'unevaluatedProperties',
    'propertyNames',
    'contentSchema',
    'not',
    'if',
    'then',
    'else',
    'unevaluatedItems',
  ] as const) {
    const value = object[keyword];
    if (value !== undefined) {
      validateSchemaShape(value as JsonSchema, root, [...path, keyword], dialect, active);
    }
  }
  for (const keyword of ['allOf', 'anyOf', 'oneOf', 'prefixItems'] as const) {
    const value = object[keyword];
    if (value !== undefined) {
      if (!Array.isArray(value)) {
        fail(`schema ${keyword} must be an array`, [...path, keyword]);
      }
      value.forEach((item, index) =>
        validateSchemaShape(item as JsonSchema, root, [...path, keyword, index], dialect, active),
      );
    }
  }
  if (object.dependentRequired !== undefined) {
    if (!isRecord(object.dependentRequired)) {
      fail('schema dependentRequired must be an object', [...path, 'dependentRequired']);
    }
    Object.entries(object.dependentRequired).forEach(([key, value]) =>
      assertStringArray(value, [...path, 'dependentRequired', key], true),
    );
  }
  active.delete(input);
}

function addNullType(schema: JsonSchema): JsonSchema {
  if (typeof schema === 'boolean') {
    return schema;
  }
  const type = schema['type'];
  if (typeof type === 'string') {
    return { ...schema, type: [type, 'null'] };
  }
  if (Array.isArray(type) && type.every((item) => typeof item === 'string')) {
    return type.includes('null') ? schema : { ...schema, type: [...type, 'null'] };
  }
  return { anyOf: [schema, { type: 'null' }] };
}

function normalizeExclusiveBound(
  schema: Record<string, unknown>,
  exclusiveKey: 'exclusiveMinimum' | 'exclusiveMaximum',
  boundKey: 'minimum' | 'maximum',
  dialect: OpenApiDialect,
  path: readonly (string | number)[],
): void {
  const exclusive = schema[exclusiveKey];
  if (exclusive === undefined) {
    return;
  }
  if (dialect === '3.0') {
    if (typeof exclusive !== 'boolean') {
      fail(`${exclusiveKey} must be boolean in OpenAPI 3.0`, [...path, exclusiveKey]);
    }
    if (!exclusive) {
      delete schema[exclusiveKey];
      return;
    }
    const bound = schema[boundKey];
    if (typeof bound !== 'number' || !Number.isFinite(bound)) {
      fail(`${exclusiveKey}: true requires a finite ${boundKey} in OpenAPI 3.0`, [
        ...path,
        exclusiveKey,
      ]);
    }
    schema[exclusiveKey] = bound;
    delete schema[boundKey];
    return;
  }
  if (typeof exclusive !== 'number' || !Number.isFinite(exclusive)) {
    fail(`${exclusiveKey} must be a finite number in OpenAPI 3.1`, [...path, exclusiveKey]);
  }
}

function normalizeSchemaValue(
  input: JsonSchema,
  root: unknown,
  path: readonly (string | number)[],
  stack: readonly string[],
  dialect: OpenApiDialect,
): JsonSchema {
  if (typeof input === 'boolean') {
    return input;
  }
  const object = schemaObject(input, path);
  if (typeof object.$ref === 'string') {
    const reference = object.$ref;
    if (stack.includes(reference)) {
      return { $ref: reference };
    }
    const target = resolveLocalReference(root, reference, [...path, '$ref']) as JsonSchema;
    const siblings: Record<string, unknown> = {};
    Object.entries(object).forEach(([key, value]) => {
      if (key !== '$ref' && key !== 'nullable') {
        siblings[key] = value;
      }
    });
    const normalizedTarget = normalizeSchemaValue(
      target,
      root,
      path,
      [...stack, reference],
      dialect,
    );
    const normalizedBase =
      Object.keys(siblings).length === 0
        ? normalizedTarget
        : { allOf: [normalizedTarget, normalizeSchemaValue(siblings, root, path, stack, dialect)] };
    return object.nullable === true ? addNullType(normalizedBase) : normalizedBase;
  }
  const normalized: Record<string, unknown> = {};
  Object.entries(object).forEach(([key, value]) => {
    if (key === 'nullable') {
      return;
    }
    if (
      key === 'properties' ||
      key === 'patternProperties' ||
      key === '$defs' ||
      key === 'dependentSchemas'
    ) {
      if (!isRecord(value)) {
        fail(`schema ${key} must be an object`, [...path, key]);
      }
      const child: Record<string, unknown> = {};
      Object.entries(value).forEach(([childKey, childValue]) => {
        child[childKey] = normalizeSchemaValue(
          childValue as JsonSchema,
          root,
          [...path, key, childKey],
          stack,
          dialect,
        );
      });
      normalized[key] = child;
      return;
    }
    if (key === 'allOf' || key === 'anyOf' || key === 'oneOf' || key === 'prefixItems') {
      if (!Array.isArray(value)) {
        fail(`schema ${key} must be an array`, [...path, key]);
      }
      normalized[key] = value.map((item, index) =>
        normalizeSchemaValue(item as JsonSchema, root, [...path, key, index], stack, dialect),
      );
      return;
    }
    if (
      key === 'items' ||
      key === 'contains' ||
      key === 'additionalProperties' ||
      key === 'unevaluatedProperties' ||
      key === 'propertyNames' ||
      key === 'contentSchema' ||
      key === 'not' ||
      key === 'if' ||
      key === 'then' ||
      key === 'else' ||
      key === 'unevaluatedItems'
    ) {
      normalized[key] = normalizeSchemaValue(
        value as JsonSchema,
        root,
        [...path, key],
        stack,
        dialect,
      );
      return;
    }
    normalized[key] = value;
  });
  normalizeExclusiveBound(normalized, 'exclusiveMinimum', 'minimum', dialect, path);
  normalizeExclusiveBound(normalized, 'exclusiveMaximum', 'maximum', dialect, path);
  if (object.nullable === true) {
    return addNullType(normalized);
  }
  if (Array.isArray(normalized['required'])) {
    normalized['required'] = [
      ...new Set(normalized['required'].filter((item): item is string => typeof item === 'string')),
    ].sort();
  }
  return normalized;
}

export function validateJsonSchema(
  input: unknown,
  root: unknown = input,
  dialect: OpenApiDialect = '3.1',
): asserts input is JsonSchema {
  if (typeof input !== 'boolean' && !isRecord(input)) {
    fail('a JSON Schema must be an object or boolean schema');
  }
  validateSchemaShape(input, root, [], dialect, new Set());
}

export function normalizeJsonSchema(
  input: unknown,
  root: unknown = input,
  dialect: OpenApiDialect = '3.1',
): JsonSchema {
  validateJsonSchema(input, root, dialect);
  return normalizeSchemaValue(input, root, [], [], dialect);
}

export function isRecognizedSchemaKeyword(key: string): boolean {
  return schemaKeywords.has(key) || key.startsWith('x-');
}
