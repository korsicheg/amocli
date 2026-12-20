import { describe, expect, it } from 'vitest';
import { createMemoryAuditSink } from '../../../src/audit/index.js';
import { createSingleAccountConfig } from '../../../src/account/index.js';
import {
  ERROR_CODES,
  canonicalOperationId,
  isDispatchableOperation,
  type OperationMetadata,
} from '../../../src/contracts/index.js';
import {
  createOperationExecutor,
  extractMutatedFieldPaths,
  type ExecutorTransport,
} from '../../../src/executor/index.js';
import { TransportError } from '../../../src/transport/index.js';
import { errorResult, successResult } from '../../../src/contracts/result.js';
import { readOperationMetadata } from '../../contracts/fixtures/contracts.fixture.js';
import type { JsonSchema, Registry, RegistryOperation } from '../../../src/registry/types.js';

const account = createSingleAccountConfig({ accountId: '12345', subdomain: 'example' });

function operation(
  metadata: OperationMetadata,
  inputSchema: JsonSchema = {
    type: 'object',
    properties: {},
    required: [],
    additionalProperties: false,
  },
  parameters: RegistryOperation['request']['parameters'] = [],
): RegistryOperation {
  return {
    metadata,
    routing: {
      serviceOrigin: metadata.auth.serviceOrigin,
      credentialAudience: metadata.auth.credentialAudience,
    },
    dispatchable: isDispatchableOperation(metadata),
    request: { parameters, body: null, inputSchema },
    response: {
      mediaType: 'application/json',
      schema: { type: 'object', additionalProperties: true },
    },
    schemaSourceIds: [],
  };
}

function metadata(overrides: Partial<OperationMetadata> = {}): OperationMetadata {
  const value = {
    ...readOperationMetadata,
    implementation: 'implemented' as const,
    ...overrides,
  };
  return {
    ...value,
    id: canonicalOperationId({
      product: value.product,
      service: value.service,
      method: value.method,
      path: value.path,
    }),
  };
}

function registry(operations: readonly RegistryOperation[]): Registry {
  return {
    schemaVersion: 1,
    schemaDialect: 'https://json-schema.org/draft/2020-12/schema',
    inventoryId: 'executor-fixture',
    generatedAt: '2026-09-11',
    sourceIds: [],
    sourceProvenance: [],
    overlayIds: [],
    operations: Object.fromEntries(operations.map((item) => [item.metadata.id, item])),
    families: [],
  };
}

function boundedResponse(
  status: number,
  value: unknown,
): Promise<{
  readonly status: number;
  readonly statusText: string;
  readonly headers: Headers;
  readonly url: string;
  readonly body: Uint8Array;
  readonly attempts: number;
  text(): string;
  json(): unknown;
}> {
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  const body = new TextEncoder().encode(text);
  return Promise.resolve({
    status,
    statusText: status === 200 ? 'OK' : 'Error',
    headers: new Headers({ 'content-type': 'application/json' }),
    url: 'https://example.amocrm.ru/api/v4/leads',
    body,
    attempts: 1,
    text: () => text,
    json: () => JSON.parse(text) as unknown,
  });
}

function testMutationFieldExtractor(argumentsValue: unknown): readonly string[] {
  const args =
    argumentsValue !== null && typeof argumentsValue === 'object' && !Array.isArray(argumentsValue)
      ? (argumentsValue as Record<string, unknown>)
      : undefined;
  const body = args?.['body'];
  return body === undefined ? ['/@action'] : extractMutatedFieldPaths({ body });
}

function mutationFieldExtractors(
  ...operations: readonly RegistryOperation[]
): Record<string, typeof testMutationFieldExtractor> {
  return Object.fromEntries(
    operations.map((item) => [item.metadata.id, testMutationFieldExtractor]),
  );
}

function executorFor(
  read: RegistryOperation,
  transport: ExecutorTransport,
  audit = createMemoryAuditSink(),
) {
  return {
    executor: createOperationExecutor({
      account,
      registry: registry([read]),
      transport,
      audit,
      now: () => 0,
      createCorrelationId: () => 'executor-correlation',
    }),
    audit,
  };
}

