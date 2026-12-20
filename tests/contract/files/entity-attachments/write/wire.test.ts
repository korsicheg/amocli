import { chmod, mkdtemp, mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createSingleAccountConfig } from '../../../../../src/account/index.js';
import type { CredentialProvider } from '../../../../../src/contracts/index.js';
import {
  entityFilesAddId,
  entityFilesDeleteId,
  composeEntityFilesWriteRegistry,
  entityFilesWriteOperationDefinitions,
  createEntityFilesWriteWorkflowHandlers,
} from '../../../../../src/operations/files/entity-attachments/write/index.js';
import { generatedRegistry } from '../../../../../src/registry/generated/registry.js';
import {
  createSafeHttpTransport,
  type FetchImplementation,
} from '../../../../../src/transport/index.js';
import type { SafeHttpTransport } from '../../../../../src/transport/client.js';

const account = createSingleAccountConfig({ accountId: '12345', subdomain: 'example' });
const composed = composeEntityFilesWriteRegistry(generatedRegistry);

const credentials: CredentialProvider = {
  describe: () => ({
    providerType: 'out-of-band',
    name: 'entity-files-write-test',
    audiences: ['crm-service'],
  }),
  getCredential: ({ audience }) =>
    Promise.resolve({ audience, scheme: 'bearer', secret: 'entity-files-write-test-secret' }),
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/hal+json' },
  });
}

async function makeRoot(prefix: string): Promise<string> {
  const base = join(process.cwd(), 'test-output', 'entity-files-write');
  await mkdir(base, { recursive: true, mode: 0o700 });
  await chmod(base, 0o700);
  const root = await mkdtemp(join(base, `${prefix}-`));
  await chmod(root, 0o700);
  return root;
}

function crmTransport(root: string, fetchImplementation: FetchImplementation): SafeHttpTransport {
  return createSafeHttpTransport({
    account,
    credentials,
    fetch: fetchImplementation,
    lockDirectory: root,
  });
}

