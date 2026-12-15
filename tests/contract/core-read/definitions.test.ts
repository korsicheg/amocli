import { describe, expect, it } from 'vitest';
import { createSingleAccountConfig } from '../../../src/account/index.js';
import { generatedRegistry } from '../../../src/registry/generated/registry.js';
import { operationIdentityFromId } from '../../../src/contracts/operation.js';
import {
  compileCoreReadRequest,
  composeCoreReadRegistry,
  coreReadArgumentSchemas,
  coreReadOperationDefinitions,
  coreReadResponseValidators,
  createCoreReadWorkflowHandlers,
  type CoreReadOperationDefinition,
} from '../../../src/operations/core-read/index.js';
import { createOperationExecutor, type ExecutorTransport } from '../../../src/executor/index.js';
import { validateOperationInput } from '../../../src/registry/build.js';
import { validateRegistry } from '../../../src/registry/validate.js';

const definitions = Object.values(coreReadOperationDefinitions);
const composed = composeCoreReadRegistry(generatedRegistry);

function definition(path: string): CoreReadOperationDefinition {
  const item = definitions.find((candidate) => operationIdentityFromId(candidate.id).path === path);
  if (item === undefined) throw new Error(`missing definition ${path}`);
  return item;
}

describe('core read operation definitions', () => {
  it('exports all inventory-aligned initial reads as canonical keyed definitions', () => {
    expect(definitions).toHaveLength(11);
    expect(Object.keys(coreReadArgumentSchemas)).toHaveLength(11);
    expect(Object.keys(coreReadResponseValidators)).toHaveLength(11);
    expect(new Set(definitions.map((item) => item.id)).size).toBe(11);
    expect(definitions.every((item) => item.id.includes('"GET"'))).toBe(true);
    expect(() => validateRegistry(composed)).not.toThrow();
  });

  it('composes exact generated records and marks them implemented and wire-tested', () => {
    for (const item of definitions) {
      const operation = composed.operations[item.id];
      expect(operation?.metadata.id).toBe(item.id);
      expect(operation?.metadata.implementation).toBe('custom-workflow');
      expect(operation?.metadata.verification).toBe('wire-tested');
      expect(operation?.request.inputSchema).toBe(item.request.inputSchema);
      expect(operation?.response?.schema).toBe(item.response.schema);
    }
  });

  it('validates operation-specific IDs and pagination arguments', () => {
    const leadGet = definition('/api/v4/leads/{id}');
    const leadList = definition('/api/v4/leads');
    expect(validateOperationInput(composed, leadGet.id, { id: 42 }).success).toBe(true);
    expect(validateOperationInput(composed, leadGet.id, { id: 0 }).success).toBe(false);
    expect(validateOperationInput(composed, leadGet.id, { id: -1 }).success).toBe(false);
    expect(validateOperationInput(composed, leadGet.id, { id: 1.5 }).success).toBe(false);
    expect(validateOperationInput(composed, leadList.id, { limit: 251, page: 1 }).success).toBe(
      false,
    );
    expect(validateOperationInput(composed, leadList.id, { limit: 50, page: 2 }).success).toBe(
      true,
    );
  });

  it('compiles deep-object filtering and scalar path/query arguments deterministically', () => {
    const leadList = definition('/api/v4/leads');
    const compiled = compileCoreReadRequest(
      leadList.id,
      {
        filter: { id: 123, responsible_user_id: [4, 5] },
        limit: 50,
        order: { id: 'desc' },
        page: 2,
        query: 'Acme',
        with: 'contacts',
      },
      '12345',
      new AbortController().signal,
    );
    expect(compiled).toMatchObject({ method: 'GET', path: '/api/v4/leads', effect: 'read' });
    expect(compiled.query).toBeInstanceOf(URLSearchParams);
    if (!(compiled.query instanceof URLSearchParams)) throw new Error('compiled query is missing');
    expect(compiled.query.toString()).toBe(
      'filter%5Bid%5D=123&filter%5Bresponsible_user_id%5D=4&filter%5Bresponsible_user_id%5D=5&limit=50&order%5Bid%5D=desc&page=2&query=Acme&with=contacts',
    );
    const leadGet = definition('/api/v4/leads/{id}');
    const leadGetRequest = compileCoreReadRequest(
      leadGet.id,
      { id: 101, with: 'contacts' },
      '12345',
      new AbortController().signal,
    );
    expect(leadGetRequest.path).toBe('/api/v4/leads/101');
    expect(leadGetRequest.query).toBeInstanceOf(URLSearchParams);
    if (!(leadGetRequest.query instanceof URLSearchParams)) {
      throw new Error('lead get query is missing');
    }
    expect(leadGetRequest.query.toString()).toBe('with=contacts');
  });

  it('uses minimal validators that preserve null and absence and allow additive fields', () => {
    const leadList = definition('/api/v4/leads');
    const validator = coreReadResponseValidators[leadList.id];
    expect(validator).toBeDefined();
    if (validator === undefined) throw new Error('lead list validator is missing');
    expect(
      validator({
        _embedded: {
          leads: [{ id: 101, name: null, additive_field: 'fixture-only' }],
          extra_collection: [],
        },
        _links: { self: { href: '/api/v4/leads' } },
        extra: true,
      }).success,
    ).toBe(true);
    expect(validator({ _embedded: { leads: [{}] } }).success).toBe(true);
    expect(validator({ _embedded: { leads: [{ id: '101' }] } }).success).toBe(false);
  });

  it('fails closed without a custom workflow handler and never reaches transport', async () => {
    const leadList = definition('/api/v4/leads');
    const account = createSingleAccountConfig({ accountId: '12345', subdomain: 'example' });
    let dispatches = 0;
    const transport: ExecutorTransport = {
      request: () => {
        dispatches += 1;
        return Promise.reject(new Error('transport must not be called'));
      },
    };
    const executor = createOperationExecutor({
      account,
      registry: composed,
      transport,
      now: () => 0,
      createCorrelationId: () => 'core-read-no-handler',
    });
    const result = await executor.execute({ operationId: leadList.id, arguments: {} });
    expect(result).toMatchObject({
      outcome: 'error',
      error: { code: 'FEATURE_UNAVAILABLE' },
    });
    expect(dispatches).toBe(0);
  });

  it('creates handlers keyed by the same canonical operation IDs', () => {
    const handlers = createCoreReadWorkflowHandlers({
      request: () => Promise.reject(new Error('not dispatched')),
    });
    expect(Object.keys(handlers).sort()).toEqual(definitions.map((item) => item.id).sort());
  });
});
