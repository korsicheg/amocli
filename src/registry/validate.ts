import {
  OperationIdSchema,
  OperationMetadataSchema,
  isDispatchableOperation,
} from '../contracts/operation.js';
import { fail } from './errors.js';
import { parseJsonDocument } from './json.js';
import { isRecord } from './refs.js';
import { validateJsonSchema } from './schema.js';
import type { Registry, UnknownRecord } from './types.js';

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

function requiredString(value: unknown, path: readonly (string | number)[], label: string): string {
  if (typeof value !== 'string' || value.length === 0) {
    fail(`${label} must be a non-empty string`, path);
  }
  return value;
}

function requiredBoolean(
  value: unknown,
  path: readonly (string | number)[],
  label: string,
): boolean {
  if (typeof value !== 'boolean') {
    fail(`${label} must be a boolean`, path);
  }
  return value;
}

function stringArray(value: unknown, path: readonly (string | number)[], label: string): string[] {
  if (!Array.isArray(value)) {
    fail(`${label} must be an array of non-empty strings`, path);
  }
  const strings: string[] = [];
  value.forEach((item) => {
    if (typeof item !== 'string' || item.length === 0) {
      fail(`${label} must be an array of non-empty strings`, path);
    }
    strings.push(item);
  });
  if (new Set(strings).size !== strings.length) {
    fail(`${label} must not contain duplicates`, path);
  }
  return strings;
}

function validateRequest(operation: UnknownRecord, path: readonly (string | number)[]): void {
  const request = requiredObject(operation.request, [...path, 'request'], 'registry request');
  if (!Array.isArray(request.parameters)) {
    fail('registry request parameters must be an array', [...path, 'request', 'parameters']);
  }
  request.parameters.forEach((value, index) => {
    const parameter = requiredObject(
      value,
      [...path, 'request', 'parameters', index],
      'registry parameter',
    );
    requiredString(
      parameter.name,
      [...path, 'request', 'parameters', index, 'name'],
      'parameter name',
    );
    const location = requiredString(
      parameter.location,
      [...path, 'request', 'parameters', index, 'location'],
      'parameter location',
    );
    if (location !== 'path' && location !== 'query' && location !== 'header') {
      fail('registry parameter location is unsupported', [
        ...path,
        'request',
        'parameters',
        index,
        'location',
      ]);
    }
    requiredBoolean(
      parameter.required,
      [...path, 'request', 'parameters', index, 'required'],
      'parameter required',
    );
    requiredBoolean(
      parameter.repeated,
      [...path, 'request', 'parameters', index, 'repeated'],
      'parameter repeated',
    );
    requiredBoolean(
      parameter.nullable,
      [...path, 'request', 'parameters', index, 'nullable'],
      'parameter nullable',
    );
    validateJsonSchema(parameter.schema);
  });
  if (request.body !== null) {
    const body = requiredObject(
      request.body,
      [...path, 'request', 'body'],
      'registry request body',
    );
    requiredBoolean(
      body.required,
      [...path, 'request', 'body', 'required'],
      'request body required',
    );
    requiredString(
      body.mediaType,
      [...path, 'request', 'body', 'mediaType'],
      'request body media type',
    );
    requiredBoolean(
      body.rawBodyUnwrapped,
      [...path, 'request', 'body', 'rawBodyUnwrapped'],
      'request body rawBodyUnwrapped',
    );
    validateJsonSchema(body.schema);
  }
  validateJsonSchema(request.inputSchema);
}

function validateResponse(operation: UnknownRecord, path: readonly (string | number)[]): void {
  if (operation.response === null) {
    return;
  }
  const response = requiredObject(operation.response, [...path, 'response'], 'registry response');
  requiredString(response.mediaType, [...path, 'response', 'mediaType'], 'response media type');
  validateJsonSchema(response.schema);
}

function validateSourceProvenance(value: unknown, sourceIds: readonly string[]): void {
  if (!Array.isArray(value)) {
    fail('registry sourceProvenance must be an array', ['sourceProvenance']);
  }
  const ids = new Set<string>();
  value.forEach((item, index) => {
    const provenance = requiredObject(item, ['sourceProvenance', index], 'source provenance');
    const id = requiredString(
      provenance.id,
      ['sourceProvenance', index, 'id'],
      'source provenance id',
    );
    if (ids.has(id)) {
      fail('registry source provenance IDs must be unique', ['sourceProvenance', index, 'id']);
    }
    ids.add(id);
    if (!sourceIds.includes(id)) {
      fail('registry source provenance ID must be listed in sourceIds', [
        'sourceProvenance',
        index,
        'id',
      ]);
    }
    const path = provenance.path;
    const revision = provenance.revision;
    const contentSha256 = provenance.contentSha256;
    if (path === undefined && revision === undefined && contentSha256 === undefined) {
      fail('registry source provenance cannot be empty', ['sourceProvenance', index]);
    }
    if (path !== undefined) {
      requiredString(path, ['sourceProvenance', index, 'path'], 'source provenance path');
    }
    if (revision !== undefined) {
      requiredString(
        revision,
        ['sourceProvenance', index, 'revision'],
        'source provenance revision',
      );
    }
    if (
      contentSha256 !== undefined &&
      (typeof contentSha256 !== 'string' || !/^[0-9a-f]{64}$/u.test(contentSha256))
    ) {
      fail('source provenance contentSha256 must be a lowercase SHA-256 hex digest', [
        'sourceProvenance',
        index,
        'contentSha256',
      ]);
    }
  });
}

