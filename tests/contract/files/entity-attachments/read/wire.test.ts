import { chmod, mkdtemp, mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createSingleAccountConfig } from '../../../../../src/account/index.js';
import type { CredentialProvider } from '../../../../../src/contracts/index.js';
import { createFilesServiceClient } from '../../../../../src/files/client/index.js';
import {
  entityFilesGetId,
  composeEntityFilesReadRegistry,
  entityFilesReadOperationDefinitions,
  createEntityFilesReadWorkflowHandlers,
} from '../../../../../src/operations/files/entity-attachments/read/index.js';
import { generatedRegistry } from '../../../../../src/registry/generated/registry.js';
import {
  createSafeHttpTransport,
  type FetchImplementation,
} from '../../../../../src/transport/index.js';
import type { SafeHttpTransport } from '../../../../../src/transport/client.js';

const account = createSingleAccountConfig({ accountId: '12345', subdomain: 'example' });
const composed = composeEntityFilesReadRegistry(generatedRegistry);

const credentials: CredentialProvider = {
  describe: () => ({
    providerType: 'out-of-band',
    name: 'entity-files-read-test',
    audiences: ['crm-service'],
  }),
  getCredential: ({ audience }) =>
    Promise.resolve({ audience, scheme: 'bearer', secret: 'entity-files-read-test-secret' }),
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/hal+json' },
  });
}

async function makeRoot(prefix: string): Promise<string> {
  const base = join(process.cwd(), 'test-output', 'entity-files-read');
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

const collection = {
  _embedded: { files: [{ file_uuid: 'file-one', id: 987654, version_uuid: 'version-one' }] },
  _links: {},
};

describe('entity file-link read wire contract', () => {
  it('dispatches through the bound CRM transport, never the Files drive transport', async () => {
    const root = await makeRoot('dispatch');
    const seen: Array<{ readonly url: string; readonly init: RequestInit | undefined }> = [];
    const transport = crmTransport(root, (input, init) => {
      seen.push({ url: String(input), init });
      return Promise.resolve(jsonResponse(collection));
    });
    try {
      const handlers = createEntityFilesReadWorkflowHandlers(transport, account, composed);
      let dispatches = 0;
      const result = await handlers[entityFilesGetId]!({
        operation: composed.operations[entityFilesGetId]!,
        arguments: {
          entity_type: 'leads',
          entity_id: 123,
          limit: 50,
          before_id: 900,
        },
        accountId: account.identity.accountId,
        signal: new AbortController().signal,
        observer: { onDispatch: () => (dispatches += 1) },
      });

      expect(result).toMatchObject({ result: { outcome: 'success' }, dispatched: true });
      expect(dispatches).toBe(1);
      expect(seen).toHaveLength(1);
      expect(seen[0]?.url).toBe(
        'https://example.amocrm.ru/api/v4/leads/123/files?limit=50&before_id=900',
      );
      expect(new Headers(seen[0]?.init?.headers).get('authorization')).toBe(
        'Bearer entity-files-read-test-secret',
      );
      expect(transport.hostPolicy.serviceOrigin).toBe('account-subdomain');
      expect(transport.hostPolicy.credentialAudience).toBe('crm-service');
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
    const definition = entityFilesReadOperationDefinitions[entityFilesGetId]!;
    const originalId = definition.id;
    try {
      const handlers = createEntityFilesReadWorkflowHandlers(transport, account, composed);
      const resultPromise = handlers[entityFilesGetId]!({
        operation: composed.operations[entityFilesGetId]!,
        arguments: { entity_type: 'leads', entity_id: 1 },
        accountId: account.identity.accountId,
        signal: new AbortController().signal,
        observer: { onDispatch: () => undefined },
      });
      await started;
      Object.defineProperty(definition, 'id', {
        configurable: true,
        writable: true,
        value: 'mutated-operation-id',
      });
      resolveResponse(jsonResponse(collection));
      const result = await resultPromise;
      expect(result.result).toMatchObject({
        operationId: entityFilesGetId,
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

  it('rejects legacy catalog entity spelling before dispatch', async () => {
    const root = await makeRoot('catalog');
    let calls = 0;
    const transport = crmTransport(root, () => {
      calls += 1;
      return Promise.resolve(jsonResponse(collection));
    });
    try {
      const handlers = createEntityFilesReadWorkflowHandlers(transport, account, composed);
      await expect(
        handlers[entityFilesGetId]!({
          operation: composed.operations[entityFilesGetId]!,
          arguments: { entity_type: 'catalogs:1001', entity_id: 42 },
          accountId: account.identity.accountId,
          signal: new AbortController().signal,
          observer: { onDispatch: () => undefined },
        }),
      ).rejects.toThrow(/invalid/u);
      expect(calls).toBe(0);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('rejects pre-compose request overrides and Files-drive/account-mismatched bindings', async () => {
    const root = await makeRoot('binding');
    const preOverriddenTransport = crmTransport(root, () =>
      Promise.resolve(jsonResponse(collection)),
    );
    Object.defineProperty(preOverriddenTransport, 'request', {
      configurable: true,
      value: () => Promise.reject(new Error('pre-compose bypass')),
    });
    expect(() =>
      createEntityFilesReadWorkflowHandlers(preOverriddenTransport, account, composed),
    ).toThrow(/overridden SafeHttpTransport request method/u);

    const filesClient = createFilesServiceClient({
      account,
      credentials,
      driveUrl: 'https://drive.example.amocrm.ru',
      fetch: () => Promise.resolve(jsonResponse(collection)),
      lockDirectory: root,
    });
    try {
      expect(() =>
        createEntityFilesReadWorkflowHandlers(
          filesClient as unknown as SafeHttpTransport,
          account,
          composed,
        ),
      ).toThrow(/trusted CRM SafeHttpTransport/u);

      const transport = crmTransport(root, () => Promise.resolve(jsonResponse(collection)));
      const handlers = createEntityFilesReadWorkflowHandlers(transport, account, composed);
      await expect(
        handlers[entityFilesGetId]!({
          operation: composed.operations[entityFilesGetId]!,
          arguments: { entity_type: 'leads', entity_id: 1 },
          accountId: '99999',
          signal: new AbortController().signal,
          observer: { onDispatch: () => undefined },
        }),
      ).rejects.toThrow(/account ID does not match/u);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
