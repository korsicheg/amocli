import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { describe, expect, it, vi } from 'vitest';
import { canonicalOperationId, errorResult, successResult } from '../../../src/contracts/index.js';
import {
  accountConfig,
  readOperationMetadata,
} from '../../contracts/fixtures/contracts.fixture.js';
import { executorError } from '../../../src/executor/errors.js';
import { createOperationExecutor } from '../../../src/executor/index.js';
import { createMcpServer } from '../../../src/mcp/server.js';
import { generatedRegistry } from '../../../src/registry/index.js';
import type { Registry, RegistryOperation } from '../../../src/registry/types.js';
import type { OperationMetadata } from '../../../src/contracts/index.js';

const readOperationId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'GET',
  path: '/api/v4/account',
});

const writeOperationId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'POST',
  path: '/api/v4/leads',
});

function testOperation(metadata: OperationMetadata): RegistryOperation {
  return {
    metadata,
    routing: {
      serviceOrigin: metadata.auth.serviceOrigin,
      credentialAudience: metadata.auth.credentialAudience,
    },
    dispatchable: true,
    request: {
      parameters: [],
      body: null,
      inputSchema: { type: 'object', properties: {}, required: [], additionalProperties: false },
    },
    response: null,
    schemaSourceIds: [],
  };
}

function testRegistry(operations: readonly RegistryOperation[]): Registry {
  return {
    schemaVersion: 1,
    schemaDialect: 'https://json-schema.org/draft/2020-12/schema',
    inventoryId: 'mcp-contract',
    generatedAt: '2026-09-11',
    sourceIds: [],
    sourceProvenance: [],
    overlayIds: [],
    operations: Object.fromEntries(
      operations.map((operation) => [operation.metadata.id, operation]),
    ),
    families: [],
  };
}

type ExecuteRequest = Record<string, unknown>;

type ExecutorHarness = {
  readonly execute: (request: unknown) => Promise<unknown>;
  readonly requests: ExecuteRequest[];
};

function createExecutorHarness(handler: (request: ExecuteRequest) => unknown): ExecutorHarness {
  const requests: ExecuteRequest[] = [];
  const execute = vi.fn((request: unknown): Promise<unknown> => {
    const parsed = request as ExecuteRequest;
    requests.push(parsed);
    return Promise.resolve(handler(parsed));
  });
  return { execute, requests };
}

function executorHarness(result: unknown): ExecutorHarness {
  return createExecutorHarness(() => result);
}

function handlerHarness(handler: (request: ExecuteRequest) => unknown): ExecutorHarness {
  return createExecutorHarness(handler);
}

function nestedValue(depth: number): Record<string, unknown> {
  let value: Record<string, unknown> = { leaf: true };
  for (let index = 0; index < depth; index += 1) value = { nested: value };
  return value;
}

function keyHeavyValue(): Record<string, unknown> {
  return Object.fromEntries(Array.from({ length: 129 }, (_, index) => [`key-${index}`, index]));
}

async function connectPair(executor: ExecutorHarness) {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const server = createMcpServer({ executor, registry: generatedRegistry });
  const client = new Client({ name: 'amocli-mcp-contract-client', version: '0.1.0' });
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  return { client, server };
}

function textContent(result: { content: readonly { type: string; text?: string }[] }): string {
  const item = result.content.find((candidate) => candidate.type === 'text');
  if (item?.text === undefined) throw new Error('MCP result did not contain text');
  return item.text;
}

async function closePair(client: Client, server: { close(): Promise<void> }): Promise<void> {
  await client.close();
  await server.close();
}

