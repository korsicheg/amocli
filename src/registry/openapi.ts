import { fail } from './errors.js';
import { isRecord, resolveLocalReference, validateBoundedReferences } from './refs.js';
import { normalizeJsonSchema } from './schema.js';
import {
  operationSourceKey,
  type JsonSchema,
  type NormalizedSchemaSource,
  type NormalizedSchemaSourceOperation,
  type RegistryParameter,
  type RegistryRequestBody,
  type RegistryResponseProjection,
  type RegistrySourceInput,
  type OpenApiDialect,
  type UnknownRecord,
} from './types.js';

const operationMethods = ['get', 'post', 'patch', 'put', 'delete'] as const;
type OperationMethod = (typeof operationMethods)[number];
type HttpMethod = Uppercase<OperationMethod>;

function requiredString(value: unknown, path: readonly (string | number)[], label: string): string {
  if (typeof value !== 'string' || value.length === 0) {
    fail(`${label} must be a non-empty string`, path);
  }
  return value;
}

function requiredObject(
  value: unknown,
  path: readonly (string | number)[],
  label: string,
): UnknownRecord {
  if (!isRecord(value)) {
    fail(`${label} must be an object`, path);
  }
  return value;
}

function dereferenceObject(
  value: unknown,
  root: unknown,
  path: readonly (string | number)[],
): UnknownRecord {
  let current = value;
  const seen = new Set<string>();
  while (isRecord(current) && typeof current.$ref === 'string') {
    const reference = current.$ref;
    if (seen.has(reference)) {
      fail('cyclic OpenAPI object references are not normalizable', [...path, '$ref']);
    }
    seen.add(reference);
    const target = resolveLocalReference(root, reference, [...path, '$ref']);
    if (!isRecord(target)) {
      fail('an OpenAPI object reference must resolve to an object', [...path, '$ref']);
    }
    const siblings: Record<string, unknown> = {};
    Object.entries(current).forEach(([key, item]) => {
      if (key !== '$ref') {
        siblings[key] = item;
      }
    });
    current = { ...target, ...siblings };
  }
  return requiredObject(current, path, 'OpenAPI object');
}

function mediaTypeRank(mediaType: string): number {
  const normalized = mediaType.toLowerCase();
  if (normalized === 'application/json') {
    return 0;
  }
  if (normalized.endsWith('+json')) {
    return 1;
  }
  return 2;
}

function selectMediaType(
  content: UnknownRecord,
  path: readonly (string | number)[],
): [string, UnknownRecord] {
  const entries = Object.entries(content);
  if (entries.length === 0) {
    fail('OpenAPI content objects must contain at least one media type', path);
  }
  entries.sort(
    (left, right) =>
      mediaTypeRank(left[0]) - mediaTypeRank(right[0]) || left[0].localeCompare(right[0]),
  );
  const selected = entries[0];
  if (selected === undefined || !isRecord(selected[1])) {
    fail('an OpenAPI media type entry must be an object', path);
  }
  return [selected[0], selected[1]];
}

function schemaFromContent(
  value: unknown,
  root: unknown,
  dialect: OpenApiDialect,
  path: readonly (string | number)[],
): [string, JsonSchema] {
  const content = requiredObject(value, path, 'OpenAPI content');
  const [mediaType, mediaTypeObject] = selectMediaType(content, path);
  const schema =
    mediaTypeObject.schema === undefined
      ? true
      : normalizeJsonSchema(mediaTypeObject.schema, root, dialect);
  return [mediaType, schema];
}

function schemaAllowsNull(schema: JsonSchema): boolean {
  if (typeof schema === 'boolean' || !isRecord(schema)) {
    return schema === true;
  }
  return schema.type === 'null' || (Array.isArray(schema.type) && schema.type.includes('null'));
}

function schemaIsArray(schema: JsonSchema): boolean {
  return (
    isRecord(schema) &&
    (schema.type === 'array' || (Array.isArray(schema.type) && schema.type.includes('array')))
  );
}

