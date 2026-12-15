import { chmod, mkdir, mkdtemp, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
  AccountLockAdapter,
  AccountFileLock,
  AccountLockCancelledError,
  AccountLockConfigurationError,
  AccountLockLostError,
  ConservativeRateLimiter,
  acquireAccountRunLease,
} from '../../../src/transport/index.js';
import { MAX_ACCOUNT_ID } from '../../../src/contracts/index.js';

const tempParent = join(process.cwd(), 'test-output', 't05-lock');
const tempDirectories: string[] = [];

beforeAll(async () => {
  await mkdir(tempParent, { recursive: true });
});

afterEach(async () => {
  await Promise.all(
    tempDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

describe('SQLite account lock and conservative rate limiting', () => {
  it('uses a bounded canonical account ID in the state filename', () => {
    const accountId = String(MAX_ACCOUNT_ID);
    const directory = join(tempParent, 'bounded');
    const lock = new AccountFileLock(accountId, { directory });

    expect(lock.path).toBe(join(directory, `amocli-account-${accountId}.sqlite`));
    expect(() => new AccountFileLock('01', { directory })).toThrow();
    expect(() => new AccountFileLock(String(MAX_ACCOUNT_ID + 1), { directory })).toThrow();
  });

  it('serializes account sessions and releases the SQLite transaction safely', async () => {
    const directory = await mkdtemp(join(tempParent, 'case-'));
    tempDirectories.push(directory);
    const first = new AccountFileLock('12345', { directory, pollIntervalMs: 2 });
    const second = new AccountFileLock('12345', { directory, pollIntervalMs: 2 });
    const firstLease = await first.acquire();
    let secondAcquired = false;
    const secondLeasePromise = second.acquire().then((lease) => {
      secondAcquired = true;
      return lease;
    });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(secondAcquired).toBe(false);
    await firstLease.release();
    const secondLease = await secondLeasePromise;
    expect(secondAcquired).toBe(true);
    await secondLease.release();
  });

  it('holds a run-wide lease until close and blocks an ordinary account lock', async () => {
    const directory = await mkdtemp(join(tempParent, 'run-lease-'));
    tempDirectories.push(directory);
    const runLease = await acquireAccountRunLease('12345', {
      directory,
      leaseDurationMs: 1_000,
      heartbeatIntervalMs: 100,
      pollIntervalMs: 2,
    });
    const ordinary = new AccountFileLock('12345', { directory, pollIntervalMs: 2 });
    const controller = new AbortController();
    let ordinaryAcquired = false;
    const pending = ordinary.acquire(controller.signal).then((lease) => {
      ordinaryAcquired = true;
      return lease;
    });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(ordinaryAcquired).toBe(false);
    controller.abort();
    await expect(pending).rejects.toBeInstanceOf(AccountLockCancelledError);

    await runLease.close();
    const recovered = await ordinary.acquire();
    await recovered.release();
  });

  it('serializes borrowed request leases and closes the underlying lease exactly once', async () => {
    let releases = 0;
    let activeReservations = 0;
    let maximumActiveReservations = 0;
    const adapter = new AccountLockAdapter(
      '12345',
      {
        path: 'run-lease',
        accountId: '12345',
        reserveDispatch: async () => {
          activeReservations += 1;
          maximumActiveReservations = Math.max(maximumActiveReservations, activeReservations);
          await new Promise((resolve) => setTimeout(resolve, 1));
          activeReservations -= 1;
        },
        cancelReservation: () => Promise.resolve(),
        release: () => ((releases += 1), Promise.resolve()),
      },
      false,
    );
    const first = await adapter.acquire();
    let secondEntered = false;
    const secondPromise = adapter.acquire().then((lease) => {
      secondEntered = true;
      return lease;
    });
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(secondEntered).toBe(false);
    await Promise.all([first.reserveDispatch?.(1), first.reserveDispatch?.(1)]);
    expect(maximumActiveReservations).toBe(1);
    await first.release();
    const second = await secondPromise;
    await second.release();
    expect(releases).toBe(0);

    const close = adapter.close();
    expect(adapter.close()).toBe(close);
    await close;
    expect(releases).toBe(1);
    await expect(adapter.acquire()).rejects.toBeInstanceOf(AccountLockCancelledError);
    expect(
      () =>
        new AccountLockAdapter(
          '12345',
          { path: 'wrong-account', accountId: '67890', release: () => Promise.resolve() },
          false,
        ),
    ).toThrow(AccountLockConfigurationError);
  });

  it('creates schema-versioned DELETE-journal owner-only state', async () => {
    const directory = await mkdtemp(join(tempParent, 'case-'));
    tempDirectories.push(directory);
    const lock = new AccountFileLock('12345', { directory });
    const lease = await lock.acquire();
    await lease.release();
    const metadata = await stat(lock.path);
    expect(metadata.mode & 0o077).toBe(0);
    const database = new DatabaseSync(lock.path, { readOnly: true });
    const version = database
      .prepare('SELECT version FROM schema_version WHERE singleton = 1')
      .get() as {
      readonly version: number;
    };
    const journalMode = database.prepare('PRAGMA journal_mode').get() as {
      readonly journal_mode: string;
    };
    expect(version.version).toBe(2);
    expect(journalMode.journal_mode.toLowerCase()).toBe('delete');
    database.close();
    expect(await readdir(directory)).toContain('amocli-account-12345.sqlite');
    expect(await readdir(directory)).not.toContain('amocli-account-12345.sqlite-wal');
  });

  it('does not hold a SQLite write lock while a lease is held', async () => {
    const directory = await mkdtemp(join(tempParent, 'case-'));
    tempDirectories.push(directory);
    const lock = new AccountFileLock('12345', { directory });
    const lease = await lock.acquire();
    const database = new DatabaseSync(lock.path, { timeout: 25 });
    const started = Date.now();
    database.exec('BEGIN IMMEDIATE');
    const row = database
      .prepare('SELECT singleton FROM account_state WHERE singleton = 1')
      .get() as {
      readonly singleton: number;
    };
    database.exec('COMMIT');
    database.close();
    expect(row.singleton).toBe(1);
    expect(Date.now() - started).toBeLessThan(100);
    await lease.release();
  });

  it('heartbeats a lease without holding a database transaction', async () => {
    const directory = await mkdtemp(join(tempParent, 'case-'));
    tempDirectories.push(directory);
    let now = 0;
    let releasePoll: (() => void) | undefined;
    let pollingStarted!: () => void;
    const pollStarted = new Promise<void>((resolve) => {
      pollingStarted = resolve;
    });
    const sleep = (): Promise<void> => {
      pollingStarted();
      return new Promise<void>((resolve) => {
        releasePoll = resolve;
      });
    };
    const first = new AccountFileLock('12345', {
      directory,
      leaseDurationMs: 40,
      heartbeatIntervalMs: 10,
      pollIntervalMs: 2,
      now: () => now,
      sleep,
    });
    const second = new AccountFileLock('12345', {
      directory,
      pollIntervalMs: 2,
      now: () => now,
      sleep,
    });
    const firstLease = await first.acquire();
    let secondAcquired = false;
    const pending = second.acquire().then((lease) => {
      secondAcquired = true;
      return lease;
    });
    await pollStarted;
    now = 40;
    await firstLease.heartbeat?.();
    expect(secondAcquired).toBe(false);
    await firstLease.release();
    releasePoll?.();
    const secondLease = await pending;
    await secondLease.release();
  });

  it('allows a matching owner to heartbeat at exact lease expiry', async () => {
    const directory = await mkdtemp(join(tempParent, 'case-'));
    tempDirectories.push(directory);
    let now = 0;
    const first = new AccountFileLock('12345', {
      directory,
      leaseDurationMs: 10,
      now: () => now,
    });
    const second = new AccountFileLock('12345', {
      directory,
      now: () => now,
      sleep: () => Promise.reject(new Error('stop polling')),
    });
    const firstLease = await first.acquire();
    now = 10;
    await firstLease.heartbeat?.();
    await expect(second.acquire()).rejects.toBeInstanceOf(AccountLockCancelledError);
    await firstLease.release();
  });

  it('does not let an expired owner heartbeat over a successor', async () => {
    const directory = await mkdtemp(join(tempParent, 'case-'));
    tempDirectories.push(directory);
    let now = 0;
    const options = {
      directory,
      leaseDurationMs: 10,
      pollIntervalMs: 1,
      now: () => now,
      sleep: () => Promise.resolve(),
    };
    const first = new AccountFileLock('12345', options);
    const second = new AccountFileLock('12345', options);
    const firstLease = await first.acquire();
    now = 10;
    const secondLease = await second.acquire();
    await expect(firstLease.heartbeat?.()).rejects.toBeInstanceOf(AccountLockLostError);
    await secondLease.release();
  });

  it('cancels a contended acquisition without disturbing the current transaction', async () => {
    const directory = await mkdtemp(join(tempParent, 'case-'));
    tempDirectories.push(directory);
    const first = new AccountFileLock('12345', { directory, pollIntervalMs: 2 });
    const second = new AccountFileLock('12345', { directory, pollIntervalMs: 2 });
    const firstLease = await first.acquire();
    const controller = new AbortController();
    const pending = second.acquire(controller.signal);
    controller.abort();
    await expect(pending).rejects.toBeInstanceOf(AccountLockCancelledError);
    await firstLease.release();
    const recovered = await second.acquire();
    await recovered.release();
  });

  it('bounds busy timeout while waiting on an existing SQLite transaction', async () => {
    const directory = await mkdtemp(join(tempParent, 'case-'));
    tempDirectories.push(directory);
    const first = new AccountFileLock('12345', { directory, busyTimeoutMs: 2, pollIntervalMs: 2 });
    const second = new AccountFileLock('12345', { directory, busyTimeoutMs: 2, pollIntervalMs: 2 });
    const firstLease = await first.acquire();
    const controller = new AbortController();
    const pending = second.acquire(controller.signal);
    await new Promise((resolve) => setTimeout(resolve, 8));
    controller.abort();
    await expect(pending).rejects.toBeInstanceOf(AccountLockCancelledError);
    await firstLease.release();
  });

  it('recovers after a connection closes with an open transaction', async () => {
    const directory = await mkdtemp(join(tempParent, 'case-'));
    tempDirectories.push(directory);
    const first = new AccountFileLock('12345', { directory });
    const firstLease = await first.acquire();
    await firstLease.release();
    const database = new DatabaseSync(first.path, { timeout: 5 });
    database.exec('BEGIN IMMEDIATE');
    database.close();
    const recovered = await first.acquire();
    await recovered.release();
  });

  it('rolls back a cancelled cadence reservation', async () => {
    const directory = await mkdtemp(join(tempParent, 'case-'));
    tempDirectories.push(directory);
    const lock = new AccountFileLock('12345', { directory, pollIntervalMs: 1 });
    const first = await lock.acquire();
    const controller = new AbortController();
    controller.abort();
    await expect(first.reserveDispatch?.(10, controller.signal)).rejects.toBeInstanceOf(
      AccountLockCancelledError,
    );
    await first.release();
    const second = await lock.acquire();
    const sleeps: number[] = [];
    const scheduled = new AccountFileLock('12345', {
      directory,
      now: () => 0,
      sleep: (milliseconds) => {
        sleeps.push(milliseconds);
        return Promise.resolve();
      },
    });
    await second.release();
    const third = await scheduled.acquire();
    await third.reserveDispatch?.(10);
    await third.release();
    expect(sleeps).toEqual([]);
  });

  it('keeps five hundred acquisitions bounded to one database state file', async () => {
    const directory = await mkdtemp(join(tempParent, 'case-'));
    tempDirectories.push(directory);
    let now = 0;
    const lock = new AccountFileLock('12345', {
      directory,
      now: () => now,
      sleep: (milliseconds) => {
        now += milliseconds;
        return Promise.resolve();
      },
    });
    for (let index = 0; index < 500; index += 1) {
      const lease = await lock.acquire();
      await lease.reserveDispatch?.(1);
      await lease.release();
    }
    const artifacts = await readdir(directory);
    expect(artifacts).toEqual(['amocli-account-12345.sqlite']);
  }, 20_000);

  it('persists cadence atomically across leases', async () => {
    const directory = await mkdtemp(join(tempParent, 'case-'));
    tempDirectories.push(directory);
    let now = 0;
    const waits: number[] = [];
    const options = {
      directory,
      now: () => now,
      sleep: (milliseconds: number) => {
        waits.push(milliseconds);
        now += milliseconds;
        return Promise.resolve();
      },
    };
    const first = new AccountFileLock('12345', options);
    const second = new AccountFileLock('12345', options);
    const firstLease = await first.acquire();
    await firstLease.reserveDispatch?.(100);
    await firstLease.release();
    const secondLease = await second.acquire();
    await secondLease.reserveDispatch?.(100);
    await secondLease.release();
    expect(waits.at(-1)).toBeGreaterThanOrEqual(100);
  });

  it('rejects malformed state files and insecure permissions', async () => {
    const directory = await mkdtemp(join(tempParent, 'case-'));
    tempDirectories.push(directory);
    const path = join(directory, 'amocli-account-12345.sqlite');
    await writeFile(path, 'not sqlite', { mode: 0o600 });
    const malformed = new AccountFileLock('12345', { directory });
    await expect(malformed.acquire()).rejects.toBeTruthy();
    await rm(path, { force: true });
    await writeFile(path, '', { mode: 0o644 });
    await chmod(path, 0o644);
    await expect(new AccountFileLock('12345', { directory }).acquire()).rejects.toBeInstanceOf(
      AccountLockConfigurationError,
    );
  });

  it('keeps the aggregate fallback request rate below seven per second', async () => {
    let now = 0;
    const waits: number[] = [];
    const limiter = new ConservativeRateLimiter({
      maxRequestsPerSecond: 6,
      now: () => now,
      sleep: (milliseconds) => {
        waits.push(milliseconds);
        now += milliseconds;
        return Promise.resolve();
      },
    });
    await limiter.acquire();
    await limiter.acquire();
    await limiter.acquire();
    expect(limiter.maxRequestsPerSecond).toBeLessThan(7);
    expect(waits[0]).toBeGreaterThan(0);
    expect(waits[1]).toBeGreaterThan(0);
  });
});
