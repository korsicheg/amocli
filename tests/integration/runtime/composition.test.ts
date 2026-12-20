import { createServer, type IncomingMessage } from 'node:http';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { afterEach, describe, expect, it } from 'vitest';
import { runCli } from '../../../src/cli/index.js';
import {
  ACCOUNT_BASE_URL_ENV,
  ACCOUNT_ID_ENV,
  ACCOUNT_SUBDOMAIN_ENV,
  ACCOUNT_TOKEN_ENV,
  canonicalOperationId,
  ERROR_CODES,
  validateOperationInput,
} from '../../../src/index.js';
import {
  entityNotesPinId,
  entityNotesUnpinId,
} from '../../../src/operations/activity/notes/pin-actions/index.js';
import {
  INTEGRATED_DISPATCHABLE_OPERATION_IDS,
  INTEGRATED_OPERATION_IDS,
} from '../../../src/operations/index.js';
import { createDefaultMcpDependencies, createMcpServer } from '../../../src/mcp/index.js';
import {
  createRuntimeFactory,
  createRuntime,
  type Runtime,
  type RuntimeFactory,
} from '../../../src/runtime/index.js';
import type { FetchImplementation } from '../../../src/transport/index.js';

const readOperationId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'GET',
  path: '/api/v4/account',
});
const secret = 'runtime-parity-secret-123456789';
const environment = {
  [ACCOUNT_ID_ENV]: '12345',
  [ACCOUNT_SUBDOMAIN_ENV]: 'example',
  [ACCOUNT_TOKEN_ENV]: secret,
};
const temporaryDirectories: string[] = [];

async function temporaryStateDirectory(): Promise<string> {
  await mkdir(join(process.cwd(), 'test-output'), { recursive: true });
  const directory = await mkdtemp(join(process.cwd(), 'test-output', 't11-runtime-'));
  temporaryDirectories.push(directory);
  return directory;
}

async function closeServer(server: ReturnType<typeof createServer>): Promise<void> {
  server.close();
  await once(server, 'close');
}

type WireRequest = {
  readonly method: string;
  readonly url: string;
  readonly authorization: string | undefined;
  readonly accept: string | undefined;
  readonly body: string;
};

function captureRequest(request: IncomingMessage): Promise<WireRequest> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => {
      resolve({
        method: request.method ?? '',
        url: request.url ?? '',
        authorization: request.headers.authorization,
        accept: request.headers.accept,
        body: Buffer.concat(chunks).toString('utf8'),
      });
    });
    request.on('error', reject);
  });
}

function startLoopback(captures: WireRequest[]): Promise<{
  readonly server: ReturnType<typeof createServer>;
  readonly port: number;
}> {
  return new Promise((resolve) => {
    const server = createServer((request, response) => {
      void captureRequest(request).then((captured) => {
        captures.push(captured);
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ id: 7 }));
      });
    });
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (address === null || typeof address === 'string') throw new Error('loopback bind failed');
      resolve({ server, port: address.port });
    });
  });
}

function textContent(result: { content: readonly { type: string; text?: string }[] }): string {
  const item = result.content.find((candidate) => candidate.type === 'text');
  if (item?.text === undefined) throw new Error('MCP result did not contain text');
  return item.text;
}

function comparableExecutorRequest(value: unknown): unknown {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return value;
  const copy = { ...(value as Record<string, unknown>) };
  delete copy['signal'];
  if (copy['dryRun'] === false) delete copy['dryRun'];
  return copy;
}