describe('MCP generic operation adapter', () => {
  it('uses the official client for initialize, tools/list, search, describe, and call', async () => {
    const executor = executorHarness(successResult(readOperationId, { id: 7 }));
    const { client, server } = await connectPair(executor);

    try {
      const listed = await client.listTools();
      expect(listed.tools.map((tool) => tool.name)).toEqual(
        expect.arrayContaining(['operations_search', 'operations_describe', 'operation_call']),
      );

      const searched = await client.callTool({
        name: 'operations_search',
        arguments: { query: 'account', limit: 2 },
      });
      const searchEnvelope = JSON.parse(textContent(searched)) as {
        outcome: string;
        value: { operations: readonly unknown[]; truncated: boolean };
      };
      expect(searchEnvelope.outcome).toBe('success');
      expect(searchEnvelope.value.operations.length).toBeLessThanOrEqual(2);
      expect(searchEnvelope.value.truncated).toBe(true);

      const described = await client.callTool({
        name: 'operations_describe',
        arguments: { operationId: readOperationId },
      });
      const describeEnvelope = JSON.parse(textContent(described)) as {
        outcome: string;
        value: { operation: { operationId: string } };
      };
      expect(describeEnvelope).toMatchObject({
        outcome: 'success',
        value: { operation: { operationId: readOperationId } },
      });

      const called = await client.callTool({
        name: 'operation_call',
        arguments: { operationId: readOperationId, arguments: {} },
      });
      expect(JSON.parse(textContent(called))).toMatchObject({
        outcome: 'success',
        operationId: readOperationId,
        value: { id: 7 },
      });
      expect(executor.requests[0]).toMatchObject({ operationId: readOperationId, arguments: {} });
      expect(executor.requests[0]?.['signal']).toBeInstanceOf(AbortSignal);
    } finally {
      await closePair(client, server);
    }
  });

  it('rejects invalid generic input before executor dispatch', async () => {
    const executor = executorHarness(successResult(readOperationId, { id: 7 }));
    const { client, server } = await connectPair(executor);

    try {
      const result = await client.callTool({
        name: 'operation_call',
        arguments: { operationId: 'not-an-operation-id', arguments: {} },
      });
      expect(result.isError).toBe(true);
      expect(executor.execute).not.toHaveBeenCalled();
    } finally {
      await closePair(client, server);
    }
  });

  it('bounds operation arguments before executor dispatch', async () => {
    const executor = executorHarness(successResult(readOperationId, { id: 7 }));
    const { client, server } = await connectPair(executor);
    const cyclic: Record<string, unknown> = {};
    cyclic['self'] = cyclic;
    const polluted = JSON.parse('{"constructor":{"polluted":true}}') as Record<string, unknown>;
    const invalidArguments: readonly Record<string, unknown>[] = [
      { value: 'x'.repeat(8193) },
      nestedValue(9),
      keyHeavyValue(),
      polluted,
      cyclic,
      { value: BigInt(1) },
    ];

    try {
      for (const argumentsValue of invalidArguments) {
        const result = await client.callTool({
          name: 'operation_call',
          arguments: { operationId: readOperationId, arguments: argumentsValue },
        });
        expect(result.isError).toBe(true);
      }
      expect(executor.execute).not.toHaveBeenCalled();
    } finally {
      await closePair(client, server);
    }
  });

  it('does not reach transport when the real executor denies a write', async () => {
    const writeMetadata: OperationMetadata = {
      ...readOperationMetadata,
      id: writeOperationId,
      method: 'POST',
      path: '/api/v4/leads',
      implementation: 'implemented',
      risk: {
        ...readOperationMetadata.risk,
        effect: 'create-or-action',
        externalEffect: 'internal-crm-change',
        confirmation: 'never',
      },
    };
    let transportCalls = 0;
    const executor = createOperationExecutor({
      account: accountConfig,
      registry: testRegistry([testOperation(writeMetadata)]),
      mutationFieldExtractors: { [writeOperationId]: () => ['/@action'] },
      transport: {
        request: () => {
          transportCalls += 1;
          return Promise.reject(new Error('unexpected transport dispatch'));
        },
      },
    });
    const { client, server } = await connectPair({
      execute: executor.execute.bind(executor),
      requests: [],
    });

    try {
      const result = await client.callTool({
        name: 'operation_call',
        arguments: { operationId: writeOperationId, arguments: {} },
      });
      expect(result.isError).toBe(true);
      expect(JSON.parse(textContent(result))).toMatchObject({
        outcome: 'error',
        operationId: writeOperationId,
        error: { code: 'POLICY_DENIED' },
      });
      expect(transportCalls).toBe(0);
    } finally {
      await closePair(client, server);
    }
  });

  it('maps malformed executor output to a bounded normalized error', async () => {
    const executor = executorHarness({ outcome: 'success', value: { secret: 'must-not-escape' } });
    const { client, server } = await connectPair(executor);

    try {
      const result = await client.callTool({
        name: 'operation_call',
        arguments: { operationId: readOperationId, arguments: {} },
      });
      expect(result.isError).toBe(true);
      expect(JSON.parse(textContent(result))).toMatchObject({
        version: 1,
        operationId: readOperationId,
        outcome: 'error',
        error: { code: 'UPSTREAM_FAILURE', details: { reason: 'executor-result-invalid' } },
      });
      expect(textContent(result)).not.toContain('must-not-escape');
    } finally {
      await closePair(client, server);
    }
  });

  it('maps cyclic executor output to a sanitized internal error', async () => {
    const cyclic: Record<string, unknown> = {};
    cyclic['self'] = cyclic;
    const executor = handlerHarness(() => ({
      version: 1,
      operationId: readOperationId,
      outcome: 'success',
      value: cyclic,
    }));
    const { client, server } = await connectPair(executor);

    try {
      const result = await client.callTool({
        name: 'operation_call',
        arguments: { operationId: readOperationId, arguments: {} },
      });
      expect(result.isError).toBe(true);
      expect(JSON.parse(textContent(result))).toMatchObject({
        outcome: 'error',
        operationId: readOperationId,
        error: { code: 'UPSTREAM_FAILURE', details: { reason: 'executor-result-invalid' } },
      });
      expect(textContent(result)).not.toContain('self');
    } finally {
      await closePair(client, server);
    }
  });

  it('passes MCP cancellation to the injected executor', async () => {
    let observedSignal: AbortSignal | undefined;
    let resolveExecution: ((value: unknown) => void) | undefined;
    const executor = handlerHarness((request: ExecuteRequest) => {
      observedSignal = request['signal'] as AbortSignal;
      return new Promise((resolve) => {
        resolveExecution = resolve;
        observedSignal?.addEventListener(
          'abort',
          () =>
            resolve(
              errorResult(
                readOperationId,
                executorError('TIMEOUT', 'safe', undefined, 'cancelled'),
              ),
            ),
          { once: true },
        );
      });
    });
    const { client, server } = await connectPair(executor);
    const controller = new AbortController();

    try {
      let cancellationError: unknown;
      const request = client
        .callTool(
          {
            name: 'operation_call',
            arguments: { operationId: readOperationId, arguments: {} },
          },
          { signal: controller.signal },
        )
        .catch((error: unknown) => {
          cancellationError = error;
          return undefined;
        });
      await vi.waitFor(() => expect(observedSignal).toBeDefined());
      controller.abort();
      await vi.waitFor(() => expect(observedSignal?.aborted).toBe(true));
      resolveExecution?.(errorResult(readOperationId, executorError('TIMEOUT', 'safe')));
      await request;
      expect(cancellationError).toBeDefined();
      expect(observedSignal?.aborted).toBe(true);
    } finally {
      await closePair(client, server);
    }
  });
});
