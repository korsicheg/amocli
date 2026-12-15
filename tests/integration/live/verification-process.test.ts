import { createHash } from 'node:crypto';
import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { spawn, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { AccountFileLock } from '../../../src/transport/account-lock.js';

const repositoryRoot = fileURLToPath(new URL('../../..', import.meta.url));
const distTransport = pathToFileURL(join(repositoryRoot, 'dist/transport/index.js')).href;
const distRuntime = pathToFileURL(join(repositoryRoot, 'dist/runtime/index.js')).href;
const accountId = '987654321';
const subdomain = 'verification';
const fakeToken = 'live-verification-process-test-token-only';
type ReceiptReservation = {
  readonly path: string;
  readonly handle: {
    writeFile(content: string, encoding: string): Promise<void>;
    sync(): Promise<void>;
    close(): Promise<void>;
  };
};
type HarnessReceipt = {
  readonly status: string;
  readonly steps: readonly unknown[];
  readonly residuals: readonly unknown[];
  readonly cleanupFailure?: unknown;
};
type LiveModule = {
  readonly main: (args: readonly string[]) => Promise<void>;
  readonly validateOwnedDirectory: (
    path: string,
    options?: { readonly trustedRoot?: string; readonly createMissing?: boolean },
  ) => Promise<string>;
  readonly reserveReceipt: (
    path: string,
    options?: { readonly trustedRoot?: string },
  ) => Promise<ReceiptReservation>;
  readonly writeReservedReceipt: (
    reservation: ReceiptReservation,
    content: string,
  ) => Promise<void>;
  readonly closeReservedReceipt: (reservation: ReceiptReservation) => Promise<void>;
  readonly finalizeLiveReceipt: (options: {
    readonly receipt: HarnessReceipt;
    readonly runDirectory: string;
    readonly removeDirectory: (
      path: string,
      options: { readonly recursive: boolean; readonly force: boolean },
    ) => Promise<void>;
    readonly reservation: ReceiptReservation;
    readonly manifestHash: string;
    readonly acknowledgedManifestHash: string;
    readonly recognizedSecrets?: readonly string[];
  }) => Promise<HarnessReceipt>;
};
// @ts-expect-error scripts/live is intentionally not part of the shipped TypeScript program.
const liveModule = (await import('../../../scripts/live/verification.mjs')) as LiveModule;
const children: ReturnType<typeof spawn>[] = [];
const temporaryDirectories: string[] = [];

async function waitForOutput(child: ReturnType<typeof spawn>, expected: string): Promise<void> {
  const stdout = child.stdout;
  if (stdout === null) throw new Error('child stdout was not piped');
  await new Promise<void>((resolve, reject) => {
    const onData: (chunk: Buffer) => void = (chunk: Buffer): void => {
      if (chunk.toString().includes(expected)) {
        stdout.off('data', onData);
        resolve();
      }
    };
    stdout.on('data', onData);
    child.once('error', reject);
    child.once('exit', (code) => {
      if (code !== null && code !== 0) reject(new Error(`child exited with ${code}`));
    });
  });
}

async function repositoryTempDirectory(prefix: string): Promise<string> {
  const directory = await mkdtemp(join(repositoryRoot, prefix));
  await chmod(directory, 0o700);
  temporaryDirectories.push(directory);
  return directory;
}

afterEach(async () => {
  for (const child of children.splice(0)) {
    if (child.exitCode !== null) continue;
    child.kill('SIGTERM');
    await new Promise<void>((resolve) => child.once('exit', () => resolve()));
  }
  await Promise.all(
    temporaryDirectories.splice(0).map((path) => rm(path, { recursive: true, force: true })),
  );
});

describe('Live shared account run lease process boundary', () => {
  beforeAll(() => {
    const result = spawnSync(
      process.execPath,
      ['node_modules/typescript/bin/tsc', '-p', 'tsconfig.build.json'],
      {
        cwd: repositoryRoot,
        stdio: 'inherit',
      },
    );
    expect(result.status).toBe(0);
  });

  it('refuses a preexisting receipt before credential access or executor creation', async () => {
    const directory = await repositoryTempDirectory('live-verification-receipt-existing-');
    const receiptPath = join(directory, 'receipt.json');
    await writeFile(receiptPath, '{}\n', { encoding: 'utf8', mode: 0o600 });
    const manifestBytes = await readFile(
      join(repositoryRoot, 'scripts/live/manifest.example.json'),
    );
    const manifestHash = createHash('sha256').update(manifestBytes).digest('hex');
    await expect(
      liveModule.main([
        '--execute',
        '--manifest',
        join(repositoryRoot, 'scripts/live/manifest.example.json'),
        '--manifest-sha256',
        manifestHash,
        '--receipt',
        receiptPath,
      ]),
    ).rejects.toMatchObject({ code: 'LIVE_RECEIPT_EXISTS' });
  });

  it('rejects intermediate and final symlinks in canonical owned paths', async () => {
    const directory = await repositoryTempDirectory('live-verification-path-security-');
    const target = join(directory, 'target');
    await mkdir(target, { mode: 0o700 });
    const intermediate = join(directory, 'intermediate');
    await symlink(target, intermediate);
    await expect(
      liveModule.validateOwnedDirectory(join(intermediate, 'child'), {
        trustedRoot: repositoryRoot,
        createMissing: true,
      }),
    ).rejects.toMatchObject({ code: 'LIVE_PATH_UNTRUSTED' });

    const final = join(directory, 'final');
    await symlink(target, final);
    await expect(
      liveModule.validateOwnedDirectory(final, { trustedRoot: repositoryRoot }),
    ).rejects.toMatchObject({ code: 'LIVE_PATH_UNTRUSTED' });
    await expect(
      liveModule.reserveReceipt(final, { trustedRoot: repositoryRoot }),
    ).rejects.toMatchObject({ code: 'LIVE_PATH_UNTRUSTED' });
  });

  it('persists an unresolved possibly-created receipt through its reserved handle', async () => {
    const directory = await repositoryTempDirectory('live-verification-receipt-unknown-');
    const receiptPath = join(directory, 'receipt.json');
    const reservation = await liveModule.reserveReceipt(receiptPath, {
      trustedRoot: repositoryRoot,
    });
    try {
      await liveModule.writeReservedReceipt(
        reservation,
        `${JSON.stringify({
          status: 'failed',
          residuals: [{ kind: 'customer-segment', unresolved: true, possiblyCreated: true }],
        })}\n`,
      );
    } finally {
      await liveModule.closeReservedReceipt(reservation);
    }
    const persisted = JSON.parse(await readFile(receiptPath, 'utf8')) as {
      readonly status: string;
      readonly residuals: readonly {
        readonly unresolved: boolean;
        readonly possiblyCreated: boolean;
      }[];
    };
    expect(persisted).toEqual({
      status: 'failed',
      residuals: [{ kind: 'customer-segment', unresolved: true, possiblyCreated: true }],
    });
  });

  it('writes the final receipt even when temporary-directory cleanup fails', async () => {
    const calls: string[] = [];
    let content = '';
    const reservation: ReceiptReservation = {
      path: '/trusted/receipt.json',
      handle: {
        writeFile: (value) => {
          calls.push('write');
          content = value;
          return Promise.resolve();
        },
        sync: () => {
          calls.push('sync');
          return Promise.resolve();
        },
        close: () => {
          calls.push('close');
          return Promise.resolve();
        },
      },
    };
    const finalReceipt = await liveModule.finalizeLiveReceipt({
      receipt: {
        status: 'failed',
        steps: [{ operationId: 'preserved-step' }],
        residuals: [{ unresolved: true, possiblyCreated: true }],
      },
      runDirectory: '/trusted/run-directory',
      removeDirectory: () => {
        calls.push('rm');
        return Promise.reject(new Error('cleanup-secret'));
      },
      reservation,
      manifestHash: 'manifest-hash',
      acknowledgedManifestHash: 'manifest-hash',
      recognizedSecrets: ['cleanup-secret'],
    });
    expect(calls).toEqual(['rm', 'write', 'sync', 'close']);
    expect(finalReceipt.status).toBe('failed');
    expect(finalReceipt.steps).toEqual([{ operationId: 'preserved-step' }]);
    expect(finalReceipt.residuals).toHaveLength(2);
    expect(finalReceipt.cleanupFailure).toEqual({
      code: 'LIVE_TEMP_CLEANUP_FAILED',
      message: '[REDACTED]',
    });
    expect(content).not.toContain('cleanup-secret');
  });

  it('blocks an ordinary AccountFileLock while a borrowed runtime owns the run lease', async () => {
    const stateDirectory = await mkdtemp(
      join(await realpath(tmpdir()), 'live-verification-process-'),
    );
    await chmod(stateDirectory, 0o700);
    temporaryDirectories.push(stateDirectory);
    const child = spawn(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `import { acquireAccountRunLease, createAccountLockAdapter } from ${JSON.stringify(distTransport)}; import { createRuntime } from ${JSON.stringify(distRuntime)}; const stateDirectory = ${JSON.stringify(stateDirectory)}; const lease = await acquireAccountRunLease(${JSON.stringify(accountId)}, { directory: stateDirectory, leaseDurationMs: 1000 }); try { await createRuntime({ environment: { AMOCRM_ACCOUNT_ID: ${JSON.stringify(accountId)}, AMOCRM_SUBDOMAIN: ${JSON.stringify(subdomain)}, AMOCRM_TOKEN: ${JSON.stringify(fakeToken)}, AMOCRM_STATE_DIR: stateDirectory }, stateDirectory, lockDirectory: stateDirectory, accountLock: createAccountLockAdapter(lease) }); process.stdout.write('borrowed-runtime-held\\n'); await new Promise((resolve) => setTimeout(resolve, 240)); } finally { await lease.close(); }`,
      ],
      { cwd: repositoryRoot, stdio: ['ignore', 'pipe', 'pipe'] },
    );
    children.push(child);
    await waitForOutput(child, 'borrowed-runtime-held');

    const ordinary = new AccountFileLock(accountId, {
      directory: stateDirectory,
      pollIntervalMs: 10,
      leaseDurationMs: 1000,
    });
    let acquired = false;
    const acquirePromise = ordinary.acquire().then((lease) => {
      acquired = true;
      return lease;
    });
    await new Promise((resolve) => setTimeout(resolve, 70));
    expect(acquired).toBe(false);
    const lease = await acquirePromise;
    await lease.release();
    if (child.exitCode === null) {
      await new Promise<void>((resolve, reject) => {
        child.once('exit', (code) =>
          code === 0 ? resolve() : reject(new Error(`child exited with ${code}`)),
        );
      });
    } else {
      expect(child.exitCode).toBe(0);
    }
  }, 10_000);
});