function nextTurn(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

async function connectMcp(dependencies: ReturnType<typeof createDefaultMcpDependencies>) {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const server = createMcpServer(dependencies);
  const client = new Client({ name: 'amocli-runtime-parity-client', version: '0.1.0' });
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  return { client, server };
}

afterEach(async () => {
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

describe('coordinator-owned runtime composition', () => {
  it('previews CLI and MCP writes without confirmation, credential reads or dispatch', async () => {
    const stateDirectory = await temporaryStateDirectory();
    let tokenReads = 0;
    let dispatches = 0;
    const runtimeEnvironment = {
      [ACCOUNT_ID_ENV]: '12345',
      [ACCOUNT_SUBDOMAIN_ENV]: 'example',
      get [ACCOUNT_TOKEN_ENV]() {
        tokenReads += 1;
        return 'synthetic-token';
      },
    };
    const runtimeFactory = createRuntimeFactory({
      environment: runtimeEnvironment,
      stateDirectory,
      fetch: () => {
        dispatches += 1;
        return Promise.resolve(new Response('{}', { status: 200 }));
      },
    });
    const operationId = canonicalOperationId({
      product: 'amocrm',
      service: 'crm',
      method: 'POST',
      path: '/api/v4/leads',
    });
    const args = { body: [{ name: 'Synthetic deal' }] };
    const cli = await runCli(['leads', 'create', '--name', 'Synthetic deal', '--dry-run'], {
      runtimeFactory,
    });
    expect(cli.exitCode).toBe(0);
    expect(JSON.parse(cli.stdout!)).toMatchObject({
      outcome: 'success',
      value: { dryRun: true, wouldDispatch: false, readsPerformed: false },
    });
    const { client, server } = await connectMcp(createDefaultMcpDependencies({ runtimeFactory }));
    try {
      const preview = await client.callTool({
        name: 'operation_call',
        arguments: { operationId, arguments: args, dryRun: true },
      });
      expect(preview.structuredContent).toMatchObject({
        outcome: 'success',
        value: { dryRun: true, wouldDispatch: false, readsPerformed: false },
      });
      const denied = await client.callTool({
        name: 'operation_call',
        arguments: { operationId, arguments: args },
      });
      expect(denied.structuredContent).toMatchObject({
        outcome: 'error',
        error: { code: 'POLICY_DENIED', details: { reason: 'confirmation-required' } },
      });
      const invalid = await client.callTool({
        name: 'operation_call',
        arguments: { operationId, arguments: { body: 'invalid' }, dryRun: true },
      });
      expect(invalid.structuredContent).toMatchObject({
        outcome: 'error',
        error: { code: 'VALIDATION_ERROR' },
      });
      expect(
        (await runCli(['leads', 'create', '--name', 'Synthetic deal'], { runtimeFactory }))
          .exitCode,
      ).toBe(1);
      expect(tokenReads).toBe(0);
      expect(dispatches).toBe(0);
      await client.callTool({
        name: 'operation_call',
        arguments: { operationId, arguments: args, confirmationProvided: true },
      });
      expect(tokenReads).toBeGreaterThan(0);
      expect(dispatches).toBe(1);
    } finally {
      await client.close();
      await server.close();
    }
  });

  it('does not use the removed access-token environment alias', async () => {
    const stateDirectory = await temporaryStateDirectory();
    await expect(
      createRuntime({
        environment: {
          [ACCOUNT_ID_ENV]: '12345',
          [ACCOUNT_SUBDOMAIN_ENV]: 'example',
          AMOCRM_ACCESS_TOKEN: 'synthetic-removed-token',
        },
        stateDirectory,
      }),
    ).rejects.toThrow('AMOCRM_TOKEN or AMOCRM_TOKEN_FILE is required');
    const runtime = await createRuntime({
      environment: { ...environment, AMOCRM_ACCESS_TOKEN: 'synthetic-removed-token' },
      stateDirectory,
    });
    expect(runtime.accountSetup.credentialProvider.describe().name).toBe('environment');
    expect(
      (await runtime.accountSetup.credentialProvider.getCredential({ audience: 'crm-service' }))
        ?.secret,
    ).toBe(secret);
  });

  it('gives CLI and MCP the same core-read result and loopback wire request', async () => {
    const captures: WireRequest[] = [];
    const loopback = await startLoopback(captures);
    const fetchImplementation: FetchImplementation = async (input, init) => {
      const target = new URL(input);
      return fetch(`http://127.0.0.1:${loopback.port}${target.pathname}${target.search}`, init);
    };
    const stateDirectory = await temporaryStateDirectory();
    const cliRequests: unknown[] = [];
    const mcpRequests: unknown[] = [];
    const cliRuntimes: Runtime[] = [];
    const mcpRuntimes: Runtime[] = [];
    const cliRuntimeFactory = createRuntimeFactory({
      environment,
      fetch: fetchImplementation,
      stateDirectory,
      createCorrelationId: () => 'runtime-parity-correlation',
      onExecuteRequest: (request) => cliRequests.push(request),
      onRuntimeCreated: (runtime) => cliRuntimes.push(runtime),
    });
    const mcpRuntimeOptions = {
      environment,
      fetch: fetchImplementation,
      stateDirectory,
      createCorrelationId: () => 'runtime-parity-correlation',
      onExecuteRequest: (request: unknown) => mcpRequests.push(request),
      onRuntimeCreated: (runtime: Runtime) => mcpRuntimes.push(runtime),
    };

    expect(runCli(['account', 'get', '--help', '--json']).exitCode).toBe(0);

    try {
      const cliResult = await runCli(['account', 'get'], {
        runtimeFactory: cliRuntimeFactory,
      });
      const dependencies = createDefaultMcpDependencies({ runtimeOptions: mcpRuntimeOptions });
      const { client, server } = await connectMcp(dependencies);
      try {
        const mcpDescription = await client.callTool({
          name: 'operations_describe',
          arguments: { operationId: readOperationId },
        });
        expect(JSON.parse(textContent(mcpDescription))).toMatchObject({
          value: {
            operation: {
              implementation: 'custom-workflow',
              verification: 'wire-tested',
            },
          },
        });

        const mcpResult = await client.callTool({
          name: 'operation_call',
          arguments: { operationId: readOperationId, arguments: {} },
        });

        expect(cliResult).toMatchObject({ exitCode: 0 });
        expect(JSON.parse(cliResult.stdout ?? '')).toEqual({
          version: 1,
          operationId: readOperationId,
          outcome: 'success',
          value: { id: 7 },
        });
        expect(JSON.parse(textContent(mcpResult))).toEqual(JSON.parse(cliResult.stdout ?? ''));
        expect(cliRequests).toHaveLength(1);
        expect(mcpRequests).toHaveLength(1);
        expect(comparableExecutorRequest(cliRequests[0])).toEqual(
          comparableExecutorRequest(mcpRequests[0]),
        );
        expect(cliRequests[0]).toMatchObject({
          operationId: readOperationId,
          arguments: {},
          dryRun: false,
        });
        expect(cliRuntimes).toHaveLength(1);
        expect(mcpRuntimes).toHaveLength(1);
        expect(cliRuntimes[0]).not.toBe(mcpRuntimes[0]);
        expect(cliRuntimes[0]?.transport).not.toBe(mcpRuntimes[0]?.transport);
        expect(captures).toHaveLength(2);
        expect(captures[0]).toEqual(captures[1]);
        expect(captures[0]).toMatchObject({
          method: 'GET',
          url: '/api/v4/account',
          accept: 'application/json',
          body: '',
        });
      } finally {
        await client.close();
        await server.close();
      }
    } finally {
      await closeServer(loopback.server);
    }
  });

  it('keeps non-dispatchable operations unavailable without transport access', async () => {
    const stateDirectory = await temporaryStateDirectory();
    let fetchCalls = 0;
    const runtime = await createRuntime({
      environment,
      stateDirectory,
      fetch: () => {
        fetchCalls += 1;
        return Promise.reject(new Error('non-dispatchable operation reached transport'));
      },
    });

    expect(INTEGRATED_OPERATION_IDS).toHaveLength(162);
    expect(INTEGRATED_DISPATCHABLE_OPERATION_IDS).toHaveLength(160);
    for (const operationId of INTEGRATED_DISPATCHABLE_OPERATION_IDS) {
      const metadata = runtime.registry.operations[operationId]?.metadata;
      expect(metadata?.implementation).toBe('custom-workflow');
      expect(['wire-tested', 'schema-tested']).toContain(metadata?.verification);
    }
    for (const operationId of INTEGRATED_OPERATION_IDS.filter(
      (operationId) => !INTEGRATED_DISPATCHABLE_OPERATION_IDS.includes(operationId),
    )) {
      expect(runtime.registry.operations[operationId]?.dispatchable).toBe(false);
    }

    const unavailableId = INTEGRATED_OPERATION_IDS.find(
      (operationId) => !runtime.registry.operations[operationId]?.dispatchable,
    );
    if (unavailableId === undefined) throw new Error('non-dispatchable fixture is missing');
    const unavailable = await runtime.executor.execute({
      operationId: unavailableId,
      confirmationProvided: true,
      arguments: {},
    });
    expect(unavailable).toMatchObject({
      outcome: 'error',
      error: { code: ERROR_CODES.FEATURE_UNAVAILABLE },
    });
    expect(fetchCalls).toBe(0);
  });

  it('composes note pin actions with restricted entity types into the runtime', async () => {
    const stateDirectory = await temporaryStateDirectory();
    const runtime = await createRuntime({ environment, stateDirectory });

    for (const operationId of [entityNotesPinId, entityNotesUnpinId]) {
      expect(runtime.registry.operations[operationId]?.metadata).toMatchObject({
        implementation: 'custom-workflow',
        verification: 'wire-tested',
      });
      expect(
        validateOperationInput(runtime.registry, operationId, {
          entity_type: 'companies',
          id: 101,
        }).success,
      ).toBe(true);
      expect(
        validateOperationInput(runtime.registry, operationId, {
          entity_type: 'customers',
          id: 101,
        }).success,
      ).toBe(false);
    }
  });

  it('does not let a cancelled MCP initialization poison a later call', async () => {
    const captures: WireRequest[] = [];
    const loopback = await startLoopback(captures);
    const fetchImplementation: FetchImplementation = async (input, init) => {
      const target = new URL(input);
      return fetch(`http://127.0.0.1:${loopback.port}${target.pathname}${target.search}`, init);
    };
    const stateDirectory = await temporaryStateDirectory();
    const actualFactory = createRuntimeFactory({
      environment,
      fetch: fetchImplementation,
      stateDirectory,
    });
    let releaseInitialization = (): void => undefined;
    const initializationGate = new Promise<void>((resolve) => {
      releaseInitialization = resolve;
    });
    let attempts = 0;
    const delayedFactory: RuntimeFactory = async ({ registry }) => {
      attempts += 1;
      await initializationGate;
      return actualFactory({ registry });
    };
    const dependencies = createDefaultMcpDependencies({ runtimeFactory: delayedFactory });
    const controller = new AbortController();
    const first = dependencies.executor.execute({
      operationId: readOperationId,
      arguments: {},
      signal: controller.signal,
    });

    try {
      await nextTurn();
      controller.abort();
      await expect(first).rejects.toThrow();
      releaseInitialization();
      const second = await dependencies.executor.execute({
        operationId: readOperationId,
        arguments: {},
      });
      expect(second).toMatchObject({ outcome: 'success', value: { id: 7 } });
      expect(attempts).toBe(1);
      expect(captures).toHaveLength(1);
    } finally {
      releaseInitialization();
      await closeServer(loopback.server);
    }
  });

  it('clears rejected MCP initialization so a later call can retry', async () => {
    const captures: WireRequest[] = [];
    const loopback = await startLoopback(captures);
    const fetchImplementation: FetchImplementation = async (input, init) => {
      const target = new URL(input);
      return fetch(`http://127.0.0.1:${loopback.port}${target.pathname}${target.search}`, init);
    };
    const stateDirectory = await temporaryStateDirectory();
    const actualFactory = createRuntimeFactory({
      environment,
      fetch: fetchImplementation,
      stateDirectory,
    });
    let attempts = 0;
    const retryingFactory: RuntimeFactory = ({ registry }) => {
      attempts += 1;
      return attempts === 1
        ? Promise.reject(new Error('synthetic initialization failure'))
        : actualFactory({ registry });
    };
    const dependencies = createDefaultMcpDependencies({ runtimeFactory: retryingFactory });

    try {
      const first = await dependencies.executor.execute({
        operationId: readOperationId,
        arguments: {},
      });
      expect(first).toMatchObject({
        outcome: 'error',
        error: {
          code: ERROR_CODES.FEATURE_UNAVAILABLE,
          details: { reason: 'runtime-configuration-unavailable' },
        },
      });
      const second = await dependencies.executor.execute({
        operationId: readOperationId,
        arguments: {},
      });
      expect(second).toMatchObject({ outcome: 'success', value: { id: 7 } });
      expect(attempts).toBe(2);
      expect(captures).toHaveLength(1);
    } finally {
      await closeServer(loopback.server);
    }
  });

  it('accepts subdomain or exact base URL and rejects mismatches', async () => {
    const subdomainState = await temporaryStateDirectory();
    const baseUrlState = await temporaryStateDirectory();
    const baseUrlRuntime = await createRuntime({
      environment: {
        [ACCOUNT_BASE_URL_ENV]: 'https://example.amocrm.ru',
        [ACCOUNT_ID_ENV]: '12345',
        [ACCOUNT_TOKEN_ENV]: secret,
      },
      stateDirectory: baseUrlState,
    });
    expect(baseUrlRuntime.account.identity).toEqual({ accountId: '12345', subdomain: 'example' });
    await expect(
      createRuntime({
        environment: {
          [ACCOUNT_BASE_URL_ENV]: 'https://other.amocrm.ru',
          [ACCOUNT_ID_ENV]: '12345',
          [ACCOUNT_SUBDOMAIN_ENV]: 'example',
          [ACCOUNT_TOKEN_ENV]: secret,
        },
        stateDirectory: subdomainState,
      }),
    ).rejects.toThrow();
  });

  it('keeps missing runtime configuration fail-closed and secret-free', async () => {
    const missingAccountEnvironment = { [ACCOUNT_TOKEN_ENV]: secret };
    const cliResult = await runCli(['account', 'get'], {
      runtimeFactory: createRuntimeFactory({ environment: missingAccountEnvironment }),
    });
    expect(cliResult).toEqual({
      exitCode: 3,
      stderr: 'Live execution is unavailable: no runtime executor is configured.\n',
    });
    expect(cliResult.stderr).not.toContain(secret);

    const dependencies = createDefaultMcpDependencies({
      runtimeFactory: createRuntimeFactory({ environment: missingAccountEnvironment }),
    });
    const { client, server } = await connectMcp(dependencies);
    try {
      const listed = await client.listTools();
      expect(listed.tools.map((tool) => tool.name)).toEqual(
        expect.arrayContaining(['operations_search', 'operations_describe', 'operation_call']),
      );
      const result = await client.callTool({
        name: 'operation_call',
        arguments: { operationId: readOperationId, arguments: {} },
      });
      const parsed = JSON.parse(textContent(result)) as Record<string, unknown>;
      expect(parsed).toMatchObject({
        outcome: 'error',
        error: {
          code: ERROR_CODES.FEATURE_UNAVAILABLE,
          details: { reason: 'runtime-configuration-unavailable' },
        },
      });
      expect(textContent(result)).not.toContain(secret);
    } finally {
      await client.close();
      await server.close();
    }
  });
});