describe('entity file-link write wire contract', () => {
  it('dispatches PUT and DELETE through the bound CRM transport with exact UUID arrays', async () => {
    const root = await makeRoot('dispatch');
    const seen: Array<{ readonly url: string; readonly method: string; readonly body: string }> =
      [];
    const transport = crmTransport(root, (input, init) => {
      seen.push({
        url: String(input),
        method: init?.method ?? '',
        body: typeof init?.body === 'string' ? init.body : '',
      });
      return Promise.resolve(jsonResponse(undefined, 202));
    });
    try {
      const handlers = createEntityFilesWriteWorkflowHandlers(transport, account, composed);
      let dispatches = 0;
      const addResult = await handlers[entityFilesAddId]!({
        operation: composed.operations[entityFilesAddId]!,
        arguments: {
          entity_type: 'leads',
          entity_id: 123,
          body: [{ file_uuid: 'file-one' }],
        },
        accountId: account.identity.accountId,
        signal: new AbortController().signal,
        observer: { onDispatch: () => (dispatches += 1) },
      });
      const deleteResult = await handlers[entityFilesDeleteId]!({
        operation: composed.operations[entityFilesDeleteId]!,
        arguments: {
          entity_type: 'companies',
          entity_id: 42,
          body: [{ file_uuid: 'file-one' }],
        },
        accountId: account.identity.accountId,
        signal: new AbortController().signal,
        observer: { onDispatch: () => (dispatches += 1) },
      });

      expect(addResult).toMatchObject({ result: { outcome: 'success' }, dispatched: true });
      expect(deleteResult).toMatchObject({ result: { outcome: 'success' }, dispatched: true });
      expect(dispatches).toBe(2);
      expect(seen).toEqual([
        {
          url: 'https://example.amocrm.ru/api/v4/leads/123/files',
          method: 'PUT',
          body: '[{"file_uuid":"file-one"}]',
        },
        {
          url: 'https://example.amocrm.ru/api/v4/companies/42/files',
          method: 'DELETE',
          body: '[{"file_uuid":"file-one"}]',
        },
      ]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('uses an immutable CRM transport snapshot and rejects overridden or mismatched bindings', async () => {
    const root = await makeRoot('snapshot');
    let calls = 0;
    const transport = crmTransport(root, () => {
      calls += 1;
      return Promise.resolve(jsonResponse(undefined, 202));
    });
    try {
      const handlers = createEntityFilesWriteWorkflowHandlers(transport, account, composed);
      Object.defineProperty(transport, 'request', {
        configurable: true,
        value: () => Promise.reject(new Error('mutable transport bypass')),
      });
      const result = await handlers[entityFilesAddId]!({
        operation: composed.operations[entityFilesAddId]!,
        arguments: { entity_type: 'leads', entity_id: 1, body: [{ file_uuid: 'file-one' }] },
        accountId: account.identity.accountId,
        signal: new AbortController().signal,
        observer: { onDispatch: () => undefined },
      });
      expect(result).toMatchObject({ result: { outcome: 'success' }, dispatched: true });
      expect(calls).toBe(1);

      const preOverridden = crmTransport(root, () => Promise.resolve(jsonResponse({})));
      Object.defineProperty(preOverridden, 'request', {
        configurable: true,
        value: () => Promise.reject(new Error('pre-compose bypass')),
      });
      expect(() =>
        createEntityFilesWriteWorkflowHandlers(preOverridden, account, composed),
      ).toThrow(/overridden SafeHttpTransport request method/u);

      await expect(
        handlers[entityFilesAddId]!({
          operation: composed.operations[entityFilesAddId]!,
          arguments: { entity_type: 'leads', entity_id: 1, body: [{ file_uuid: 'file-one' }] },
          accountId: '99999',
          signal: new AbortController().signal,
          observer: { onDispatch: () => undefined },
        }),
      ).rejects.toThrow(/account ID does not match/u);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('snapshots the operation ID before an awaited dispatch', async () => {
    const root = await makeRoot('operation-id');
    let resolveStarted!: () => void;
    let resolveResponse!: (response: Response) => void;
    const started = new Promise<void>((resolve) => {
      resolveStarted = resolve;
    });
    const pendingResponse = new Promise<Response>((resolve) => {
      resolveResponse = resolve;
    });
    const transport = crmTransport(root, () => {
      resolveStarted();
      return pendingResponse;
    });
    const definition = entityFilesWriteOperationDefinitions[entityFilesAddId]!;
    const originalId = definition.id;
    try {
      const handlers = createEntityFilesWriteWorkflowHandlers(transport, account, composed);
      const resultPromise = handlers[entityFilesAddId]!({
        operation: composed.operations[entityFilesAddId]!,
        arguments: { entity_type: 'leads', entity_id: 1, body: [{ file_uuid: 'file-one' }] },
        accountId: account.identity.accountId,
        signal: new AbortController().signal,
        observer: { onDispatch: () => undefined },
      });
      await started;
      Object.defineProperty(definition, 'id', {
        configurable: true,
        writable: true,
        value: entityFilesDeleteId,
      });
      resolveResponse(jsonResponse(undefined, 202));
      const result = await resultPromise;
      expect(result.result).toMatchObject({
        operationId: entityFilesAddId,
        outcome: 'success',
      });
    } finally {
      Object.defineProperty(definition, 'id', {
        configurable: true,
        writable: true,
        value: originalId,
      });
      await rm(root, { recursive: true, force: true });
    }
  });

  it('returns an unknown outcome after a dispatched transport failure and never retries it', async () => {
    const root = await makeRoot('failure');
    let calls = 0;
    const transport = crmTransport(root, () => {
      calls += 1;
      return Promise.reject(new Error('connection closed after dispatch'));
    });
    try {
      const handlers = createEntityFilesWriteWorkflowHandlers(transport, account, composed);
      let dispatches = 0;
      const result = await handlers[entityFilesDeleteId]!({
        operation: composed.operations[entityFilesDeleteId]!,
        arguments: { entity_type: 'leads', entity_id: 1, body: [{ file_uuid: 'file-one' }] },
        accountId: account.identity.accountId,
        signal: new AbortController().signal,
        observer: { onDispatch: () => (dispatches += 1) },
      });
      expect(result).toMatchObject({
        dispatched: true,
        result: {
          outcome: 'error',
          error: { code: 'UNKNOWN_OUTCOME', retryability: 'after-reconciliation' },
        },
      });
      expect(dispatches).toBe(1);
      expect(calls).toBe(1);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
