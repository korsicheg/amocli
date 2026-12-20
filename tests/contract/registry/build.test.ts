import { describe, expect, it } from 'vitest';
import {
  buildRegistry,
  generateRegistryJson,
  lookupOperation,
  validateOperationInput,
} from '../../../src/registry/build.js';
import { validateRegistry } from '../../../src/registry/validate.js';
import { RegistryValidationError } from '../../../src/registry/errors.js';
import { generatedRegistry } from '../../../src/registry/generated/registry.js';
import { schemaSource, accountId, inventory, leadsCreateId, sourceWithPath } from './fixtures.js';
import { isRecord } from '../../../src/registry/refs.js';

function operationBodySchema(
  registry: ReturnType<typeof buildRegistry>,
  id: string,
): Record<string, unknown> {
  const operation = registry.operations[id];
  if (
    operation === undefined ||
    operation.request.body === null ||
    !isRecord(operation.request.body.schema)
  ) {
    throw new Error('expected operation body schema');
  }
  return operation.request.body.schema;
}

describe('registry generation contract', () => {
  it('generates inventory operations and preserves routing and lookup boundaries', () => {
    const registry = buildRegistry({
      inventory,
      sources: [{ id: 'fixture', document: schemaSource() }],
    });
    expect(Object.keys(registry.operations)).toHaveLength(166);
    expect(registry.families).toHaveLength(33);
    const account = lookupOperation(registry, accountId);
    expect(account?.metadata.path).toBe('/api/v4/account');
    expect(account?.routing).toEqual({
      serviceOrigin: 'account-subdomain',
      credentialAudience: 'crm-service',
    });
    expect(JSON.stringify(registry)).not.toContain('must-not-route.example.test');
    expect(lookupOperation(registry, 'not-an-operation')).toBeUndefined();
    expect(lookupOperation(registry, registry.families[0]?.id)).toBeUndefined();
  });

  it('projects parameters and request bodies into an executor validator', () => {
    const registry = buildRegistry({
      inventory,
      sources: [{ id: 'fixture', document: schemaSource() }],
    });
    expect(validateOperationInput(registry, accountId, {})).toEqual({ success: true, data: {} });
    expect(validateOperationInput(registry, accountId, { with: 10 }).success).toBe(false);
    expect(
      validateOperationInput(registry, leadsCreateId, { body: { RAW_BODY: [{ name: 'lead' }] } })
        .success,
    ).toBe(true);
    expect(
      validateOperationInput(registry, leadsCreateId, {
        body: { RAW_BODY: [{ name: 'lead' }], extra: true },
      }).success,
    ).toBe(false);
  });

  it('keeps a legitimate RAW_BODY property until a named correction unwraps it', () => {
    const ordinary = buildRegistry({
      inventory,
      sources: [{ id: 'fixture', document: schemaSource() }],
    });
    expect(operationBodySchema(ordinary, leadsCreateId)['properties']).toHaveProperty('RAW_BODY');
    expect(ordinary.operations[leadsCreateId]?.request.body?.rawBodyUnwrapped).toBe(false);

    const corrected = buildRegistry({
      inventory,
      sources: [{ id: 'fixture', document: schemaSource() }],
      overlays: [{ schema_version: 1, operations: { [leadsCreateId]: { rawBody: true } } }],
    });
    expect(operationBodySchema(corrected, leadsCreateId)).toMatchObject({
      type: 'array',
      minItems: 1,
    });
    expect(operationBodySchema(corrected, leadsCreateId)['properties']).toBeUndefined();
    expect(corrected.operations[leadsCreateId]?.request.body?.rawBodyUnwrapped).toBe(true);
    expect(
      validateOperationInput(corrected, leadsCreateId, { body: [{ name: 'lead' }] }).success,
    ).toBe(true);
    expect(
      validateOperationInput(corrected, leadsCreateId, { body: { RAW_BODY: [{ name: 'lead' }] } })
        .success,
    ).toBe(false);
  });

  it('requires the exact overlay schema version and rejects global corrections', () => {
    expect(() => buildRegistry({ inventory, overlays: [{ operations: {} }] })).toThrow(
      /schema_version.*exactly 1/iu,
    );
    expect(() =>
      buildRegistry({ inventory, overlays: [{ schema_version: 2, operations: {} }] }),
    ).toThrow(/schema_version.*exactly 1/iu);
    expect(() =>
      buildRegistry({ inventory, overlays: [{ schemaVersion: 1, operations: {} }] }),
    ).toThrow(/schema_version.*exactly 1/iu);
    expect(() =>
      buildRegistry({ inventory, overlays: [{ schema_version: 1, rawBody: true }] }),
    ).toThrow(RegistryValidationError);
    expect(() =>
      buildRegistry({
        inventory,
        overlays: [{ schema_version: 1, operations: { '*': { rawBody: true } } }],
      }),
    ).toThrow(RegistryValidationError);
  });

  it('lets an operation-level parameter replace its path-level definition', () => {
    const source = {
      openapi: '3.1.0',
      info: { title: 'override fixture', version: '1.0.0' },
      paths: {
        '/api/v4/account': {
          parameters: [{ name: 'with', in: 'query', schema: { type: 'string' } }],
          get: { parameters: [{ name: 'with', in: 'query', schema: { type: 'integer' } }] },
        },
      },
    };
    const registry = buildRegistry({ inventory, sources: [{ id: 'override', document: source }] });
    expect(registry.operations[accountId]?.request.parameters).toMatchObject([
      { name: 'with', schema: { type: 'integer' } },
    ]);
    expect(validateOperationInput(registry, accountId, { with: 3 }).success).toBe(true);
    expect(validateOperationInput(registry, accountId, { with: '3' }).success).toBe(false);
  });

  it('rejects remote refs, path escapes, and duplicate parameter definitions', () => {
    const remote = sourceWithPath('/api/v4/account', 'get', {
      responses: {
        '200': {
          content: { 'application/json': { schema: { $ref: 'https://example.test/schema.json' } } },
        },
      },
    });
    expect(() =>
      buildRegistry({ inventory, sources: [{ id: 'remote', document: remote }] }),
    ).toThrow(/local JSON references/iu);

    const escape = sourceWithPath('/api/v4/account', 'get', {
      responses: {
        '200': { content: { 'application/json': { schema: { $ref: '#/../secret' } } } },
      },
    });
    expect(() =>
      buildRegistry({ inventory, sources: [{ id: 'escape', document: escape }] }),
    ).toThrow(/traversal/iu);

    const duplicate = sourceWithPath('/api/v4/account', 'get', {
      parameters: [
        { name: 'with', in: 'query', schema: { type: 'string' } },
        { name: 'with', in: 'query', schema: { type: 'string' } },
      ],
    });
    expect(() =>
      buildRegistry({ inventory, sources: [{ id: 'duplicate', document: duplicate }] }),
    ).toThrow(/duplicate OpenAPI parameter/iu);
  });

  it('regenerates byte-for-byte independently of source object key order', () => {
    const first = schemaSource() as Record<string, unknown>;
    const firstPaths = first['paths'] as Record<string, unknown>;
    const second = {
      ...first,
      paths: {
        '/api/v4/leads': firstPaths['/api/v4/leads'],
        '/api/v4/account': firstPaths['/api/v4/account'],
      },
    };
    const jsonA = generateRegistryJson({
      inventory,
      sources: [{ id: 'fixture', document: first }],
    });
    const jsonB = generateRegistryJson({
      inventory,
      sources: [{ id: 'fixture', document: second }],
    });
    expect(jsonA).toBe(jsonB);
  });

  it('regenerates byte-for-byte independently of source collection order', () => {
    const accountSource = sourceWithPath('/api/v4/account', 'get', {});
    const leadsSource = sourceWithPath('/api/v4/leads', 'post', {});
    const jsonA = generateRegistryJson({ inventory, sources: [accountSource, leadsSource] });
    const jsonB = generateRegistryJson({ inventory, sources: [leadsSource, accountSource] });
    expect(jsonA).toBe(jsonB);
  });

  it('validates generated registry output before runtime lookup', () => {
    expect(() => validateRegistry(generatedRegistry)).not.toThrow();
    expect(() =>
      validateRegistry({ ...generatedRegistry, schemaDialect: 'https://example.test' }),
    ).toThrow(/draft 2020-12/iu);
  });

  it('ships meaningful generated schema coverage for known operations', () => {
    const covered = Object.values(generatedRegistry.operations).filter(
      (operation) => operation.schemaSourceIds.length > 0,
    );
    expect(covered).toHaveLength(139);
    expect(generatedRegistry.sourceIds).toEqual(['hexlet-amocrm-openapi']);
    expect(generatedRegistry.sourceProvenance).toEqual([
      {
        id: 'hexlet-amocrm-openapi',
        path: 'specs/upstream/hexlet-openapi.yaml',
        revision: '5a24b11242c66c5b64e4a0d1c107a45ee9dfbab3',
        contentSha256: '38abf5ba8a9c79b5decb5d26a667e6b8a958cb6d1fb691632c0b20bf7f398d58',
      },
    ]);
    const account = generatedRegistry.operations[accountId];
    expect(account?.schemaSourceIds).toEqual(['hexlet-amocrm-openapi']);
    expect(account?.request.parameters.map((parameter) => parameter.name)).toContain('with');
    expect(account?.request.inputSchema).toMatchObject({
      type: 'object',
      properties: { with: { type: 'string' } },
    });
  });

  it('ships a generated inventory-backed registry with deterministic counts', () => {
    expect(Object.keys(generatedRegistry.operations)).toHaveLength(166);
    expect(generatedRegistry.families).toHaveLength(33);
    expect(generatedRegistry.schemaDialect).toBe('https://json-schema.org/draft/2020-12/schema');
  });
});
