import { RegistryValidationError } from './errors.js';
import { isRecord, resolveLocalReference } from './refs.js';
import type { InputValidator, JsonSchema, ValidationIssue, ValidationResult } from './types.js';

function sameJson(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) {
    return true;
  }
  if (Array.isArray(left) && Array.isArray(right)) {
    return (
      left.length === right.length && left.every((item, index) => sameJson(item, right[index]))
    );
  }
  if (isRecord(left) && isRecord(right)) {
    const leftKeys = Object.keys(left).sort();
    const rightKeys = Object.keys(right).sort();
    return (
      leftKeys.length === rightKeys.length &&
      leftKeys.every((key, index) => key === rightKeys[index] && sameJson(left[key], right[key]))
    );
  }
  return false;
}

function typeMatches(value: unknown, type: string): boolean {
  switch (type) {
    case 'array':
      return Array.isArray(value);
    case 'boolean':
      return typeof value === 'boolean';
    case 'integer':
      return typeof value === 'number' && Number.isFinite(value) && Number.isInteger(value);
    case 'null':
      return value === null;
    case 'number':
      return typeof value === 'number' && Number.isFinite(value);
    case 'object':
      return isRecord(value);
    case 'string':
      return typeof value === 'string';
    default:
      return true;
  }
}

function issue(
  path: readonly (string | number)[],
  message: string,
  keyword?: string,
): ValidationIssue {
  return keyword === undefined ? { path, message } : { path, message, keyword };
}

interface ValidationState {
  readonly objectPairs: WeakMap<object, WeakSet<object>>;
  readonly primitivePairs: WeakMap<object, Set<string>>;
}

function createValidationState(): ValidationState {
  return { objectPairs: new WeakMap(), primitivePairs: new WeakMap() };
}

function pairPath(path: readonly (string | number)[]): string {
  return JSON.stringify(path);
}

function enterSchemaInstance(
  schema: object,
  value: unknown,
  path: readonly (string | number)[],
  state: ValidationState,
): boolean {
  if (value !== null && typeof value === 'object') {
    const values = state.objectPairs.get(schema) ?? new WeakSet<object>();
    if (values.has(value)) {
      return false;
    }
    values.add(value);
    state.objectPairs.set(schema, values);
    return true;
  }
  const paths = state.primitivePairs.get(schema) ?? new Set<string>();
  const key = pairPath(path);
  if (paths.has(key)) {
    return false;
  }
  paths.add(key);
  state.primitivePairs.set(schema, paths);
  return true;
}

function leaveSchemaInstance(
  schema: object,
  value: unknown,
  path: readonly (string | number)[],
  state: ValidationState,
): void {
  if (value !== null && typeof value === 'object') {
    const values = state.objectPairs.get(schema);
    values?.delete(value);
    return;
  }
  state.primitivePairs.get(schema)?.delete(pairPath(path));
}