function normalizeParameter(
  value: unknown,
  root: unknown,
  dialect: OpenApiDialect,
  path: readonly (string | number)[],
): RegistryParameter {
  const parameter = dereferenceObject(value, root, path);
  const name = requiredString(parameter.name, [...path, 'name'], 'parameter name');
  const location = requiredString(parameter.in, [...path, 'in'], 'parameter location');
  if (location !== 'path' && location !== 'query' && location !== 'header') {
    fail(`unsupported OpenAPI parameter location ${JSON.stringify(location)}`, [...path, 'in']);
  }
  const schema =
    parameter.schema === undefined
      ? parameter.content === undefined
        ? true
        : schemaFromContent(parameter.content, root, dialect, [...path, 'content'])[1]
      : normalizeJsonSchema(parameter.schema, root, dialect);
  const required = parameter.required === true || location === 'path';
  if (location === 'path' && parameter.required !== true) {
    fail('OpenAPI path parameters must be required', [...path, 'required']);
  }
  return {
    name,
    location,
    required,
    repeated: schemaIsArray(schema),
    nullable: schemaAllowsNull(schema),
    schema,
  };
}

function parameterKey(parameter: RegistryParameter): string {
  return `${parameter.location}:${parameter.location === 'header' ? parameter.name.toLowerCase() : parameter.name}`;
}

function normalizeParameterGroup(
  value: unknown,
  label: string,
  root: unknown,
  dialect: OpenApiDialect,
  path: readonly (string | number)[],
  parameters: Map<string, RegistryParameter>,
  override: boolean,
): void {
  if (value === undefined) {
    return;
  }
  if (!Array.isArray(value)) {
    fail(`${label} must be an array`, [...path, label]);
  }
  const groupKeys = new Set<string>();
  value.forEach((item, index) => {
    const parameter = normalizeParameter(item, root, dialect, [...path, label, index]);
    const key = parameterKey(parameter);
    if (groupKeys.has(key) || (parameters.has(key) && !override)) {
      fail(`duplicate OpenAPI parameter definition for ${key}`, [...path, label, index]);
    }
    groupKeys.add(key);
    parameters.set(key, parameter);
  });
}

function normalizeParameters(
  pathParameters: unknown,
  operationParameters: unknown,
  root: unknown,
  dialect: OpenApiDialect,
  path: readonly (string | number)[],
): RegistryParameter[] {
  const parameters = new Map<string, RegistryParameter>();
  normalizeParameterGroup(
    pathParameters,
    'path parameters',
    root,
    dialect,
    path,
    parameters,
    false,
  );
  normalizeParameterGroup(
    operationParameters,
    'operation parameters',
    root,
    dialect,
    path,
    parameters,
    true,
  );
  return [...parameters.values()].sort(
    (left, right) =>
      left.location.localeCompare(right.location) || left.name.localeCompare(right.name),
  );
}

function normalizeRequestBody(
  value: unknown,
  root: unknown,
  dialect: OpenApiDialect,
  path: readonly (string | number)[],
): RegistryRequestBody {
  const body = dereferenceObject(value, root, path);
  if (body.content === undefined) {
    fail('OpenAPI requestBody must declare content', [...path, 'content']);
  }
  const [mediaType, schema] = schemaFromContent(body.content, root, dialect, [...path, 'content']);
  return {
    required: body.required === true,
    mediaType,
    schema,
    rawBodyUnwrapped: false,
  };
}

function normalizeResponse(
  value: unknown,
  root: unknown,
  dialect: OpenApiDialect,
  path: readonly (string | number)[],
): RegistryResponseProjection | null {
  const response = dereferenceObject(value, root, path);
  if (response.content === undefined) {
    return null;
  }
  const [mediaType, schema] = schemaFromContent(response.content, root, dialect, [
    ...path,
    'content',
  ]);
  return { mediaType, schema };
}

