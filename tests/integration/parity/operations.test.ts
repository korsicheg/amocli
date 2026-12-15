import { createServer, type IncomingMessage } from 'node:http';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { afterEach, describe, expect, it } from 'vitest';
import { runCli } from '../../../src/cli/index.js';
import {
  ACCOUNT_ID_ENV,
  ACCOUNT_SUBDOMAIN_ENV,
  ACCOUNT_TOKEN_ENV,
  canonicalOperationId,
  operationIdentityFromId,
} from '../../../src/index.js';
import type { ExecutorTransport } from '../../../src/executor/types.js';
import { EntityNotes_pin } from '../../../src/operations/activity/notes/pin-actions/index.js';
import { companiesUpdateByIdId } from '../../../src/operations/contacts-companies/companies/index.js';
import { entityLinksOperationDefinitions } from '../../../src/operations/contacts-companies/associations/entity-links/index.js';
import { leadsCreateId } from '../../../src/operations/leads/basic/index.js';
import { unsortedDeclineId } from '../../../src/operations/leads/unsorted-resolution/index.js';
import {
  INTEGRATED_DISPATCHABLE_OPERATION_IDS,
  INTEGRATED_OPERATION_IDS,
  INTEGRATED_OPERATION_MODULE_NAMES,
  composeOperationRegistry,
  composeOperations,
} from '../../../src/operations/index.js';
import { createDefaultMcpDependencies, createMcpServer } from '../../../src/mcp/index.js';
import { createRuntimeFactory } from '../../../src/runtime/index.js';
import { generatedRegistry } from '../../../src/registry/index.js';
import type { FetchImplementation } from '../../../src/transport/index.js';

const accountId = '12345';
const secret = 'parity-test-token';
const readOperationId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'GET',
  path: '/api/v4/account',
});
const mutationConfirmation = ['--confirm'] as const;
const entityLinkOperationId = Object.keys(entityLinksOperationDefinitions).find((operationId) => {
  const identity = operationIdentityFromId(operationId);
  return identity.method === 'POST' && identity.path.endsWith('/{entity_type}/{entity_id}/link');
});
if (entityLinkOperationId === undefined) throw new Error('entity-link operation is unavailable');
const entityLinkId = entityLinkOperationId;

const environment = {
  [ACCOUNT_ID_ENV]: accountId,
  [ACCOUNT_SUBDOMAIN_ENV]: 'example',
  [ACCOUNT_TOKEN_ENV]: secret,
};
const temporaryDirectories: string[] = [];

type WireRequest = {
  readonly method: string;
  readonly url: string;
  readonly authorization: string | undefined;
  readonly body: string;
};

function captureRequest(request: IncomingMessage): Promise<WireRequest> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () =>
      resolve({
        method: request.method ?? '',
        url: request.url ?? '',
        authorization: request.headers.authorization,
        body: Buffer.concat(chunks).toString('utf8'),
      }),
    );
    request.on('error', reject);
  });
}

function responseFor(url: string): {
  readonly status: number;
  readonly body?: unknown;
  readonly contentType?: string;
} {
  if (url === '/api/v4/account') return { status: 200, body: { id: 7 } };
  if (url === '/api/v4/leads') {
    return {
      status: 200,
      body: { _embedded: { leads: [{ id: 7, request_id: 'parity-create', updated_at: 1 }] } },
    };
  }
  if (url === '/api/v4/companies/7') {
    return {
      status: 200,
      body: { id: 7, updated_at: 2 },
      contentType: 'application/hal+json',
    };
  }
  if (url === '/api/v4/contacts/7/link') {
    return { status: 200, body: { _embedded: { links: [] } } };
  }
  if (url === '/api/v4/leads/unsorted/uid-1/decline') return { status: 204 };
  if (url === '/api/v4/leads/notes/7/pin') return { status: 204 };
  throw new Error(`unexpected parity request ${url}`);
}

function startLoopback(captures: WireRequest[]): Promise<{
  readonly server: ReturnType<typeof createServer>;
  readonly port: number;
}> {
  return new Promise((resolve) => {
    const server = createServer((request, response) => {
      void captureRequest(request).then((captured) => {
        captures.push(captured);
        const result = responseFor(captured.url);
        if (result.status === 204) {
          response.writeHead(204);
          response.end();
          return;
        }
        response.writeHead(result.status, {
          'content-type': result.contentType ?? 'application/json',
        });
        response.end(JSON.stringify(result.body));
      });
    });
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (address === null || typeof address === 'string') throw new Error('loopback bind failed');
      resolve({ server, port: address.port });
    });
  });
}

async function temporaryStateDirectory(prefix: string): Promise<string> {
  await mkdir(join(process.cwd(), 'test-output'), { recursive: true });
  const directory = await mkdtemp(join(process.cwd(), `parity-${prefix}-`));
  temporaryDirectories.push(directory);
  return directory;
}