function validateValue(
  value: unknown,
  schema: JsonSchema,
  path: readonly (string | number)[],
  root: JsonSchema,
  state: ValidationState,
): ValidationIssue[] {
  if (schema === true) {
    return [];
  }
  if (schema === false) {
    return [issue(path, 'value is not allowed by the schema', 'falseSchema')];
  }
  if (!isRecord(schema)) {
    return [issue(path, 'schema is not an object or boolean')];
  }
  if (typeof schema.$ref === 'string') {
    let target: unknown;
    try {
      target = resolveLocalReference(root, schema.$ref, [...path, '$ref']);
    } catch {
      return [issue(path, 'schema reference cannot be resolved', '$ref')];
    }
    if (typeof target !== 'boolean' && !isRecord(target)) {
      return [issue(path, 'schema reference does not resolve to a schema', '$ref')];
    }
    if (typeof target === 'boolean') {
      return validateValue(value, target, path, root, state);
    }
    if (!enterSchemaInstance(target, value, path, state)) {
      return [];
    }
    try {
      return validateValue(value, target, path, root, state);
    } finally {
      leaveSchemaInstance(target, value, path, state);
    }
  }
  const issues: ValidationIssue[] = [];
  const type = schema.type;
  if (typeof type === 'string' && !typeMatches(value, type)) {
    issues.push(issue(path, `expected ${type}`, 'type'));
    return issues;
  }
  if (
    Array.isArray(type) &&
    !type.some((item) => typeof item === 'string' && typeMatches(value, item))
  ) {
    issues.push(issue(path, 'value does not match any declared type', 'type'));
    return issues;
  }
  if (schema.const !== undefined && !sameJson(value, schema.const)) {
    issues.push(issue(path, 'value does not match const', 'const'));
  }
  if (Array.isArray(schema.enum) && !schema.enum.some((item) => sameJson(value, item))) {
    issues.push(issue(path, 'value is not one of the allowed values', 'enum'));
  }
  if (typeof value === 'string') {
    const length = Array.from(value).length;
    if (typeof schema.minLength === 'number' && length < schema.minLength) {
      issues.push(issue(path, `string length must be at least ${schema.minLength}`, 'minLength'));
    }
    if (typeof schema.maxLength === 'number' && length > schema.maxLength) {
      issues.push(issue(path, `string length must be at most ${schema.maxLength}`, 'maxLength'));
    }
    if (typeof schema.pattern === 'string') {
      try {
        if (!new RegExp(schema.pattern, 'u').test(value)) {
          issues.push(issue(path, 'string does not match pattern', 'pattern'));
        }
      } catch {
        issues.push(issue(path, 'schema pattern is invalid', 'pattern'));
      }
    }
    if (schema.format === 'date' && !/^\d{4}-\d{2}-\d{2}$/u.test(value)) {
      issues.push(issue(path, 'string is not an RFC3339 full-date', 'format'));
    }
    if (schema.format === 'date-time' && Number.isNaN(Date.parse(value))) {
      issues.push(issue(path, 'string is not a date-time', 'format'));
    }
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    if (
      typeof schema.multipleOf === 'number' &&
      schema.multipleOf > 0 &&
      Math.abs(value / schema.multipleOf - Math.round(value / schema.multipleOf)) > 1e-10
    ) {
      issues.push(issue(path, 'number is not a multipleOf value', 'multipleOf'));
    }
    if (typeof schema.minimum === 'number' && value < schema.minimum) {
      issues.push(issue(path, `number must be at least ${schema.minimum}`, 'minimum'));
    }
    if (typeof schema.maximum === 'number' && value > schema.maximum) {
      issues.push(issue(path, `number must be at most ${schema.maximum}`, 'maximum'));
    }
    if (typeof schema.exclusiveMinimum === 'number' && value <= schema.exclusiveMinimum) {
      issues.push(
        issue(path, `number must be greater than ${schema.exclusiveMinimum}`, 'exclusiveMinimum'),
      );
    }
    if (typeof schema.exclusiveMaximum === 'number' && value >= schema.exclusiveMaximum) {
      issues.push(
        issue(path, `number must be less than ${schema.exclusiveMaximum}`, 'exclusiveMaximum'),
      );
    }
  }
  if (Array.isArray(value)) {
    if (typeof schema.minItems === 'number' && value.length < schema.minItems) {
      issues.push(issue(path, `array must contain at least ${schema.minItems} items`, 'minItems'));
    }
    if (typeof schema.maxItems === 'number' && value.length > schema.maxItems) {
      issues.push(issue(path, `array must contain at most ${schema.maxItems} items`, 'maxItems'));
    }
    if (
      schema.uniqueItems === true &&
      value.some((item, index) =>
        value.slice(0, index).some((previous) => sameJson(previous, item)),
      )
    ) {
      issues.push(issue(path, 'array items must be unique', 'uniqueItems'));
    }
    if (Array.isArray(schema.prefixItems)) {
      schema.prefixItems.forEach((item, index) => {
        if (index < value.length) {
          issues.push(
            ...validateValue(value[index], item as JsonSchema, [...path, index], root, state),
          );
        }
      });
    }
    if (schema.items !== undefined) {
      value.forEach((item, index) =>
        issues.push(
          ...validateValue(item, schema.items as JsonSchema, [...path, index], root, state),
        ),
      );
    }
    if (schema.contains !== undefined) {
      const matches = value.filter(
        (item) =>
          validateValue(item, schema.contains as JsonSchema, path, root, state).length === 0,
      ).length;
      if (matches < (typeof schema.minContains === 'number' ? schema.minContains : 1)) {
        issues.push(issue(path, 'array does not contain enough matching items', 'contains'));
      }
      if (typeof schema.maxContains === 'number' && matches > schema.maxContains) {
        issues.push(issue(path, 'array contains too many matching items', 'maxContains'));
      }
    }
  }
  if (isRecord(value)) {
    const properties = isRecord(schema.properties) ? schema.properties : {};
    const patternProperties = isRecord(schema.patternProperties) ? schema.patternProperties : {};
    if (
      typeof schema.minProperties === 'number' &&
      Object.keys(value).length < schema.minProperties
    ) {
      issues.push(
        issue(
          path,
          `object must contain at least ${schema.minProperties} properties`,
          'minProperties',
        ),
      );
    }
    if (
      typeof schema.maxProperties === 'number' &&
      Object.keys(value).length > schema.maxProperties
    ) {
      issues.push(
        issue(
          path,
          `object must contain at most ${schema.maxProperties} properties`,
          'maxProperties',
        ),
      );
    }
    const required = Array.isArray(schema.required)
      ? schema.required.filter((item): item is string => typeof item === 'string')
      : [];
    required.forEach((name) => {
      if (!Object.hasOwn(value, name)) {
        issues.push(issue([...path, name], 'required property is missing', 'required'));
      }
    });
    Object.entries(properties).forEach(([name, propertySchema]) => {
      if (Object.hasOwn(value, name)) {
        issues.push(
          ...validateValue(value[name], propertySchema as JsonSchema, [...path, name], root, state),
        );
      }
    });
    const patternMatches = new Set<string>();
    Object.entries(value).forEach(([name, item]) => {
      Object.entries(patternProperties).forEach(([pattern, patternSchema]) => {
        try {
          if (new RegExp(pattern, 'u').test(name)) {
            patternMatches.add(name);
            issues.push(
              ...validateValue(item, patternSchema as JsonSchema, [...path, name], root, state),
            );
          }
        } catch {
          issues.push(
            issue(
              [...path, name],
              'schema patternProperties expression is invalid',
              'patternProperties',
            ),
          );
        }
      });
    });
    if (schema.additionalProperties === false) {
      Object.keys(value).forEach((name) => {
        if (!Object.hasOwn(properties, name) && !patternMatches.has(name)) {
          issues.push(
            issue([...path, name], 'additional property is not allowed', 'additionalProperties'),
          );
        }
      });
    } else if (isRecord(schema.additionalProperties)) {
      Object.entries(value).forEach(([name, item]) => {
        if (!Object.hasOwn(properties, name) && !patternMatches.has(name)) {
          issues.push(
            ...validateValue(
              item,
              schema.additionalProperties as JsonSchema,
              [...path, name],
              root,
              state,
            ),
          );
        }
      });
    }
    if (schema.propertyNames !== undefined) {
      Object.keys(value).forEach((name) => {
        issues.push(
          ...validateValue(name, schema.propertyNames as JsonSchema, [...path, name], root, state),
        );
      });
    }
    if (isRecord(schema.dependentRequired)) {
      Object.entries(schema.dependentRequired).forEach(([name, dependency]) => {
        if (Object.hasOwn(value, name) && Array.isArray(dependency)) {
          dependency
            .filter((item): item is string => typeof item === 'string')
            .forEach((requiredName) => {
              if (!Object.hasOwn(value, requiredName)) {
                issues.push(
                  issue(
                    [...path, requiredName],
                    `property is required when ${name} is present`,
                    'dependentRequired',
                  ),
                );
              }
            });
        }
      });
    }
    if (isRecord(schema.dependentSchemas)) {
      Object.entries(schema.dependentSchemas).forEach(([name, dependentSchema]) => {
        if (Object.hasOwn(value, name)) {
          issues.push(...validateValue(value, dependentSchema as JsonSchema, path, root, state));
        }
      });
    }
  }
  for (const [keyword, operator] of [
    ['allOf', 'all'],
    ['anyOf', 'any'],
    ['oneOf', 'one'],
  ] as const) {
    const branches = schema[keyword];
    if (!Array.isArray(branches)) {
      continue;
    }
    const branchIssues = branches.map((branch) =>
      validateValue(value, branch as JsonSchema, path, root, state),
    );
    const matches = branchIssues.filter((branch) => branch.length === 0).length;
    if (operator === 'all' && branchIssues.some((branch) => branch.length > 0)) {
      issues.push(issue(path, 'value does not satisfy allOf', keyword));
    }
    if (operator === 'any' && matches === 0) {
      issues.push(issue(path, 'value does not satisfy anyOf', keyword));
    }
    if (operator === 'one' && matches !== 1) {
      issues.push(issue(path, 'value does not satisfy exactly one oneOf branch', keyword));
    }
  }
  if (schema.not !== undefined) {
    if (validateValue(value, schema.not as JsonSchema, path, root, state).length === 0) {
      issues.push(issue(path, 'value matches a forbidden schema', 'not'));
    }
  }
  if (schema.if !== undefined) {
    const matches = validateValue(value, schema.if as JsonSchema, path, root, state).length === 0;
    if (matches && schema.then !== undefined) {
      issues.push(...validateValue(value, schema.then as JsonSchema, path, root, state));
    }
    if (!matches && schema.else !== undefined) {
      issues.push(...validateValue(value, schema.else as JsonSchema, path, root, state));
    }
  }
  return issues;
}

export function validateJsonValue(input: unknown, schema: JsonSchema): ValidationResult {
  const issues = validateValue(input, schema, [], schema, createValidationState());
  return issues.length === 0 ? { success: true, data: input } : { success: false, issues };
}

export function createInputValidator(schema: JsonSchema): InputValidator {
  const validate = (input: unknown): ValidationResult => validateJsonValue(input, schema);
  return {
    schema,
    validate,
    safeParse: validate,
    parse(input: unknown): unknown {
      const result = validate(input);
      if (!result.success) {
        throw new RegistryValidationError(result.issues.map((item) => item.message).join('; '));
      }
      return result.data;
    },
  };
}
