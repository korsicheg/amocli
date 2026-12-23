import { spawnSync } from 'node:child_process';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  createSingleAccountConfig,
  EnvironmentCredentialProvider,
  ExternalTokenFileCredentialProvider,
} from '../../../src/account/index.js';
import { CLI_EXIT_CODES, runCli } from '../../../src/cli/index.js';
import { createFilesServiceClient } from '../../../src/files/client/index.js';
import { SafeHttpTransport } from '../../../src/transport/index.js';

const account = createSingleAccountConfig({ accountId: '12345', subdomain: 'example' });
const driveUrl = 'https://drive.example.amocrm.ru';

describe('compiled CLI stdin smoke', () => {
  it('runs a real structured write dry-run with a fake environment', () => {
    const env = Object.fromEntries(
      Object.entries(process.env).filter(([key]) => !key.toUpperCase().startsWith('AMOCRM_')),
    );
    const result = spawnSync(
      process.execPath,
      ['dist/cli/main.js', 'leads', 'create', '--stdin', '--dry-run'],
      {
        env: {
          ...env,
          AMOCRM_ACCOUNT_ID: '12345',
          AMOCRM_SUBDOMAIN: 'example',
          AMOCRM_TOKEN: 'synthetic-smoke-token',
        },
        input: JSON.stringify({ body: [{ name: 'Windows smoke' }] }),
        encoding: 'utf8',
        timeout: 15_000,
      },
    );
    expect(result.error).toBeUndefined();
    expect(result.status, result.stderr).toBe(0);
    expect(result.stderr).toBe('');
    expect(JSON.parse(result.stdout)).toMatchObject({
      outcome: 'success',
      value: { dryRun: true, readsPerformed: false, wouldDispatch: false },
    });
  });
});

describe.skipIf(process.platform !== 'win32')('Windows file safety', () => {
  it('rejects a token file before transport dispatch', async () => {
    const root = await mkdtemp(join(tmpdir(), 'amocli-win-token-'));
    try {
      const path = join(root, 'token');
      await writeFile(path, 'synthetic-token');
      const credentials = new ExternalTokenFileCredentialProvider(path);
      await expect(credentials.getCredential({ audience: 'crm-service' })).rejects.toThrow(
        'token file must be a regular 0600 file owned by the current user',
      );
      let dispatches = 0;
      const transport = new SafeHttpTransport({
        account,
        credentials,
        fetch: () => {
          dispatches += 1;
          return Promise.resolve(new Response(null, { status: 204 }));
        },
        accountLock: {
          acquire: () =>
            Promise.resolve({
              path: 'test-lock',
              reserveDispatch: () => Promise.resolve(),
              release: () => Promise.resolve(),
            }),
        },
      });
      await expect(
        transport.request({ method: 'GET', path: '/api/v4/account', effect: 'read' }),
      ).rejects.toBeDefined();
      expect(dispatches).toBe(0);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('rejects an input file before invoking the executor', async () => {
    const root = await mkdtemp(join(tmpdir(), 'amocli-win-input-'));
    try {
      const path = join(root, 'input.json');
      await writeFile(path, '{}');
      let dispatches = 0;
      const result = await runCli(['leads', 'list', '--input', path], {
        executor: {
          execute: () => {
            dispatches += 1;
            return Promise.reject(new Error('unexpected dispatch'));
          },
        },
      });
      expect(result.exitCode).toBe(CLI_EXIT_CODES.USAGE);
      expect(result.stderr).toMatch(/owner-readable|symlinks/u);
      expect(dispatches).toBe(0);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('rejects uploads and file downloads before network dispatch', async () => {
    const root = await mkdtemp(join(tmpdir(), 'amocli-win-files-'));
    try {
      const sourcePath = join(root, 'source.bin');
      const destinationPath = join(root, 'destination.bin');
      await writeFile(sourcePath, 'payload');
      let dispatches = 0;
      const client = createFilesServiceClient({
        account,
        credentials: new EnvironmentCredentialProvider('synthetic-token'),
        driveUrl,
        allowedLocalRoot: root,
        fetch: () => {
          dispatches += 1;
          return Promise.resolve(new Response('unexpected'));
        },
      });
      await expect(client.uploadFile({ sourcePath })).rejects.toMatchObject({
        code: 'VALIDATION_ERROR',
        retryability: 'never',
      });
      expect(dispatches).toBe(0);
      await expect(
        client.downloadToFile({ url: `${driveUrl}/download`, destinationPath }),
      ).rejects.toMatchObject({ code: 'VALIDATION_ERROR', retryability: 'never' });
      expect(dispatches).toBe(0);
      expect(await readdir(root)).toEqual(['source.bin']);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