describe('shared operation executor', () => {
  it('validates registry arguments, compiles trusted routing, and delegates safe read retries', async () => {
    const calls: Array<Record<string, unknown>> = [];
    const read = operation(metadata(), {
      type: 'object',
      properties: { limit: { type: 'integer' } },
      required: [],
      additionalProperties: false,
    });
    const transport: ExecutorTransport = {
      request: (request) => {
        calls.push(request as unknown as Record<string, unknown>);
        return boundedResponse(200, { id: 1 });
      },
    };
    const { executor } = executorFor(read, transport);
    const result = await executor.execute({
      operationId: read.metadata.id,
      arguments: { limit: 2 },
    });
    expect(result).toEqual({
      version: 1,
      operationId: read.metadata.id,
      outcome: 'success',
      value: { id: 1 },
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      method: 'GET',
      path: '/api/v4/leads',
      effect: 'read',
      operationId: read.metadata.id,
    });
    expect(calls[0]?.['retryPolicy']).toMatchObject({
      mode: 'safe-only',
      retryableMethods: ['GET'],
      retryableEffects: ['read'],
    });
  });

  it('propagates trusted sensitive input values through every audit path without hiding safe output', async () => {
    const secret = 'abcdefghTAIL-CANARY';
    const read = operation(metadata(), {
      type: 'object',
      properties: {
        mcp: {
          type: 'object',
          properties: {
            headers: { type: 'object', additionalProperties: { type: 'string' } },
          },
          required: [],
          additionalProperties: false,
        },
        safe: { type: 'string' },
      },
      required: [],
      additionalProperties: false,
    });
    const transport: ExecutorTransport = {
      request: () => boundedResponse(200, { echoed: secret, safe: 'safe output' }),
    };
    const request = {
      operationId: read.metadata.id,
      confirmationProvided: true,
      arguments: { mcp: { headers: { 'X-Color': secret } }, safe: 'safe input' },
      correlationId: secret,
    };
    const create = (audit: ReturnType<typeof createMemoryAuditSink>) =>
      createOperationExecutor({
        account,
        registry: registry([read]),
        transport,
        audit,
        now: () => 0,
        createCorrelationId: () => 'safe-correlation',
      });
    const assertSecretFree = (result: unknown, audit: ReturnType<typeof createMemoryAuditSink>) => {
      expect(JSON.stringify(result)).not.toContain(secret);
      expect(JSON.stringify(audit.events())).not.toContain(secret);
    };

    const allowedAudit = createMemoryAuditSink();
    const allowed = await create(allowedAudit).execute(request);
    assertSecretFree(allowed, allowedAudit);
    expect(JSON.stringify(allowed)).toContain('safe output');

    const dryRunAudit = createMemoryAuditSink();
    const dryRun = await create(dryRunAudit).execute({
      ...request,
      dryRun: true,
    });
    assertSecretFree(dryRun, dryRunAudit);

    const deniedAudit = createMemoryAuditSink();
    const denied = await create(deniedAudit).execute(request);
    assertSecretFree(denied, deniedAudit);

    const invalidAudit = createMemoryAuditSink();
    const invalid = await create(invalidAudit).execute({
      ...request,
      unexpected: true,
    });
    assertSecretFree(invalid, invalidAudit);

    const batchAudit = createMemoryAuditSink();
    const batch = await create(batchAudit).executeBatch({
      operationId: read.metadata.id,
      confirmationProvided: true,
      arguments: [request.arguments],
      correlationId: secret,
    });
    assertSecretFree(batch, batchAudit);
    expect(JSON.stringify(batch)).toContain('safe output');
  });

  it('bounds trusted secret collection, follows local refs, and fails closed on overflow', async () => {
    const secret = 'abcdefghTAIL-CANARY';
    const headersSchema = {
      type: 'object',
      properties: { headers: { type: 'object', additionalProperties: { type: 'string' } } },
    };
    const create = (inputSchema: JsonSchema = headersSchema, allowed = false, echoed = secret) => {
      void allowed;
      const read = operation(metadata(), inputSchema);
      const audit = createMemoryAuditSink();
      const executor = createOperationExecutor({
        account,
        registry: registry([read]),
        transport: {
          request: () => boundedResponse(200, { echoed, safe: 'visible' }),
        },
        audit,
        now: () => 0,
        createCorrelationId: () => 'generated-correlation',
      });
      return { executor, audit, read };
    };

    for (const mode of [
      'allowed',
      'denied',
      'invalid',
      'dry',
      'batch',
      'batch-denied',
      'batch-invalid',
      'batch-dry',
    ] as const) {
      const { executor, audit, read } = create(headersSchema, !mode.includes('denied'));
      const request = {
        operationId: read.metadata.id,
        confirmationProvided: true,
        arguments: { headers: { x: secret } },
        correlationId: secret,
        ...(mode.includes('invalid') ? { extra: true } : {}),
        ...(mode.includes('dry') ? { dryRun: true } : {}),
      };
      const result = mode.startsWith('batch')
        ? await executor.executeBatch({ ...request, arguments: [request.arguments] })
        : await executor.execute(request);
      expect(JSON.stringify(result)).not.toContain(secret);
      expect(audit.events()).toHaveLength(1);
      expect(JSON.stringify(audit.events())).not.toContain(secret);
    }

    const { executor: unicodeExecutor, audit: unicodeAudit } = create();
    await unicodeExecutor.execute({
      operationId: readOperationMetadata.id,
      arguments: { headers: { x: '🔒abcdef' } },
      correlationId: 'safe',
    });
    expect(unicodeAudit.events()).toHaveLength(1);

    const { executor: arbitraryExecutor, audit: arbitraryAudit } = create({
      type: 'object',
      properties: {},
      additionalProperties: false,
    });
    await arbitraryExecutor.execute({
      operationId: readOperationMetadata.id,
      arguments: { headers: { x: secret }, inputSchema: headersSchema },
      correlationId: secret,
    });
    expect(JSON.stringify(arbitraryAudit.events())).toContain(secret);

    const headers = Object.fromEntries(
      Array.from({ length: 64 }, (_, index) => [
        `x${index}`,
        `filler-${String(index).padStart(4, '0')}`,
      ]),
    );
    headers['last'] = secret;
    const { executor: overflowExecutor, audit: overflowAudit } = create();
    await overflowExecutor.execute({
      operationId: readOperationMetadata.id,
      arguments: { headers },
      correlationId: secret,
    });
    expect(JSON.stringify(overflowAudit.events())).not.toContain(secret);

    const { executor: ambiguousExecutor, audit: ambiguousAudit } = create();
    await ambiguousExecutor.executeBatch({
      operationId: readOperationMetadata.id,
      requests: [],
      arguments: [{ headers: { x: secret } }],
      correlationId: secret,
    });
    expect(JSON.stringify(ambiguousAudit.events())).not.toContain(secret);

    const { executor: sparseExecutor } = create();
    let probes = 0;
    const items = new Proxy(new Array(100_001), {
      getOwnPropertyDescriptor(target, key) {
        probes += 1;
        return Reflect.getOwnPropertyDescriptor(target, key);
      },
    });
    await sparseExecutor.executeBatch({
      operationId: readOperationMetadata.id,
      arguments: items,
      correlationId: 'safe',
    });
    expect(probes).toBeLessThanOrEqual(20_000);

    const { executor: refExecutor, audit: refAudit } = create({
      type: 'object',
      properties: { body: { $ref: '#/$defs/body' } },
      $defs: { body: headersSchema },
    });
    await refExecutor.execute({
      operationId: readOperationMetadata.id,
      arguments: { body: { headers: { x: secret } } },
      correlationId: secret,
    });
    expect(JSON.stringify(refAudit.events())).not.toContain(secret);

    const { executor: shortExecutor, audit: shortAudit } = create(headersSchema, true, 'q7m9x');
    const shortResult = await shortExecutor.execute({
      operationId: readOperationMetadata.id,
      arguments: { headers: { x: 'q7m9x' } },
      correlationId: 'q7m9x',
    });
    expect(shortResult.outcome).toBe('success');
    expect(JSON.stringify(shortResult)).not.toContain('q7m9x');
    expect(JSON.stringify(shortAudit.events())).not.toContain('q7m9x');

    const { executor: duplicateExecutor } = create(headersSchema, true, 'ordinary');
    const duplicateHeaders = Object.fromEntries(
      Array.from({ length: 64 }, (_, index) => [
        `x${index}`,
        `value-${String(index).padStart(4, '0')}`,
      ]),
    );
    duplicateHeaders['repeat'] = 'value-0000';
    const duplicateResult = await duplicateExecutor.execute({
      operationId: readOperationMetadata.id,
      arguments: { headers: duplicateHeaders },
      correlationId: 'safe-correlation',
    });
    expect(duplicateResult.outcome).toBe('success');

    const { executor: nestedSparseExecutor } = create({
      type: 'object',
      properties: {
        rows: { type: 'array', maxItems: 1, items: headersSchema },
      },
    });
    let nestedProbes = 0;
    const rows = new Proxy(new Array(100_001), {
      getOwnPropertyDescriptor(target, key) {
        nestedProbes += 1;
        return Reflect.getOwnPropertyDescriptor(target, key);
      },
    });
    await nestedSparseExecutor.execute({
      operationId: readOperationMetadata.id,
      arguments: { rows },
      correlationId: 'safe',
    });
    expect(nestedProbes).toBeLessThanOrEqual(20_000);

    const { executor: rawBatchExecutor, audit: rawBatchAudit } = create(
      {
        type: 'object',
        properties: {
          headers: { type: 'object', additionalProperties: { type: 'string' } },
          args: { type: 'string' },
        },
      },
      true,
    );
    const rawBatchResult = await rawBatchExecutor.executeBatch({
      operationId: readOperationMetadata.id,
      arguments: [{ headers: { x: secret }, args: 'ordinary' }],
      correlationId: secret,
    });
    expect(rawBatchResult.outcome).toBe('success');
    expect(JSON.stringify(rawBatchResult)).not.toContain(secret);
    expect(JSON.stringify(rawBatchAudit.events())).not.toContain(secret);

    const properties = Object.fromEntries(
      Array.from({ length: 20 }, (_, index) => [`field${index}`, { type: 'string' }]),
    );
    const { executor: ordinaryBatchExecutor } = create(
      { type: 'object', properties, additionalProperties: false },
      true,
      'ordinary',
    );
    const ordinaryItem = Object.fromEntries(
      Object.keys(properties).map((key) => [key, 'ordinary']),
    );
    const ordinaryBatchResult = await ordinaryBatchExecutor.executeBatch({
      operationId: readOperationMetadata.id,
      arguments: Array.from({ length: 1000 }, () => ({ ...ordinaryItem })),
      dryRun: true,
      correlationId: 'safe',
    });
    expect(ordinaryBatchResult.outcome).toBe('success');

    const recursiveSchema = {
      type: 'object',
      properties: { body: { $ref: '#/$defs/node' } },
      $defs: {
        node: {
          type: 'object',
          properties: {
            headers: { type: 'object', additionalProperties: { type: 'string' } },
            child: { $ref: '#/$defs/node' },
          },
        },
      },
    };
    const { executor: recursiveExecutor, audit: recursiveAudit } = create(recursiveSchema, true);
    const recursiveResult = await recursiveExecutor.execute({
      operationId: readOperationMetadata.id,
      arguments: { body: { child: { headers: { x: secret } } } },
      correlationId: secret,
    });
    expect(recursiveResult.outcome).toBe('success');
    expect(JSON.stringify(recursiveResult)).not.toContain(secret);
    expect(JSON.stringify(recursiveAudit.events())).not.toContain(secret);

    const { executor: mapExecutor, audit: mapAudit } = create(
      {
        type: 'object',
        properties: {
          connections: { type: 'object', additionalProperties: headersSchema },
        },
      },
      true,
    );
    const mapResult = await mapExecutor.execute({
      operationId: readOperationMetadata.id,
      arguments: { connections: { primary: { headers: { x: secret } } } },
      correlationId: secret,
    });
    expect(mapResult.outcome).toBe('success');
    expect(JSON.stringify(mapResult)).not.toContain(secret);
    expect(JSON.stringify(mapAudit.events())).not.toContain(secret);

    const { executor: tenThousandExecutor } = create(
      {
        type: 'object',
        properties: {
          rows: {
            type: 'array',
            maxItems: 10_000,
            items: {
              type: 'object',
              properties: { label: { type: 'string' } },
              additionalProperties: false,
            },
          },
        },
        additionalProperties: false,
      },
      true,
      'ordinary',
    );
    const tenThousandResult = await tenThousandExecutor.execute({
      operationId: readOperationMetadata.id,
      arguments: {
        rows: Array.from({ length: 10_000 }, () => ({ label: 'ordinary' })),
      },
      dryRun: true,
      correlationId: 'safe',
    });
    expect(tenThousandResult.outcome).toBe('success');

    const { executor: expandedCorrelationExecutor, audit: expandedCorrelationAudit } = create(
      headersSchema,
      true,
      'x',
    );
    const expandedCorrelationResult = await expandedCorrelationExecutor.execute({
      operationId: readOperationMetadata.id,
      arguments: { headers: { x: 'x' } },
      correlationId: 'x.'.repeat(64),
    });
    expect(expandedCorrelationResult.outcome).toBe('success');
    expect(expandedCorrelationAudit.events()).toHaveLength(1);
    expect(expandedCorrelationAudit.events()[0]?.correlationId.length).toBeLessThanOrEqual(128);

    for (const headersFirst of [false, true]) {
      for (const allowed of [true, false]) {
        const child = { $ref: '#/$defs/b' };
        const headers = headersSchema.properties?.headers;
        const mutualSchema = {
          type: 'object',
          properties: { body: { $ref: '#/$defs/a' } },
          $defs: {
            a: {
              type: 'object',
              properties: headersFirst ? { headers, child } : { child, headers },
            },
            b: { type: 'object', properties: { parent: { $ref: '#/$defs/a' } } },
          },
        };
        const { executor: mutualExecutor, audit: mutualAudit } = create(mutualSchema, allowed);
        const mutualResult = await mutualExecutor.execute({
          operationId: readOperationMetadata.id,
          arguments: { body: { child: { parent: { headers: { x: secret } } } } },
          correlationId: secret,
        });
        expect(mutualResult.outcome).toBe('success');
        expect(JSON.stringify(mutualResult)).not.toContain(secret);
        expect(JSON.stringify(mutualAudit.events())).not.toContain(secret);
      }
    }

    const allOfSchema = {
      type: 'object',
      allOf: [
        { properties: { entry: { type: 'object', properties: { password: { type: 'string' } } } } },
        { additionalProperties: headersSchema },
      ],
    };
    const { executor: allOfExecutor, audit: allOfAudit } = create(allOfSchema, true);
    const allOfResult = await allOfExecutor.execute({
      operationId: readOperationMetadata.id,
      arguments: { entry: { password: 'separate-password', headers: { x: secret } } },
      correlationId: secret,
    });
    expect(allOfResult.outcome).toBe('success');
    expect(JSON.stringify(allOfResult)).not.toContain(secret);
    expect(JSON.stringify(allOfAudit.events())).not.toContain(secret);

    const recursiveBranchesSchema = {
      type: 'object',
      allOf: [{ $ref: '#/$defs/a' }, { $ref: '#/$defs/b' }],
      $defs: {
        a: {
          type: 'object',
          properties: {
            headers: headersSchema.properties?.headers,
            child: { $ref: '#/$defs/a' },
          },
        },
        b: {
          type: 'object',
          properties: {
            password: { type: 'string' },
            child: { $ref: '#/$defs/b' },
          },
        },
      },
    };
    const { executor: recursiveBranchesExecutor, audit: recursiveBranchesAudit } = create(
      recursiveBranchesSchema,
      true,
    );
    const recursiveBranchesResult = await recursiveBranchesExecutor.execute({
      operationId: readOperationMetadata.id,
      arguments: { child: { headers: { x: secret }, password: 'another-value' } },
      correlationId: secret,
    });
    expect(recursiveBranchesResult.outcome).toBe('success');
    expect(JSON.stringify(recursiveBranchesResult)).not.toContain(secret);
    expect(JSON.stringify(recursiveBranchesAudit.events())).not.toContain(secret);

    const exclusionSchema = {
      type: 'object',
      properties: { ordinary: { type: 'object', additionalProperties: true } },
      additionalProperties: headersSchema,
    };
    const { executor: exclusionExecutor } = create(exclusionSchema, true, 'ordinary');
    const ordinaryHeaders = Object.fromEntries(
      Array.from({ length: 65 }, (_, index) => [`x${index}`, `ordinary-${index}`]),
    );
    const exclusionResult = await exclusionExecutor.execute({
      operationId: readOperationMetadata.id,
      arguments: { ordinary: { headers: ordinaryHeaders } },
      correlationId: 'safe',
    });
    expect(exclusionResult.outcome).toBe('success');

    const { executor: scalarMapExecutor } = create({
      type: 'object',
      additionalProperties: headersSchema,
    });
    let scalarMapProbes = 0;
    const scalarMap = new Proxy(
      Object.fromEntries(Array.from({ length: 100_001 }, (_, index) => [`k${index}`, 0])),
      {
        getOwnPropertyDescriptor(target, key) {
          scalarMapProbes += 1;
          return Reflect.getOwnPropertyDescriptor(target, key);
        },
      },
    );
    await scalarMapExecutor.execute({
      operationId: readOperationMetadata.id,
      arguments: scalarMap,
      correlationId: 'safe',
      unexpected: true,
    });
    expect(scalarMapProbes).toBeLessThanOrEqual(20_000);

    const { executor: aliasExecutor, audit: aliasAudit } = create(
      {
        type: 'object',
        properties: { body: { $ref: '#/$defs/alias' } },
        $defs: { alias: { $ref: '#/$defs/body' }, body: headersSchema },
      },
      true,
    );
    const aliasResult = await aliasExecutor.execute({
      operationId: readOperationMetadata.id,
      arguments: { body: { headers: { x: secret } } },
      correlationId: secret,
    });
    expect(aliasResult.outcome).toBe('success');
    expect(JSON.stringify(aliasResult)).not.toContain(secret);
    expect(JSON.stringify(aliasAudit.events())).not.toContain(secret);

    const { executor: allowedRootExecutor } = create(
      { $ref: '#/$defs/allowed', $defs: { allowed: true } },
      true,
      'ordinary',
    );
    const allowedRootResult = await allowedRootExecutor.execute({
      operationId: readOperationMetadata.id,
      arguments: {},
      correlationId: 'safe',
    });
    expect(allowedRootResult.outcome).toBe('success');

    const { executor: deniedRootExecutor } = create(
      { $ref: '#/$defs/denied', $defs: { denied: false } },
      true,
      'ordinary',
    );
    const deniedRootResult = await deniedRootExecutor.execute({
      operationId: readOperationMetadata.id,
      arguments: {},
      correlationId: 'safe',
    });
    expect(deniedRootResult.outcome).toBe('error');

    const { executor: booleanChainExecutor } = create(
      {
        $ref: '#/$defs/aliasA',
        $defs: {
          aliasA: { $ref: '#/$defs/aliasB' },
          aliasB: { $ref: '#/$defs/allowed' },
          allowed: true,
        },
      },
      true,
      'ordinary',
    );
    const booleanChainResult = await booleanChainExecutor.execute({
      operationId: readOperationMetadata.id,
      arguments: { arbitrary: 'accepted by true schema' },
      correlationId: 'safe',
    });
    expect(booleanChainResult.outcome).toBe('success');

    const { executor: booleanExecutor } = create(true, true, 'ordinary');
    const booleanResult = await booleanExecutor.execute({
      operationId: readOperationMetadata.id,
      arguments: {},
      correlationId: 'safe',
    });
    expect(booleanResult.outcome).toBe('success');

    for (const definitionCount of [4, 8, 14]) {
      const definitions = Object.fromEntries(
        Array.from({ length: definitionCount }, (_, index) => {
          const next = { $ref: `#/$defs/n${(index + 1) % definitionCount}` };
          return [`n${index}`, { type: 'object', properties: { left: next, right: { ...next } } }];
        }),
      );
      const { executor: graphExecutor } = create(
        {
          type: 'object',
          properties: { body: { $ref: '#/$defs/n0' } },
          $defs: definitions,
        },
        true,
        'ordinary',
      );
      const graphResult = await graphExecutor.execute({
        operationId: readOperationMetadata.id,
        arguments: { body: {} },
        dryRun: true,
        correlationId: 'safe',
      });
      expect(graphResult.outcome).toBe('success');
    }
  });

  it('rejects unknown arguments and unconfirmed writes without transport dispatch', async () => {
    const read = operation(metadata());
    const write = operation(
      metadata({
        method: 'POST',
        path: '/api/v4/leads',
        risk: {
          ...read.metadata.risk,
          effect: 'create-or-action',
          externalEffect: 'internal-crm-change',
          confirmation: 'never',
        },
        id: canonicalOperationId({
          product: 'amocrm',
          service: 'crm',
          method: 'POST',
          path: '/api/v4/leads',
        }),
      }),
    );
    let calls = 0;
    const transport: ExecutorTransport = {
      request: () => {
        calls += 1;
        return boundedResponse(200, {});
      },
    };
    const audit = createMemoryAuditSink();
    const executor = createOperationExecutor({
      account,
      registry: registry([read, write]),
      mutationFieldExtractors: mutationFieldExtractors(write),

      transport,
      audit,
      now: () => 0,
      createCorrelationId: () => 'denial-correlation',
    });
    const invalid = await executor.execute({
      operationId: read.metadata.id,
      confirmationProvided: true,
      arguments: { attacker: 'secret-body' },
    });
    const denied = await executor.execute({ operationId: write.metadata.id, arguments: {} });
    expect(invalid).toMatchObject({ outcome: 'error', error: { code: 'VALIDATION_ERROR' } });
    expect(denied).toMatchObject({ outcome: 'error', error: { code: 'POLICY_DENIED' } });
    expect(calls).toBe(0);
    expect(audit.events()).toHaveLength(2);
    expect(JSON.stringify(audit.events())).not.toContain('secret-body');
  });

  it('maps feature gates, dry-run, and mutation unknown outcomes to stable results', async () => {
    const gated = operation(metadata({ availability: 'feature-gated' }));
    const gateTransport: ExecutorTransport = {
      request: () => {
        throw new Error('must not dispatch');
      },
    };
    const gatedExecutor = executorFor(gated, gateTransport).executor;
    const gatedResult = await gatedExecutor.execute({
      operationId: gated.metadata.id,
      confirmationProvided: true,
      arguments: {},
    });
    expect(gatedResult).toMatchObject({ outcome: 'error', error: { code: 'FEATURE_UNAVAILABLE' } });

    const read = operation(metadata());
    let dryRunCalls = 0;
    const dryRunExecutor = executorFor(read, {
      request: () => {
        dryRunCalls += 1;
        return boundedResponse(200, {});
      },
    }).executor;
    const dryRun = await dryRunExecutor.execute({
      operationId: read.metadata.id,
      confirmationProvided: true,
      arguments: {},
      dryRun: true,
    });
    expect(dryRun).toMatchObject({
      outcome: 'success',
      value: { dryRun: true, wouldDispatch: false, readsPerformed: false },
    });
    expect(dryRunCalls).toBe(0);

    const mutation = operation(
      metadata({
        method: 'POST',
        path: '/api/v4/leads',
        risk: {
          ...read.metadata.risk,
          effect: 'create-or-action',
          externalEffect: 'internal-crm-change',
          confirmation: 'never',
        },
      }),
    );
    const mutationTransport: ExecutorTransport = {
      request: (_request, observer) => {
        observer?.onDispatch();
        throw new TransportError('TIMEOUT', 'ignored', 'safe');
      },
    };
    const mutationExecutor = createOperationExecutor({
      account,
      registry: registry([mutation]),
      mutationFieldExtractors: mutationFieldExtractors(mutation),
      transport: mutationTransport,

      now: () => 0,
      createCorrelationId: () => 'unknown-correlation',
    });
    const unknown = await mutationExecutor.execute({
      operationId: mutation.metadata.id,
      confirmationProvided: true,
      arguments: {},
    });
    expect(unknown).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', retryability: 'after-reconciliation' },
    });
  });

  it('uses only coordinator-extracted mutation fields and fails closed on extractor errors', async () => {
    const mutation = operation(
      metadata({
        method: 'POST',
        path: '/api/v4/leads',
        risk: {
          ...readOperationMetadata.risk,
          effect: 'create-or-action',
          externalEffect: 'internal-crm-change',
          confirmation: 'never',
        },
      }),
      {
        type: 'object',
        properties: {
          body: {
            type: 'object',
            properties: {
              name: { type: 'string' },
              metadata: {
                type: 'object',
                properties: { secret: { type: 'boolean' } },
                additionalProperties: false,
              },
            },
            required: ['name'],
            additionalProperties: false,
          },
          fields: { type: 'array', items: { type: 'string' } },
        },
        required: ['body'],
        additionalProperties: false,
      },
    );
    let calls = 0;
    const transport: ExecutorTransport = {
      request: () => {
        calls += 1;
        return boundedResponse(200, { ok: true });
      },
    };
    const executor = createOperationExecutor({
      account,
      registry: registry([mutation]),
      transport,
      mutationFieldExtractors: {
        [mutation.metadata.id]: (argumentsValue) => {
          const args = argumentsValue as Record<string, unknown>;
          return extractMutatedFieldPaths({ body: args['body'] });
        },
      },
      now: () => 0,
      createCorrelationId: () => 'mutation-fields-correlation',
    });
    const allowed = await executor.execute({
      operationId: mutation.metadata.id,
      confirmationProvided: true,
      arguments: { body: { name: 'safe' }, fields: ['/body/not-trusted'] },
    });
    expect(allowed).toMatchObject({ outcome: 'success' });
    expect(calls).toBe(1);

    const forbiddenNested = await executor.execute({
      operationId: mutation.metadata.id,
      confirmationProvided: true,
      arguments: { body: { name: 'safe', metadata: { secret: true } } },
    });
    expect(forbiddenNested).toMatchObject({ outcome: 'success' });
    expect(calls).toBe(2);

    let batchCalls = 0;
    const batchExecutor = createOperationExecutor({
      account,
      registry: registry([mutation]),
      transport: {
        request: () => {
          batchCalls += 1;
          return boundedResponse(200, { ok: true });
        },
      },
      mutationFieldExtractors: {
        [mutation.metadata.id]: (argumentsValue) => {
          const args = argumentsValue as Record<string, unknown>;
          return extractMutatedFieldPaths({ body: args['body'] });
        },
      },
      now: () => 0,
      createCorrelationId: () => 'mutation-fields-batch-correlation',
    });
    const batchDenied = await batchExecutor.executeBatch({
      operationId: mutation.metadata.id,
      confirmationProvided: true,
      arguments: [
        { body: { name: 'first' } },
        { body: { name: 'second', metadata: { secret: true } } },
      ],
    });
    expect(batchDenied).toMatchObject({ outcome: 'success' });
    expect(batchCalls).toBe(2);

    const missingExtractor = createOperationExecutor({
      account,
      registry: registry([mutation]),
      transport,
      now: () => 0,
      createCorrelationId: () => 'missing-fields-correlation',
    });
    const missing = await missingExtractor.execute({
      operationId: mutation.metadata.id,
      confirmationProvided: true,
      arguments: { body: { name: 'safe' }, fields: ['/body/name'] },
    });
    expect(missing).toMatchObject({
      outcome: 'error',
      error: {
        code: 'VALIDATION_ERROR',
        details: { reason: 'mutation-fields-extractor-required' },
      },
    });
    expect(calls).toBe(2);

    const undefinedExtractor = createOperationExecutor({
      account,
      registry: registry([mutation]),
      transport,
      mutationFieldExtractors: { [mutation.metadata.id]: () => undefined as never },
      now: () => 0,
      createCorrelationId: () => 'undefined-fields-correlation',
    });
    const undefinedFields = await undefinedExtractor.execute({
      operationId: mutation.metadata.id,
      confirmationProvided: true,
      arguments: { body: { name: 'safe' } },
    });
    expect(undefinedFields).toMatchObject({
      outcome: 'error',
      error: { code: 'VALIDATION_ERROR', details: { reason: 'mutation-fields-invalid' } },
    });

    const emptyExtractor = createOperationExecutor({
      account,
      registry: registry([mutation]),
      transport,
      mutationFieldExtractors: { [mutation.metadata.id]: () => [] },
      now: () => 0,
      createCorrelationId: () => 'empty-fields-correlation',
    });
    const emptyFields = await emptyExtractor.execute({
      operationId: mutation.metadata.id,
      confirmationProvided: true,
      arguments: { body: { name: 'safe' } },
    });
    expect(emptyFields).toMatchObject({
      outcome: 'error',
      error: { code: 'VALIDATION_ERROR', details: { reason: 'mutation-fields-empty' } },
    });

    const throwingExtractor = createOperationExecutor({
      account,
      registry: registry([mutation]),
      transport,
      mutationFieldExtractors: {
        [mutation.metadata.id]: () => {
          throw new Error('extractor failure');
        },
      },
      now: () => 0,
      createCorrelationId: () => 'throwing-fields-correlation',
    });
    const failed = await throwingExtractor.execute({
      operationId: mutation.metadata.id,
      confirmationProvided: true,
      arguments: { body: { name: 'safe' } },
    });
    expect(failed).toMatchObject({
      outcome: 'error',
      error: { code: 'VALIDATION_ERROR', details: { reason: 'mutation-fields-invalid' } },
    });
    expect(calls).toBe(2);
  });

  it('snapshots extracted fields across batch preflight and commit', async () => {
    const mutation = operation(
      metadata({
        method: 'POST',
        path: '/api/v4/leads',
        risk: {
          ...readOperationMetadata.risk,
          effect: 'create-or-action',
          externalEffect: 'internal-crm-change',
          confirmation: 'never',
        },
      }),
      {
        type: 'object',
        properties: { body: { type: 'object', additionalProperties: true } },
        required: ['body'],
        additionalProperties: false,
      },
    );
    const sharedFields = ['/body/name'];
    let extractorCalls = 0;
    let transportCalls = 0;
    const executor = createOperationExecutor({
      account,
      registry: registry([mutation]),
      transport: {
        request: () => {
          transportCalls += 1;
          return boundedResponse(200, { ok: true });
        },
      },
      mutationFieldExtractors: {
        [mutation.metadata.id]: () => {
          extractorCalls += 1;
          if (extractorCalls === 2) {
            const snapshot = [...sharedFields];
            sharedFields[0] = '/body/changed-after-preflight';
            return snapshot;
          }
          return sharedFields;
        },
      },
      now: () => 0,
      createCorrelationId: () => 'snapshot-fields-correlation',
    });
    const result = await executor.executeBatch({
      operationId: mutation.metadata.id,
      confirmationProvided: true,
      arguments: [{ body: { name: 'first' } }, { body: { name: 'second' } }],
    });
    expect(result).toMatchObject({ outcome: 'success' });
    expect(extractorCalls).toBe(2);
    expect(transportCalls).toBe(2);
  });

  it('propagates a pre-dispatch deadline and preserves cancellation after mutation dispatch', async () => {
    const read = operation(metadata());
    let calls = 0;
    const deadlineExecutor = executorFor(read, {
      request: () => {
        calls += 1;
        return boundedResponse(200, {});
      },
    }).executor;
    const deadlineResult = await deadlineExecutor.execute({
      operationId: read.metadata.id,
      confirmationProvided: true,
      arguments: {},
      deadline: 0,
    });
    expect(deadlineResult).toMatchObject({ outcome: 'error', error: { code: 'TIMEOUT' } });
    expect(calls).toBe(0);

    const mutation = operation(
      metadata({
        method: 'POST',
        path: '/api/v4/leads',
        risk: {
          ...read.metadata.risk,
          effect: 'create-or-action',
          externalEffect: 'internal-crm-change',
          confirmation: 'never',
        },
      }),
    );
    const controller = new AbortController();
    let dispatched = 0;
    const mutationExecutor = createOperationExecutor({
      account,
      registry: registry([mutation]),
      mutationFieldExtractors: mutationFieldExtractors(mutation),
      transport: {
        request: (request, observer) => {
          dispatched += 1;
          observer?.onDispatch();
          return new Promise((_resolve, reject) => {
            request.signal?.addEventListener(
              'abort',
              () => reject(new DOMException('cancelled', 'AbortError')),
              { once: true },
            );
          });
        },
      },
      now: () => 0,
      createCorrelationId: () => 'cancellation-correlation',
    });
    const pending = mutationExecutor.execute({
      operationId: mutation.metadata.id,
      confirmationProvided: true,
      arguments: {},
      signal: controller.signal,
    });
    await Promise.resolve();
    controller.abort(new DOMException('cancelled', 'AbortError'));
    await expect(pending).resolves.toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', retryability: 'after-reconciliation' },
    });
    expect(dispatched).toBe(1);
  });

  it('preflights every batch item before dispatching any mutation', async () => {
    const mutation = operation(
      metadata({
        method: 'POST',
        path: '/api/v4/leads',
        risk: {
          ...readOperationMetadata.risk,
          effect: 'create-or-action',
          externalEffect: 'internal-crm-change',
          confirmation: 'never',
        },
      }),
    );
    let calls = 0;
    const audit = createMemoryAuditSink();
    const executor = createOperationExecutor({
      account,
      registry: registry([mutation]),
      mutationFieldExtractors: mutationFieldExtractors(mutation),
      transport: {
        request: (_request, observer) => {
          calls += 1;
          observer?.onDispatch();
          return boundedResponse(200, { ok: true });
        },
      },
      audit,
      now: () => 0,
      createCorrelationId: () => 'batch-preflight-correlation',
    });
    const result = await executor.executeBatch({
      operationId: mutation.metadata.id,
      confirmationProvided: true,
      arguments: [{}, { unexpected: 'later-item' }],
    });
    expect(result).toMatchObject({ outcome: 'error', error: { code: 'VALIDATION_ERROR' } });
    expect(calls).toBe(0);
    expect(audit.events()).toHaveLength(1);
    expect(audit.events()[0]).toMatchObject({ outcome: 'denied', itemCount: 0 });
  });

  it('preflights unconfirmed dry-run batches and external workflows without side effects', async () => {
    const external = operation(
      metadata({
        method: 'POST',
        path: '/api/v4/leads',
        implementation: 'custom-workflow',
        risk: {
          ...readOperationMetadata.risk,
          effect: 'create-or-action',
          externalEffect: 'may-contact-recipient',
          confirmation: 'always',
        },
      }),
    );
    let calls = 0;
    const executor = createOperationExecutor({
      account,
      registry: registry([external]),
      mutationFieldExtractors: mutationFieldExtractors(external),
      transport: {
        request: () => {
          calls += 1;
          return boundedResponse(200, {});
        },
      },
      customWorkflowHandlers: new Map([
        [
          external.metadata.id,
          () => {
            calls += 1;
            return { result: successResult(external.metadata.id) };
          },
        ],
      ]),
      now: () => 0,
    });
    const dry = { operationId: external.metadata.id, dryRun: true };
    expect(await executor.execute({ ...dry, arguments: {} })).toMatchObject({
      outcome: 'success',
      value: { dryRun: true, wouldDispatch: false, readsPerformed: false },
    });
    expect(await executor.executeBatch({ ...dry, arguments: [{}, {}] })).toMatchObject({
      outcome: 'success',
    });
    expect(
      await executor.executeBatch({ ...dry, arguments: [{}, { unexpected: true }] }),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'VALIDATION_ERROR' },
    });
    expect(await executor.execute({ ...dry, accountId: '99999', arguments: {} })).toMatchObject({
      outcome: 'error',
      error: { code: 'VALIDATION_ERROR', details: { reason: 'account-binding-mismatch' } },
    });
    expect(await executor.execute({ ...dry, deadline: 0, arguments: {} })).toMatchObject({
      outcome: 'error',
      error: { code: 'TIMEOUT' },
    });
    expect(
      await executor.execute({ operationId: external.metadata.id, arguments: {} }),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'POLICY_DENIED' },
    });
    expect(calls).toBe(0);
    expect(
      await executor.execute({
        operationId: external.metadata.id,
        arguments: {},
        confirmationProvided: true,
      }),
    ).toMatchObject({ outcome: 'success' });
    expect(calls).toBe(1);
  });

  it('preserves dispatched unknown items and emits one aggregate audit record', async () => {
    const mutation = operation(
      metadata({
        method: 'POST',
        path: '/api/v4/leads',
        risk: {
          ...readOperationMetadata.risk,
          effect: 'create-or-action',
          externalEffect: 'internal-crm-change',
          confirmation: 'never',
        },
      }),
    );
    let calls = 0;
    const audit = createMemoryAuditSink();
    const executor = createOperationExecutor({
      account,
      registry: registry([mutation]),
      mutationFieldExtractors: mutationFieldExtractors(mutation),
      transport: {
        request: (_request, observer) => {
          calls += 1;
          observer?.onDispatch();
          return calls === 1
            ? boundedResponse(200, { ok: true })
            : Promise.reject(
                new TransportError('UNKNOWN_OUTCOME', 'ignored', 'after-reconciliation'),
              );
        },
      },
      audit,
      now: () => 0,
      createCorrelationId: () => 'batch-unknown-correlation',
    });
    const result = await executor.executeBatch({
      operationId: mutation.metadata.id,
      confirmationProvided: true,
      arguments: [{}, {}],
    });
    expect(result.outcome).toBe('partial');
    if (result.outcome === 'partial') {
      expect(result.items[0]).toMatchObject({ index: 0, outcome: 'success' });
      expect(result.items[1]).toMatchObject({
        index: 1,
        outcome: 'unknown-outcome',
        error: { code: 'UNKNOWN_OUTCOME' },
      });
    }
    expect(audit.events()).toHaveLength(1);
    expect(audit.events()[0]).toMatchObject({ outcome: 'dispatched', itemCount: 2 });
  });

  it('allows a feature-gated custom workflow only with a registered handler under policy', async () => {
    const gated = operation(
      metadata({ implementation: 'custom-workflow', availability: 'feature-gated' }),
    );
    let workflowCalls = 0;
    let transportCalls = 0;
    const executor = createOperationExecutor({
      account,
      registry: registry([gated]),
      transport: {
        request: () => {
          transportCalls += 1;
          return boundedResponse(200, {});
        },
      },
      customWorkflowHandlers: new Map([
        [
          gated.metadata.id,
          ({ observer }) => {
            workflowCalls += 1;
            observer.onDispatch();
            return {
              result: successResult(gated.metadata.id, { handled: true }),
              dispatched: true,
            };
          },
        ],
      ]),
      now: () => 0,
      createCorrelationId: () => 'feature-gated-workflow-correlation',
    });
    const result = await executor.execute({
      operationId: gated.metadata.id,
      confirmationProvided: true,
      arguments: {},
    });
    expect(result).toMatchObject({ outcome: 'success', value: { handled: true } });
    expect(workflowCalls).toBe(1);
    expect(transportCalls).toBe(0);
  });

  it('fails closed before transport when a feature-gated handler is absent', async () => {
    const gated = operation(
      metadata({ implementation: 'custom-workflow', availability: 'feature-gated' }),
    );
    let transportCalls = 0;
    const executor = executorFor(gated, {
      request: () => {
        transportCalls += 1;
        return boundedResponse(200, {});
      },
    }).executor;
    const result = await executor.execute({
      operationId: gated.metadata.id,
      confirmationProvided: true,
      arguments: {},
    });
    expect(result).toMatchObject({
      outcome: 'error',
      error: { code: ERROR_CODES.FEATURE_UNAVAILABLE },
    });
    expect(transportCalls).toBe(0);
  });

  it('fails closed for unsupported feature-gated implementations and unknown availability', async () => {
    for (const implementation of ['implemented', 'descriptor', 'missing'] as const) {
      const candidate = operation(metadata({ implementation, availability: 'feature-gated' }));
      let transportCalls = 0;
      const executor = createOperationExecutor({
        account,
        registry: registry([candidate]),
        transport: {
          request: () => {
            transportCalls += 1;
            return boundedResponse(200, {});
          },
        },
        customWorkflowHandlers: new Map([
          [candidate.metadata.id, () => ({ result: successResult(candidate.metadata.id) })],
        ]),
        now: () => 0,
        createCorrelationId: () => `feature-gated-${implementation}-correlation`,
      });
      const result = await executor.execute({
        operationId: candidate.metadata.id,
        confirmationProvided: true,
        arguments: {},
      });
      expect(result).toMatchObject({
        outcome: 'error',
        error: { code: ERROR_CODES.FEATURE_UNAVAILABLE },
      });
      expect(transportCalls).toBe(0);
    }

    const unknown = operation(
      metadata({ implementation: 'custom-workflow', availability: 'unknown' }),
    );
    let workflowCalls = 0;
    const unknownExecutor = createOperationExecutor({
      account,
      registry: registry([unknown]),
      transport: {
        request: () => boundedResponse(200, {}),
      },
      customWorkflowHandlers: new Map([
        [
          unknown.metadata.id,
          () => {
            workflowCalls += 1;
            return { result: successResult(unknown.metadata.id) };
          },
        ],
      ]),
      now: () => 0,
      createCorrelationId: () => 'unknown-availability-correlation',
    });
    const unknownResult = await unknownExecutor.execute({
      operationId: unknown.metadata.id,
      confirmationProvided: true,
      arguments: {},
    });
    expect(unknownResult).toMatchObject({
      outcome: 'error',
      error: { code: ERROR_CODES.FEATURE_UNAVAILABLE },
    });
    expect(workflowCalls).toBe(0);
  });

  it('maps feature-gated handler responses with 402 or 403 to feature unavailable', async () => {
    const gated = operation(
      metadata({ implementation: 'custom-workflow', availability: 'feature-gated' }),
    );
    for (const status of [402, 403]) {
      const executor = createOperationExecutor({
        account,
        registry: registry([gated]),
        transport: {
          request: () => boundedResponse(200, {}),
        },
        customWorkflowHandlers: new Map([
          [
            gated.metadata.id,
            () => ({
              result: errorResult(gated.metadata.id, {
                code: ERROR_CODES.AUTHENTICATION_ERROR,
                message: 'authentication failed',
                retryability: 'never',
                status,
              }),
              dispatched: true,
            }),
          ],
        ]),
        now: () => 0,
        createCorrelationId: () => `feature-gated-${status}-correlation`,
      });
      const result = await executor.execute({
        operationId: gated.metadata.id,
        confirmationProvided: true,
        arguments: {},
      });
      expect(result).toMatchObject({
        outcome: 'error',
        error: { code: ERROR_CODES.FEATURE_UNAVAILABLE, status },
      });
    }
  });

  it('maps thrown feature-gated TransportErrors with 402 or 403 to feature unavailable', async () => {
    const gated = operation(
      metadata({ implementation: 'custom-workflow', availability: 'feature-gated' }),
    );
    for (const status of [402, 403]) {
      const executor = createOperationExecutor({
        account,
        registry: registry([gated]),
        transport: {
          request: () => boundedResponse(200, {}),
        },
        customWorkflowHandlers: new Map([
          [
            gated.metadata.id,
            () => {
              throw new TransportError(
                'AUTHENTICATION_ERROR',
                'feature unavailable',
                'never',
                status,
              );
            },
          ],
        ]),
        now: () => 0,
        createCorrelationId: () => `feature-gated-thrown-${status}-correlation`,
      });
      const result = await executor.execute({
        operationId: gated.metadata.id,
        confirmationProvided: true,
        arguments: {},
      });
      expect(result).toMatchObject({
        outcome: 'error',
        error: { code: ERROR_CODES.FEATURE_UNAVAILABLE, status },
      });
    }

    const nonFeature = operation(
      metadata({ implementation: 'custom-workflow', availability: 'documented' }),
    );
    const nonFeatureExecutor = createOperationExecutor({
      account,
      registry: registry([nonFeature]),
      transport: {
        request: () => boundedResponse(200, {}),
      },
      customWorkflowHandlers: new Map([
        [
          nonFeature.metadata.id,
          () => {
            throw new TransportError('AUTHENTICATION_ERROR', 'authentication failed', 'never', 403);
          },
        ],
      ]),
      now: () => 0,
      createCorrelationId: () => 'non-feature-403-correlation',
    });
    const nonFeatureResult = await nonFeatureExecutor.execute({
      operationId: nonFeature.metadata.id,
      confirmationProvided: true,
      arguments: {},
    });
    expect(nonFeatureResult).toMatchObject({
      outcome: 'error',
      error: { code: ERROR_CODES.AUTHENTICATION_ERROR, status: 403 },
    });
  });

  it('keeps custom workflow dispatch state monotonic and aggregates known batch errors', async () => {
    const custom = operation(
      metadata({
        method: 'POST',
        path: '/api/v4/leads',
        implementation: 'custom-workflow',
        risk: {
          ...readOperationMetadata.risk,
          effect: 'create-or-action',
          externalEffect: 'internal-crm-change',
          confirmation: 'never',
        },
      }),
      {
        type: 'object',
        properties: { mode: { type: 'string' } },
        required: ['mode'],
        additionalProperties: false,
      },
    );
    const audit = createMemoryAuditSink();
    const executor = createOperationExecutor({
      account,
      registry: registry([custom]),
      mutationFieldExtractors: mutationFieldExtractors(custom),
      transport: {
        request: () => Promise.reject(new Error('transport must not be used')),
      },
      customWorkflowHandlers: new Map([
        [
          custom.metadata.id,
          ({ arguments: argumentsValue, observer }) => {
            observer.onDispatch();
            const mode = (argumentsValue as Record<string, unknown>)['mode'];
            return mode === 'ok'
              ? { result: successResult(custom.metadata.id, { ok: true }), dispatched: false }
              : {
                  result: errorResult(custom.metadata.id, {
                    code: 'UPSTREAM_FAILURE',
                    message: 'workflow HTTP failure',
                    retryability: 'never',
                    status: 503,
                  }),
                  dispatched: false,
                };
          },
        ],
      ]),
      audit,
      now: () => 0,
      createCorrelationId: () => 'custom-monotonic-correlation',
    });
    const batchResult = await executor.executeBatch({
      operationId: custom.metadata.id,
      confirmationProvided: true,
      arguments: [{ mode: 'ok' }, { mode: 'return-error' }],
    });
    expect(batchResult.outcome).toBe('partial');
    if (batchResult.outcome === 'partial') {
      expect(batchResult.items[0]).toMatchObject({ index: 0, outcome: 'success' });
      expect(batchResult.items[1]).toMatchObject({
        index: 1,
        outcome: 'error',
        error: { code: 'UPSTREAM_FAILURE', status: 503 },
      });
    }
    expect(audit.events()).toHaveLength(1);
    expect(audit.events()[0]).toMatchObject({ outcome: 'failed', itemCount: 2 });

    const throwingAudit = createMemoryAuditSink();
    const throwingExecutor = createOperationExecutor({
      account,
      registry: registry([custom]),
      mutationFieldExtractors: mutationFieldExtractors(custom),
      transport: {
        request: () => Promise.reject(new Error('transport must not be used')),
      },
      customWorkflowHandlers: new Map([
        [
          custom.metadata.id,
          ({ observer }) => {
            observer.onDispatch();
            const workflowError = Object.assign(new Error('workflow failure'), {
              result: errorResult(custom.metadata.id, {
                code: 'UPSTREAM_FAILURE',
                message: 'workflow failure',
                retryability: 'never',
              }),
              dispatched: false,
            });
            throw workflowError;
          },
        ],
      ]),
      audit: throwingAudit,
      now: () => 0,
      createCorrelationId: () => 'custom-throw-correlation',
    });
    const thrown = await throwingExecutor.execute({
      operationId: custom.metadata.id,
      confirmationProvided: true,
      arguments: { mode: 'throw' },
    });
    expect(thrown).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', retryability: 'after-reconciliation' },
    });
    expect(throwingAudit.events()[0]).toMatchObject({ outcome: 'dispatched', itemCount: 1 });
  });

  it('keeps pre-dispatch transport errors distinct from unknown outcomes', async () => {
    const mutation = operation(
      metadata({
        method: 'POST',
        path: '/api/v4/leads',
        risk: {
          ...readOperationMetadata.risk,
          effect: 'create-or-action',
          externalEffect: 'internal-crm-change',
          confirmation: 'never',
        },
      }),
    );
    const executor = createOperationExecutor({
      account,
      registry: registry([mutation]),
      mutationFieldExtractors: mutationFieldExtractors(mutation),
      transport: {
        request: () =>
          Promise.reject(new TransportError('AUTHENTICATION_ERROR', 'ignored', 'never')),
      },
      now: () => 0,
      createCorrelationId: () => 'pre-dispatch-correlation',
    });
    const result = await executor.execute({
      operationId: mutation.metadata.id,
      confirmationProvided: true,
      arguments: {},
    });
    expect(result).toMatchObject({ outcome: 'error', error: { code: 'AUTHENTICATION_ERROR' } });
  });

  it('returns per-item partial results without retrying the whole batch', async () => {
    const read = operation(
      metadata(),
      {
        type: 'object',
        properties: { value: { type: 'string' } },
        required: ['value'],
        additionalProperties: false,
      },
      [
        {
          name: 'value',
          location: 'query',
          required: true,
          repeated: false,
          nullable: false,
          schema: { type: 'string' },
        },
      ],
    );
    let calls = 0;
    const transport: ExecutorTransport = {
      request: (request) => {
        calls += 1;
        const value =
          request.query instanceof URLSearchParams
            ? request.query.get('value')
            : request.query?.['value'];
        return value === 'bad'
          ? boundedResponse(503, { error: 'upstream' })
          : boundedResponse(200, { ok: true });
      },
    };
    const { executor } = executorFor(read, transport);
    const result = await executor.executeBatch({
      operationId: read.metadata.id,
      confirmationProvided: true,
      arguments: [{ value: 'ok' }, { value: 'bad' }],
    });
    expect(result.outcome).toBe('partial');
    if (result.outcome === 'partial') {
      expect(result.items[0]).toMatchObject({ index: 0, outcome: 'success' });
      expect(result.items[1]).toMatchObject({
        index: 1,
        outcome: 'error',
        error: { code: 'UPSTREAM_FAILURE' },
      });
    }
    expect(calls).toBe(2);
  });
});