function configuredEnvironment(): Readonly<Record<string, string | undefined>> {
  return { ...environment };
}

function fetchThroughLoopback(port: number): FetchImplementation {
  return async (input, init) => {
    const target = new URL(input);
    return fetch(`http://127.0.0.1:${port}${target.pathname}${target.search}`, init);
  };
}

function stdinFor(value: unknown): AsyncIterable<string> {
  return {
    [Symbol.asyncIterator]() {
      let yielded = false;
      return {
        next: () => {
          if (yielded) return Promise.resolve({ done: true, value: undefined });
          yielded = true;
          return Promise.resolve({ done: false, value: JSON.stringify(value) });
        },
      };
    },
  };
}

function textContent(result: { content: readonly { type: string; text?: string }[] }): string {
  const item = result.content.find((candidate) => candidate.type === 'text');
  if (item?.text === undefined) throw new Error('MCP result did not contain text');
  return item.text;
}

async function connectMcp(dependencies: ReturnType<typeof createDefaultMcpDependencies>) {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const server = createMcpServer(dependencies);
  const client = new Client({ name: 'amocli-parity-client', version: '0.1.0' });
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  return { client, server };
}

const mutationCases = [
  {
    operationId: leadsCreateId,
    arguments: { body: [{ name: 'Disposable', request_id: 'parity-create' }] },
  },
  {
    operationId: companiesUpdateByIdId,
    arguments: { id: 7, body: { name: 'Updated' } },
  },
  {
    operationId: entityLinkId,
    arguments: {
      entity_type: 'contacts',
      entity_id: 7,
      body: [{ to_entity_id: 9, to_entity_type: 'companies', metadata: null }],
    },
  },
  {
    operationId: unsortedDeclineId,
    arguments: { uid: 'uid-1', body: { user_id: 1 } },
  },
  {
    operationId: EntityNotes_pin,
    arguments: { entity_type: 'leads', id: 7 },
  },
] as const;