export function validateRegistry(input: unknown): asserts input is Registry {
  const registry = requiredObject(input, [], 'registry');
  if (registry.schemaVersion !== 1) {
    fail('registry schemaVersion must be 1', ['schemaVersion']);
  }
  if (registry.schemaDialect !== 'https://json-schema.org/draft/2020-12/schema') {
    fail('registry schemaDialect must be draft 2020-12', ['schemaDialect']);
  }
  requiredString(registry.inventoryId, ['inventoryId'], 'registry inventoryId');
  requiredString(registry.generatedAt, ['generatedAt'], 'registry generatedAt');
  const sourceIds = stringArray(registry.sourceIds, ['sourceIds'], 'registry sourceIds');
  validateSourceProvenance(registry.sourceProvenance, sourceIds);
  stringArray(registry.overlayIds, ['overlayIds'], 'registry overlayIds');
  const operations = requiredObject(registry.operations, ['operations'], 'registry operations');
  Object.entries(operations).forEach(([id, value]) => {
    if (!OperationIdSchema.safeParse(id).success) {
      fail('registry operation keys must be canonical operation IDs', ['operations', id]);
    }
    const operation = requiredObject(value, ['operations', id], 'registry operation');
    const metadata = requiredObject(
      operation.metadata,
      ['operations', id, 'metadata'],
      'registry operation metadata',
    );
    const parsedMetadata = OperationMetadataSchema.safeParse(metadata);
    if (!parsedMetadata.success) {
      fail(
        `registry operation metadata is invalid: ${parsedMetadata.error.issues.map((issue) => issue.message).join('; ')}`,
        ['operations', id, 'metadata'],
      );
    }
    if (parsedMetadata.data.id !== id) {
      fail('registry operation metadata ID must match its map key', [
        'operations',
        id,
        'metadata',
        'id',
      ]);
    }
    const routing = requiredObject(
      operation.routing,
      ['operations', id, 'routing'],
      'registry routing',
    );
    if (
      routing.serviceOrigin !== parsedMetadata.data.auth.serviceOrigin ||
      routing.credentialAudience !== parsedMetadata.data.auth.credentialAudience
    ) {
      fail('registry routing must match operation auth metadata', ['operations', id, 'routing']);
    }
    if (operation.dispatchable !== isDispatchableOperation(parsedMetadata.data)) {
      fail('registry dispatchable flag must match operation metadata', [
        'operations',
        id,
        'dispatchable',
      ]);
    }
    validateRequest(operation, ['operations', id]);
    validateResponse(operation, ['operations', id]);
    stringArray(
      operation.schemaSourceIds,
      ['operations', id, 'schemaSourceIds'],
      'schema source IDs',
    );
  });
  if (!Array.isArray(registry.families)) {
    fail('registry families must be an array', ['families']);
  }
  registry.families.forEach((value, index) => {
    const family = requiredObject(value, ['families', index], 'registry family summary');
    requiredString(family.id, ['families', index, 'id'], 'family summary id');
    requiredString(family.product, ['families', index, 'product'], 'family summary product');
    requiredString(family.service, ['families', index, 'service'], 'family summary service');
    requiredString(family.family, ['families', index, 'family'], 'family summary family');
    requiredString(family.method, ['families', index, 'method'], 'family summary method');
    requiredString(family.path, ['families', index, 'path'], 'family summary path');
    if (family.title !== null && typeof family.title !== 'string') {
      fail('family summary title must be a string or null', ['families', index, 'title']);
    }
    requiredString(family.scope, ['families', index, 'scope'], 'family summary scope');
    requiredString(
      family.implementation,
      ['families', index, 'implementation'],
      'family summary implementation',
    );
    requiredString(
      family.verification,
      ['families', index, 'verification'],
      'family summary verification',
    );
    requiredString(
      family.availability,
      ['families', index, 'availability'],
      'family summary availability',
    );
  });
}

export function parseRegistryDocument(input: string | Uint8Array): Registry {
  const parsed = parseJsonDocument(input, 'registry JSON');
  validateRegistry(parsed);
  return parsed;
}
