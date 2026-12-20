import { chmod, mkdtemp, mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createSingleAccountConfig } from '../../../../src/account/index.js';
import type { CredentialProvider } from '../../../../src/contracts/index.js';
import {
  createFilesServiceClient,
  type FilesServiceClient,
} from '../../../../src/files/client/index.js';
import {
  filesGetId,
  filesGetOneId,
  filesUpdateOneId,
  composeFilesMetadataRegistry,
  createFilesMetadataWorkflowHandlers,
  type FilesMetadataService,
} from '../../../../src/operations/files/metadata/index.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import type { FetchImplementation } from '../../../../src/transport/client.js';

const account = createSingleAccountConfig({ accountId: '12345', subdomain: 'example' });
const driveOrigin = 'https://drive.example.amocrm.ru';
const composed = composeFilesMetadataRegistry(generatedRegistry);
const file = { id: 123, uuid: 'file-uuid', version_uuid: 'version-uuid', name: 'report.pdf' };

const credentials: CredentialProvider = {
  describe: () => ({
    providerType: 'out-of-band',
    name: 'files-metadata-test',
    audiences: ['crm-service'],
  }),
  getCredential: ({ audience }) =>
    Promise.resolve({ audience, scheme: 'bearer', secret: 'files-metadata-test-secret' }),
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

async function makeRoot(prefix: string): Promise<string> {
  const base = join(process.cwd(), 'test-output', 'files-metadata');
  await mkdir(base, { recursive: true, mode: 0o700 });
  await chmod(base, 0o700);
  const root = await mkdtemp(join(base, `${prefix}-`));
  await chmod(root, 0o700);
  return root;
}

function clientWithFetch(
  root: string,
  fetchImplementation: FetchImplementation,
): FilesServiceClient {
  return createFilesServiceClient({
    account,
    credentials,
    driveUrl: driveOrigin,
    fetch: fetchImplementation,
    lockDirectory: root,
  });
}

describe('Files metadata workflow wire contract', () => {
  it('dispatches through a trusted client snapshot and the Files origin', async () => {
    const root = await makeRoot('dispatch');
    const seen: Array<{ readonly url: string; readonly init: RequestInit | undefined }> = [];
    const client = clientWithFetch(root, (input, init) => {
      seen.push({ url: String(input), init });
      return Promise.resolve(jsonResponse(file));
    });
    try {
      const handlers = createFilesMetadataWorkflowHandlers(client, account, composed);
      let dispatches = 0;
      const result = await handlers[filesGetOneId]!({
        operation: composed.operations[filesGetOneId]!,
        arguments: { uuid: 'file-uuid' },
        accountId: account.identity.accountId,
        signal: new AbortController().signal,
        observer: { onDispatch: () => (dispatches += 1) },
      });

      expect(result).toMatchObject({ result: { outcome: 'success' }, dispatched: true });
      expect(dispatches).toBe(1);
      expect(seen).toHaveLength(1);
      expect(seen[0]?.url).toBe(`${driveOrigin}/v1.0/files/file-uuid`);
      expect(new Headers(seen[0]?.init?.headers).get('authorization')).toBe(
        'Bearer files-metadata-test-secret',
      );
      expect(client.transport.hostPolicy.serviceOrigin).toBe('drive-subdomain');
      expect(client.transport.hostPolicy.credentialAudience).toBe('files-service');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('returns UNKNOWN_OUTCOME after a dispatched update failure and does not retry it', async () => {
    const root = await makeRoot('failure');
    let requests = 0;
    const client = clientWithFetch(root, () => {
      requests += 1;
      return Promise.reject(new Error('connection closed after dispatch'));
    });
    try {
      const handlers = createFilesMetadataWorkflowHandlers(client, account, composed);
      const result = await handlers[filesUpdateOneId]!({
        operation: composed.operations[filesUpdateOneId]!,
        arguments: { uuid: 'file-uuid', body: { name: 'renamed' } },
        accountId: account.identity.accountId,
        signal: new AbortController().signal,
        observer: { onDispatch: () => undefined },
      });

      expect(result).toMatchObject({
        dispatched: true,
        result: {
          outcome: 'error',
          error: { code: 'UNKNOWN_OUTCOME', retryability: 'after-reconciliation' },
        },
      });
      expect(requests).toBe(1);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('writes the official deleted filter wire values', async () => {
    const root = await makeRoot('deleted-filter');
    const seen: string[] = [];
    const client = clientWithFetch(root, (input) => {
      seen.push(String(input));
      return Promise.resolve(jsonResponse({ _embedded: { files: [] } }));
    });
    try {
      const handlers = createFilesMetadataWorkflowHandlers(client, account, composed);
      const execute = (argumentsValue: unknown) =>
        handlers[filesGetId]!({
          operation: composed.operations[filesGetId]!,
          arguments: argumentsValue,
          accountId: account.identity.accountId,
          signal: new AbortController().signal,
          observer: { onDispatch: () => undefined },
        });
      await expect(execute({ filter: { deleted: true } })).resolves.toMatchObject({
        result: { outcome: 'success' },
      });
      await expect(execute({ filter: { deleted: false } })).resolves.toMatchObject({
        result: { outcome: 'success' },
      });
      expect(seen).toEqual([
        `${driveOrigin}/v1.0/files?filter%5Bdeleted%5D=1`,
        `${driveOrigin}/v1.0/files`,
      ]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('rejects structural clients and keeps dispatch on the validated transport snapshot', async () => {
    expect(() => createFilesMetadataWorkflowHandlers({} as FilesMetadataService, account)).toThrow(
      /trusted FilesServiceClient/u,
    );

    const root = await makeRoot('snapshot');
    const seen: string[] = [];
    const client = clientWithFetch(root, (input) => {
      seen.push(String(input));
      return Promise.resolve(jsonResponse(file));
    });
    try {
      const handlers = createFilesMetadataWorkflowHandlers(client, account, composed);
      Object.defineProperty(client.transport, 'request', {
        configurable: true,
        value: () => Promise.reject(new Error('mutable transport bypass')),
      });
      const result = await handlers[filesGetOneId]!({
        operation: composed.operations[filesGetOneId]!,
        arguments: { uuid: 'file-uuid' },
        accountId: account.identity.accountId,
        signal: new AbortController().signal,
        observer: { onDispatch: () => undefined },
      });

      expect(result).toMatchObject({ result: { outcome: 'success' }, dispatched: true });
      expect(seen).toEqual([`${driveOrigin}/v1.0/files/file-uuid`]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
