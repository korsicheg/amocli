import { createServer, type IncomingMessage } from 'node:http';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { runCli } from '../../../src/cli/index.js';
import {
  ACCOUNT_ID_ENV,
  ACCOUNT_SUBDOMAIN_ENV,
  ACCOUNT_TOKEN_ENV,
  ERROR_CODES,
  canonicalOperationId,
  createSingleAccountConfig,
} from '../../../src/index.js';
import {
  AmmaAgents_create,
  ammaAgentsCreateId,
} from '../../../src/operations/amma/mutations/index.js';
import { entitySubscriptionsId } from '../../../src/operations/integrations/entity-subscribers/index.js';
import { filesUploadSessionId } from '../../../src/operations/files/lifecycle/index.js';
import { ShortLinks_create } from '../../../src/operations/communication/short-links/index.js';
import {
  INTEGRATED_DISPATCHABLE_OPERATION_IDS,
  INTEGRATED_OPERATION_IDS,
  composeOperationRegistry,
  composeOperations,
  type OperationCompositionOptions,
} from '../../../src/operations/index.js';
import { createDefaultMcpDependencies } from '../../../src/mcp/index.js';
import { createRuntime } from '../../../src/runtime/index.js';
import { generatedRegistry } from '../../../src/registry/index.js';
import { TransportError, type FetchImplementation } from '../../../src/transport/index.js';

const accountId = '12345';
const token = 'long-tail-test-token';
const environment = {
  [ACCOUNT_ID_ENV]: accountId,
  [ACCOUNT_SUBDOMAIN_ENV]: 'example',
  [ACCOUNT_TOKEN_ENV]: token,
};
const temporaryDirectories: string[] = [];

async function temporaryDirectory(prefix: string): Promise<string> {
  await mkdir(join(process.cwd(), 'test-output'), { recursive: true });
  const directory = await mkdtemp(join(process.cwd(), `t23i-${prefix}-`));
  temporaryDirectories.push(directory);
  return directory;
}

function configuredEnvironment(): Readonly<Record<string, string | undefined>> {
  return { ...environment };
}

