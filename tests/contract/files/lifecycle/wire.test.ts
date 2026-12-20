import { appendFile, chmod, mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createSingleAccountConfig } from '../../../../src/account/index.js';
import type { CredentialProvider } from '../../../../src/contracts/index.js';
import {
  createFilesServiceClient,
  type FilesServiceClient,
} from '../../../../src/files/client/index.js';
import {
  filesDeleteId,
  filesUploadSessionId,
  composeFilesLifecycleRegistry,
  createFilesLifecycleWorkflowHandlers,
} from '../../../../src/operations/files/lifecycle/index.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import type { FetchImplementation } from '../../../../src/transport/client.js';

const account = createSingleAccountConfig({ accountId: '12345', subdomain: 'example' });
const driveOrigin = 'https://drive.example.amocrm.ru';
const composed = composeFilesLifecycleRegistry(generatedRegistry);

const credentials: CredentialProvider = {
  describe: () => ({
    providerType: 'out-of-band',
    name: 'files-lifecycle-test',
    audiences: ['crm-service'],
  }),
  getCredential: ({ audience }) =>
    Promise.resolve({ audience, scheme: 'bearer', secret: 'files-lifecycle-test-secret' }),
};

async function makeRoot(prefix: string): Promise<string> {
  const base = join(process.cwd(), 'test-output', 'files-lifecycle');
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
    allowedLocalRoot: root,
    fetch: fetchImplementation,
    lockDirectory: root,
  });
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('Files lifecycle workflow wire contract', () => {
  it('requires a fixed trusted root and never infers or accepts a caller root', async () => {
    const root = await makeRoot('fixed-root');
    const client = clientWithFetch(root, () => Promise.resolve(jsonResponse({ result: true })));
    try {
      expect(() => createFilesLifecycleWorkflowHandlers(client, account, composed)).toThrow(
        /fixed trusted allowedLocalRoot/u,
      );
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('streams session parts without buffering the source and validates same-origin continuation', async () => {
    const root = await makeRoot('upload');
    const sourcePath = join(root, 'report.bin');
    await writeFile(sourcePath, Buffer.from('abcdef'));
    const seen: Array<{ readonly url: string; readonly body: Uint8Array | string | undefined }> =
      [];
    const client = clientWithFetch(root, (input, init) => {
      const body = init?.body;
      seen.push({
        url: String(input),
        body:
          typeof body === 'string'
            ? body
            : body instanceof Uint8Array
              ? new Uint8Array(body)
              : undefined,
      });
      if (seen.length === 1) {
        return Promise.resolve(jsonResponse({ upload_url: '/v1.0/upload/one', max_part_size: 3 }));
      }
      if (seen.length === 2) {
        return Promise.resolve(jsonResponse({ next_url: '/v1.0/upload/two' }));
      }
      return Promise.resolve(
        jsonResponse({ uuid: 'uploaded-file', version_uuid: 'uploaded-version' }),
      );
    });
    try {
      const handlers = createFilesLifecycleWorkflowHandlers(client, account, composed, {
        allowedLocalRoot: root,
      });
      let dispatches = 0;
      const result = await handlers[filesUploadSessionId]!({
        operation: composed.operations[filesUploadSessionId]!,
        arguments: {
          source_path: sourcePath,
          content_type: 'application/octet-stream',
        },
        accountId: account.identity.accountId,
        signal: new AbortController().signal,
        observer: { onDispatch: () => (dispatches += 1) },
      });

      expect(result).toMatchObject({
        dispatched: true,
        result: {
          outcome: 'success',
          value: {
            file: { uuid: 'uploaded-file', version_uuid: 'uploaded-version' },
            bytes_uploaded: 6,
            parts: 2,
          },
        },
      });
      expect(dispatches).toBe(1);
      expect(seen.map(({ url }) => url)).toEqual([
        `${driveOrigin}/v1.0/sessions`,
        `${driveOrigin}/v1.0/upload/one`,
        `${driveOrigin}/v1.0/upload/two`,
      ]);
      expect(JSON.parse(String(seen[0]?.body))).toMatchObject({
        file_name: 'report.bin',
        file_size: 6,
        content_type: 'application/octet-stream',
      });
      expect(seen[1]?.body).toEqual(new Uint8Array([97, 98, 99]));
      expect(seen[2]?.body).toEqual(new Uint8Array([100, 101, 102]));
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('uses an immutable transport snapshot and rejects arbitrary continuation origins', async () => {
    const root = await makeRoot('snapshot');
    const sourcePath = join(root, 'one.bin');
    await writeFile(sourcePath, Buffer.from('a'));
    let calls = 0;
    const client = clientWithFetch(root, () => {
      calls += 1;
      return Promise.resolve(
        jsonResponse(
          calls === 1
            ? { upload_url: '/v1.0/upload/one', max_part_size: 4 }
            : { uuid: 'uploaded-file', version_uuid: 'uploaded-version' },
        ),
      );
    });
    try {
      const handlers = createFilesLifecycleWorkflowHandlers(client, account, composed, {
        allowedLocalRoot: root,
      });
      Object.defineProperty(client.transport, 'request', {
        configurable: true,
        value: () => Promise.reject(new Error('mutable transport bypass')),
      });
      const result = await handlers[filesUploadSessionId]!({
        operation: composed.operations[filesUploadSessionId]!,
        arguments: { source_path: sourcePath },
        accountId: account.identity.accountId,
        signal: new AbortController().signal,
        observer: { onDispatch: () => undefined },
      });
      expect(result).toMatchObject({ result: { outcome: 'success' } });
      expect(calls).toBe(2);

      const invalidClient = clientWithFetch(root, (input) => {
        if (String(input).endsWith('/sessions')) {
          return Promise.resolve(
            jsonResponse({ upload_url: 'https://evil.example/upload', max_part_size: 4 }),
          );
        }
        return Promise.resolve(
          jsonResponse({ uuid: 'uploaded-file', version_uuid: 'uploaded-version' }),
        );
      });
      const invalidHandlers = createFilesLifecycleWorkflowHandlers(
        invalidClient,
        account,
        composed,
        { allowedLocalRoot: root },
      );
      const invalid = await invalidHandlers[filesUploadSessionId]!({
        operation: composed.operations[filesUploadSessionId]!,
        arguments: { source_path: sourcePath },
        accountId: account.identity.accountId,
        signal: new AbortController().signal,
        observer: { onDispatch: () => undefined },
      });
      expect(invalid).toMatchObject({
        dispatched: true,
        result: {
          outcome: 'error',
          error: { code: 'UNKNOWN_OUTCOME', retryability: 'after-reconciliation' },
        },
      });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('detects source growth during session creation and returns an unknown outcome', async () => {
    const root = await makeRoot('growth');
    const sourcePath = join(root, 'growing.bin');
    await writeFile(sourcePath, Buffer.from('abc'));
    let requests = 0;
    const client = clientWithFetch(root, (input) => {
      requests += 1;
      if (String(input).endsWith('/sessions')) {
        return appendFile(sourcePath, Buffer.from('d')).then(() =>
          jsonResponse({ upload_url: '/v1.0/upload/one', max_part_size: 4 }),
        );
      }
      return Promise.resolve(
        jsonResponse({ uuid: 'uploaded-file', version_uuid: 'uploaded-version' }),
      );
    });
    try {
      const handlers = createFilesLifecycleWorkflowHandlers(client, account, composed, {
        allowedLocalRoot: root,
      });
      const result = await handlers[filesUploadSessionId]!({
        operation: composed.operations[filesUploadSessionId]!,
        arguments: { source_path: sourcePath },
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

  it('detects same-size source overwrite between bounded chunks', async () => {
    const root = await makeRoot('overwrite');
    const sourcePath = join(root, 'overwrite.bin');
    await writeFile(sourcePath, Buffer.from('abcdef'));
    let requests = 0;
    const client = clientWithFetch(root, (input) => {
      requests += 1;
      if (String(input).endsWith('/sessions')) {
        return Promise.resolve(jsonResponse({ upload_url: '/v1.0/upload/one', max_part_size: 3 }));
      }
      if (requests === 2) {
        return writeFile(sourcePath, Buffer.from('uvwxyz')).then(() =>
          jsonResponse({ next_url: '/v1.0/upload/two' }),
        );
      }
      return Promise.resolve(
        jsonResponse({ uuid: 'uploaded-file', version_uuid: 'uploaded-version' }),
      );
    });
    try {
      const handlers = createFilesLifecycleWorkflowHandlers(client, account, composed, {
        allowedLocalRoot: root,
      });
      const result = await handlers[filesUploadSessionId]!({
        operation: composed.operations[filesUploadSessionId]!,
        arguments: { source_path: sourcePath },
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
      expect(requests).toBe(2);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('requires a supplied file_uuid to match the terminal file identity', async () => {
    const root = await makeRoot('uuid-match');
    const sourcePath = join(root, 'uuid.bin');
    await writeFile(sourcePath, Buffer.from('a'));
    const client = clientWithFetch(root, (input) =>
      Promise.resolve(
        String(input).endsWith('/sessions')
          ? jsonResponse({ upload_url: '/v1.0/upload/one', max_part_size: 4 })
          : jsonResponse({ uuid: 'different-file', version_uuid: 'different-version' }, 200),
      ),
    );
    try {
      const handlers = createFilesLifecycleWorkflowHandlers(client, account, composed, {
        allowedLocalRoot: root,
      });
      const result = await handlers[filesUploadSessionId]!({
        operation: composed.operations[filesUploadSessionId]!,
        arguments: { source_path: sourcePath, file_uuid: 'expected-file' },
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
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('sends the authoritative UUID-only batch and never retries an ambiguous delete', async () => {
    const root = await makeRoot('delete');
    let requests = 0;
    const seen: Array<{ readonly url: string; readonly body: string | undefined }> = [];
    const client = clientWithFetch(root, (input, init) => {
      requests += 1;
      seen.push({
        url: String(input),
        body: typeof init?.body === 'string' ? init.body : undefined,
      });
      return Promise.reject(new Error('connection closed after dispatch'));
    });
    try {
      const handlers = createFilesLifecycleWorkflowHandlers(client, account, composed, {
        allowedLocalRoot: root,
      });
      const result = await handlers[filesDeleteId]!({
        operation: composed.operations[filesDeleteId]!,
        arguments: { body: [{ uuid: 'file-one' }, { uuid: 'file-two' }] },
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
      expect(seen).toEqual([
        {
          url: `${driveOrigin}/v1.0/files`,
          body: '[{"uuid":"file-one"},{"uuid":"file-two"}]',
        },
      ]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