afterEach(async () => {
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

describe('coordinator operation composition and CLI/MCP parity', () => {
  it('composes the complete integrated surface once in deterministic module order', () => {
    expect(INTEGRATED_OPERATION_MODULE_NAMES).toEqual([
      'core-read',
      'leads-basic',
      'leads-complex',
      'leads-unsorted-intake',
      'leads-unsorted-resolution',
      'contacts',
      'companies',
      'entity-links',
      'contact-chats',
      'tasks',
      'events',
      'notes-by-parent',
      'notes-by-entity-type',
      'notes-pin-actions',
      'metadata-pipelines',
      'metadata-pipeline-statuses',
      'metadata-custom-fields',
      'metadata-custom-field-groups',
      'metadata-currencies',
      'metadata-tags',
      'metadata-loss-reasons',
      'catalogs',
      'catalog-elements',
      'product-settings',
      'customers-discovery',
      'customers-crud',
      'customer-transactions-read',
      'customer-transactions-write',
      'customer-bonus-points',
      'customer-config-mode-segments',
      'customer-config-segments-write',
      'customer-config-statuses-read',
      'customer-config-statuses-write',
      'users-read',
      'users-write',
      'roles-read',
      'roles-write',
      'sources-read',
      'sources-write',
      'website-buttons',
      'webhooks',
      'widgets',
      'entity-subscribers',
      'talks',
      'salesbot-descriptor',
      'salesbot-continuation',
      'chat-templates-messages-descriptor',
      'calls',
      'short-links',
      'files-metadata',
      'files-lifecycle',
      'entity-files-read',
      'entity-files-write',
      'amma-reads',
      'amma-mutations',
    ]);
    const registry = composeOperationRegistry(generatedRegistry);
    const composition = composeOperations(generatedRegistry, {
      request: () => Promise.reject(new Error('parity composition must not dispatch')),
    } satisfies ExecutorTransport);
    expect(INTEGRATED_OPERATION_IDS).toHaveLength(162);
    expect(INTEGRATED_DISPATCHABLE_OPERATION_IDS).toHaveLength(160);
    expect(Object.keys(composition.customWorkflowHandlers).sort()).toEqual(
      [...INTEGRATED_DISPATCHABLE_OPERATION_IDS].sort(),
    );
    expect(Object.keys(composition.mutationFieldExtractors).length).toBeGreaterThan(0);
    for (const operationId of INTEGRATED_DISPATCHABLE_OPERATION_IDS) {
      const metadata = registry.operations[operationId]?.metadata;
      expect(metadata?.implementation).toBe('custom-workflow');
      expect(['wire-tested', 'schema-tested']).toContain(metadata?.verification);
    }
    for (const operationId of INTEGRATED_OPERATION_IDS.filter(
      (operationId) => !INTEGRATED_DISPATCHABLE_OPERATION_IDS.includes(operationId),
    )) {
      expect(registry.operations[operationId]?.dispatchable).toBe(false);
    }
  });

  it('keeps representative read/create/update/link/delete/action calls equal on loopback', async () => {
    const captures: WireRequest[] = [];
    const loopback = await startLoopback(captures);
    const cliStateDirectory = await temporaryStateDirectory('cli');
    const mcpStateDirectory = await temporaryStateDirectory('mcp');
    const cliEnvironment = configuredEnvironment();
    const mcpEnvironment = configuredEnvironment();
    const cliRequests: unknown[] = [];
    const mcpRequests: unknown[] = [];
    const cliRuntimeFactory = createRuntimeFactory({
      environment: cliEnvironment,
      fetch: fetchThroughLoopback(loopback.port),
      stateDirectory: cliStateDirectory,
      createCorrelationId: () => 'parity-correlation',
      onExecuteRequest: (request) => cliRequests.push(request),
    });
    const dependencies = createDefaultMcpDependencies({
      runtimeOptions: {
        environment: mcpEnvironment,
        fetch: fetchThroughLoopback(loopback.port),
        stateDirectory: mcpStateDirectory,
        createCorrelationId: () => 'parity-correlation',
        onExecuteRequest: (request) => mcpRequests.push(request),
      },
    });
    const { client, server } = await connectMcp(dependencies);

    try {
      const cliDiscovery = runCli(['operations', 'search', leadsCreateId]);
      const mcpDiscovery = await client.callTool({
        name: 'operations_search',
        arguments: { query: leadsCreateId, limit: 1 },
      });
      expect(cliDiscovery).toMatchObject({ exitCode: 0 });
      const cliDescription = JSON.parse(cliDiscovery.stdout ?? '') as {
        readonly operations: readonly [
          {
            readonly id: string;
            readonly implementation: string;
          },
        ];
      };
      const mcpDescription = JSON.parse(textContent(mcpDiscovery)) as {
        readonly value: {
          readonly operations: readonly [
            {
              readonly operationId: string;
              readonly implementation: string;
            },
          ];
        };
      };
      expect(cliDescription.operations[0]?.id).toBe(
        mcpDescription.value.operations[0]?.operationId,
      );
      expect(cliDescription.operations[0]?.implementation).toBe(
        mcpDescription.value.operations[0]?.implementation,
      );

      const cases = [{ operationId: readOperationId, arguments: {} }, ...mutationCases];
      for (const testCase of cases) {
        const cliResult = await runCli(
          [
            'call',
            testCase.operationId,
            '--stdin',
            ...(testCase.operationId === readOperationId ? [] : mutationConfirmation),
          ],
          {
            runtimeFactory: cliRuntimeFactory,
            stdin: stdinFor(testCase.arguments),
          },
        );
        const mcpResult = await client.callTool({
          name: 'operation_call',
          arguments: {
            operationId: testCase.operationId,
            arguments: testCase.arguments,
            ...(testCase.operationId === readOperationId ? {} : { confirmationProvided: true }),
          },
        });
        expect(
          cliResult.exitCode,
          `${testCase.operationId} ${cliResult.stdout ?? ''} ${cliResult.stderr ?? ''}`,
        ).toBe(0);
        expect(JSON.parse(cliResult.stdout ?? '')).toEqual(JSON.parse(textContent(mcpResult)));
      }
      expect(cliRequests).toHaveLength(6);
      expect(mcpRequests).toHaveLength(6);
      expect(captures).toHaveLength(12);
      for (let index = 0; index < 6; index += 1) {
        const cliCapture = captures[index * 2];
        const mcpCapture = captures[index * 2 + 1];
        expect(cliCapture).toMatchObject({ authorization: `Bearer ${secret}` });
        expect(cliCapture).toEqual(mcpCapture);
      }
      expect(captures.map(({ method, url }) => [method, url])).toEqual([
        ['GET', '/api/v4/account'],
        ['GET', '/api/v4/account'],
        ['POST', '/api/v4/leads'],
        ['POST', '/api/v4/leads'],
        ['PATCH', '/api/v4/companies/7'],
        ['PATCH', '/api/v4/companies/7'],
        ['POST', '/api/v4/contacts/7/link'],
        ['POST', '/api/v4/contacts/7/link'],
        ['DELETE', '/api/v4/leads/unsorted/uid-1/decline'],
        ['DELETE', '/api/v4/leads/unsorted/uid-1/decline'],
        ['POST', '/api/v4/leads/notes/7/pin'],
        ['POST', '/api/v4/leads/notes/7/pin'],
      ]);
    } finally {
      await client.close();
      await server.close();
      const closed = once(loopback.server, 'close');
      loopback.server.close();
      await closed;
    }
  });
});