afterEach(async () => {
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

describe('long-tail runtime composition', () => {
  it('covers the exact canonical inventory once and keeps CLI/MCP discovery offline', () => {
    const registry = composeOperationRegistry(generatedRegistry);
    const composition = composeOperations(generatedRegistry, {
      request: () => Promise.reject(new Error('composition must not dispatch')),
    });
    expect(INTEGRATED_OPERATION_IDS).toHaveLength(162);
    expect(new Set(INTEGRATED_OPERATION_IDS).size).toBe(162);
    expect(INTEGRATED_DISPATCHABLE_OPERATION_IDS).toHaveLength(160);
    expect(Object.keys(composition.customWorkflowHandlers).sort()).toEqual(
      [...INTEGRATED_DISPATCHABLE_OPERATION_IDS].sort(),
    );

    const mutationIds = INTEGRATED_DISPATCHABLE_OPERATION_IDS.filter((operationId) => {
      const operation = registry.operations[operationId];
      return (
        operation !== undefined &&
        (operation.metadata.method !== 'GET' || operation.metadata.risk.effect !== 'read')
      );
    });
    expect(Object.keys(composition.mutationFieldExtractors).sort()).toEqual(
      expect.arrayContaining(mutationIds),
    );
    expect(registry.operations[entitySubscriptionsId]?.dispatchable).toBe(false);
    expect(registry.operations[entitySubscriptionsId]?.metadata.implementation).toBe('descriptor');
    expect(registry.operations[ammaAgentsCreateId]?.metadata.risk.externalEffect).toBe(
      'may-contact-recipient',
    );
    expect(registry.operations[ShortLinks_create]?.metadata.implementation).toBe('custom-workflow');

    const cliList = JSON.parse(runCli(['operations', 'list']).stdout ?? '{}') as {
      readonly count: number;
    };
    const mcpRegistry = createDefaultMcpDependencies().registry;
    expect(cliList.count).toBe(Object.keys(mcpRegistry.operations).length);
  });

  it('does not discover the Files host for offline discovery or dry-run, then uses the bound host once allowed', async () => {
    const directory = await temporaryDirectory('files');
    const filesGetId = canonicalOperationId({
      product: 'amocrm',
      service: 'files',
      method: 'GET',
      path: '/v1.0/files',
    });
    const runtimeEnvironment = configuredEnvironment();
    const requests: string[] = [];
    const fetchImplementation: FetchImplementation = (input) => {
      const url = new URL(input);
      requests.push(url.toString());
      if (url.pathname === '/api/v4/account') {
        return Promise.resolve(
          new Response(
            JSON.stringify({ id: Number(accountId), drive_url: 'https://drive.example.amocrm.ru' }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          ),
        );
      }
      if (url.origin === 'https://drive.example.amocrm.ru' && url.pathname === '/v1.0/files') {
        return Promise.resolve(
          new Response(JSON.stringify({ _embedded: { files: [] } }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          }),
        );
      }
      throw new Error(`unexpected long-tail URL ${String(url)}`);
    };

    const offline = runCli(['operations', 'describe', filesGetId]);
    expect(offline.exitCode).toBe(0);
    expect(requests).toHaveLength(0);

    const runtime = await createRuntime({
      environment: runtimeEnvironment,
      stateDirectory: directory,
      fetch: fetchImplementation,
    });
    const dryRun = await runtime.executor.execute({
      operationId: filesGetId,
      arguments: {},
      dryRun: true,
    });
    expect(dryRun).toMatchObject({
      outcome: 'success',
      value: { dryRun: true, wouldDispatch: false },
    });
    expect(requests).toHaveLength(0);

    const actual = await runtime.executor.execute({ operationId: filesGetId, arguments: {} });
    expect(actual).toMatchObject({ outcome: 'success' });
    expect(requests).toHaveLength(2);
    expect(new URL(requests[0]!).search).toBe('?with=drive_url');
    expect(new URL(requests[1]!).origin).toBe('https://drive.example.amocrm.ru');
  });

  it('normalizes a real Files discovery HTTP 401 through the composed production runtime', async () => {
    const directory = await temporaryDirectory('files-401');
    const filesGetId = canonicalOperationId({
      product: 'amocrm',
      service: 'files',
      method: 'GET',
      path: '/v1.0/files',
    });
    const runtimeEnvironment = configuredEnvironment();
    const seen: Array<{ readonly path: string; readonly authorization: string | undefined }> = [];
    const server = createServer((request: IncomingMessage, response) => {
      seen.push({ path: request.url ?? '', authorization: request.headers.authorization });
      if ((request.url ?? '').startsWith('/api/v4/account?with=drive_url')) {
        response.writeHead(401, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ error: 'unauthorized' }));
        return;
      }
      response.writeHead(500, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ error: 'unexpected Files request after discovery failure' }));
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (address === null || typeof address === 'string')
      throw new Error('Files 401 server bind failed');
    const fetchImplementation: FetchImplementation = (input, init) => {
      const target = new URL(input);
      return fetch(`http://127.0.0.1:${address.port}${target.pathname}${target.search}`, init);
    };
    try {
      const runtime = await createRuntime({
        environment: runtimeEnvironment,
        stateDirectory: directory,
        fetch: fetchImplementation,
      });
      const result = await runtime.executor.execute({ operationId: filesGetId, arguments: {} });
      expect(result).toMatchObject({
        outcome: 'error',
        error: { code: ERROR_CODES.AUTHENTICATION_ERROR, status: 401 },
      });
      expect(seen).toHaveLength(1);
      expect(seen[0]?.path).toBe('/api/v4/account?with=drive_url');
      expect(seen[0]?.authorization).toBe(`Bearer ${token}`);
    } finally {
      const closed = once(server, 'close');
      server.close();
      await closed;
    }
  });

  it('snapshots trusted Files options and normalizes lazy initialization failures', async () => {
    const account = createSingleAccountConfig({ accountId, subdomain: 'example' });
    const authenticationOptions: OperationCompositionOptions['files'] = {
      allowedLocalRoot: '/trusted/files',
      createClient: () =>
        Promise.reject(
          new TransportError(
            'AUTHENTICATION_ERROR',
            'credential secret must not leak',
            'never',
            401,
          ),
        ),
    };
    const composition = composeOperations(
      generatedRegistry,
      { request: () => Promise.reject(new Error('not reached')) },
      { account, files: authenticationOptions },
    );
    Object.assign(authenticationOptions, { allowedLocalRoot: undefined });
    const operation = composition.registry.operations[filesUploadSessionId]!;
    const handler = composition.customWorkflowHandlers[filesUploadSessionId]!;
    const authenticationResult = await handler({
      operation,
      arguments: {},
      accountId,
      signal: new AbortController().signal,
      observer: { onDispatch: () => undefined },
    });
    expect(authenticationResult.result).toMatchObject({
      outcome: 'error',
      error: { code: ERROR_CODES.AUTHENTICATION_ERROR, status: 401 },
    });
    expect(JSON.stringify(authenticationResult.result)).not.toContain('credential secret');

    const timeoutComposition = composeOperations(
      generatedRegistry,
      { request: () => Promise.reject(new Error('not reached')) },
      {
        account,
        files: {
          allowedLocalRoot: '/trusted/files',
          createClient: () =>
            Promise.reject(
              new TransportError('TIMEOUT', 'timeout detail must not leak', 'safe', 504),
            ),
        },
      },
    );
    const timeoutOperation = timeoutComposition.registry.operations[filesUploadSessionId]!;
    const timeoutResult = await timeoutComposition.customWorkflowHandlers[filesUploadSessionId]!({
      operation: timeoutOperation,
      arguments: {},
      accountId,
      signal: new AbortController().signal,
      observer: { onDispatch: () => undefined },
    });
    expect(timeoutResult.result).toMatchObject({
      outcome: 'error',
      error: { code: ERROR_CODES.TIMEOUT, status: 504 },
    });
    expect(JSON.stringify(timeoutResult.result)).not.toContain('timeout detail');
  });

  it('denies external-effect operations and descriptors before transport', async () => {
    const directory = await temporaryDirectory('denials');
    let fetchCalls = 0;
    const runtime = await createRuntime({
      environment,
      stateDirectory: directory,
      fetch: () => {
        fetchCalls += 1;
        throw new Error('denied operation must not dispatch');
      },
    });

    const shortLink = await runtime.executor.execute({
      operationId: ShortLinks_create,
      arguments: {
        body: [
          {
            url: 'https://example.com/target',
            metadata: { entity_type: 'contacts', entity_id: 1 },
          },
        ],
      },
    });
    expect(shortLink).toMatchObject({
      outcome: 'error',
      error: { code: ERROR_CODES.POLICY_DENIED },
    });

    const amma = await runtime.executor.execute({
      operationId: AmmaAgents_create,
      arguments: {
        body: [
          {
            name: 'Agent',
            description: 'Description',
            system_prompt: 'Prompt',
            mcp: { url: 'https://example.com/mcp' },
          },
        ],
      },
    });
    expect(amma).toMatchObject({ outcome: 'error', error: { code: ERROR_CODES.POLICY_DENIED } });

    const descriptor = await runtime.executor.execute({
      operationId: entitySubscriptionsId,
      arguments: {},
    });
    expect(descriptor).toMatchObject({ outcome: 'error' });
    expect(fetchCalls).toBe(0);
  });
});