function normalizeResponses(
  value: unknown,
  root: unknown,
  dialect: OpenApiDialect,
  path: readonly (string | number)[],
): RegistryResponseProjection | null {
  if (value === undefined) {
    return null;
  }
  const responses = requiredObject(value, path, 'OpenAPI responses');
  const candidates = Object.keys(responses)
    .filter((status) => status === 'default' || /^2[0-9]{2}$/u.test(status))
    .sort((left, right) => {
      if (left === 'default') return 1;
      if (right === 'default') return -1;
      return Number(left) - Number(right);
    });
  const selected = candidates[0];
  return selected === undefined
    ? null
    : normalizeResponse(responses[selected], root, dialect, [...path, selected]);
}

function normalizeOperation(
  value: unknown,
  pathItem: UnknownRecord,
  root: unknown,
  dialect: OpenApiDialect,
  path: string,
  method: OperationMethod,
): NormalizedSchemaSourceOperation {
  const operation = dereferenceObject(value, root, [...path, method]);
  const httpMethod = method.toUpperCase() as HttpMethod;
  const parameters = normalizeParameters(pathItem.parameters, operation.parameters, root, dialect, [
    ...path,
    method,
  ]);
  const requestBody =
    operation.requestBody === undefined
      ? null
      : normalizeRequestBody(operation.requestBody, root, dialect, [
          ...path,
          method,
          'requestBody',
        ]);
  return {
    path,
    method: httpMethod,
    operationId: typeof operation.operationId === 'string' ? operation.operationId : null,
    parameters,
    requestBody,
    response: normalizeResponses(operation.responses, root, dialect, [
      ...path,
      method,
      'responses',
    ]),
  };
}

export function normalizeOpenApiDocument(
  input: unknown,
  sourceId = 'source',
  provenance: Pick<RegistrySourceInput, 'path' | 'revision' | 'contentSha256'> = {},
): NormalizedSchemaSource {
  if (sourceId.length === 0) {
    fail('OpenAPI source ID must be non-empty', ['sourceId']);
  }
  if (provenance.path !== undefined && provenance.path.length === 0) {
    fail('OpenAPI source path must be non-empty', ['sourcePath']);
  }
  if (provenance.revision !== undefined && provenance.revision.length === 0) {
    fail('OpenAPI source revision must be non-empty', ['sourceRevision']);
  }
  if (provenance.contentSha256 !== undefined && !/^[0-9a-f]{64}$/u.test(provenance.contentSha256)) {
    fail('OpenAPI source contentSha256 must be a lowercase SHA-256 hex digest', ['contentSha256']);
  }
  if (!isRecord(input)) {
    fail('OpenAPI document must be an object');
  }
  const openapi = requiredString(input.openapi, ['openapi'], 'OpenAPI version');
  const dialect = openapi.startsWith('3.1.') ? '3.1' : openapi.startsWith('3.0.') ? '3.0' : null;
  if (dialect === null) {
    fail('only OpenAPI 3.0 and 3.1 documents are supported', ['openapi']);
  }
  validateBoundedReferences(input);
  const paths = requiredObject(input.paths, ['paths'], 'OpenAPI paths');
  const operations: Record<string, NormalizedSchemaSourceOperation> = {};
  Object.keys(paths)
    .sort()
    .forEach((path) => {
      if (!path.startsWith('/')) {
        fail('OpenAPI path keys must start with /', ['paths', path]);
      }
      const pathItem = dereferenceObject(paths[path], input, ['paths', path]);
      for (const method of ['head', 'options', 'trace'] as const) {
        if (pathItem[method] !== undefined) {
          fail(`OpenAPI method ${method.toUpperCase()} is not supported by the callable registry`, [
            'paths',
            path,
            method,
          ]);
        }
      }
      for (const method of operationMethods) {
        if (pathItem[method] !== undefined) {
          const operation = normalizeOperation(
            pathItem[method],
            pathItem,
            input,
            dialect,
            path,
            method,
          );
          operations[operationSourceKey(operation.method, path)] = operation;
        }
      }
    });
  const normalized: NormalizedSchemaSource = { id: sourceId, dialect, operations };
  return {
    ...normalized,
    ...(provenance.path === undefined ? {} : { path: provenance.path }),
    ...(provenance.revision === undefined ? {} : { revision: provenance.revision }),
    ...(provenance.contentSha256 === undefined ? {} : { contentSha256: provenance.contentSha256 }),
  };
}
