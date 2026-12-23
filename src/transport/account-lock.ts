import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { chmod, lstat, mkdir, open, realpath, type FileHandle } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { AccountIdSchema, type AccountId } from '../contracts/index.js';

export interface AccountLockLease {
  readonly path: string;
  readonly accountId?: AccountId;
  readonly heartbeat?: (signal?: AbortSignal) => Promise<void>;
  readonly heartbeatIntervalMs?: number;
  readonly reserveDispatch?: (intervalMs: number, signal?: AbortSignal) => Promise<void>;
  readonly cancelReservation?: () => Promise<void>;
  release(signal?: AbortSignal): Promise<void>;
}

export interface AccountLockOptions {
  readonly directory: string;
  readonly pollIntervalMs?: number;
  readonly busyTimeoutMs?: number;
  readonly leaseDurationMs?: number;
  readonly heartbeatIntervalMs?: number;
  readonly transactionTimeoutMs?: number;
  readonly now?: () => number;
  readonly sleep?: (milliseconds: number, signal?: AbortSignal) => Promise<void>;
}

export type AccountRunLeaseOptions = AccountLockOptions & {
  readonly signal?: AbortSignal;
};

export class AccountLockConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AccountLockConfigurationError';
  }
}

export class AccountLockCancelledError extends Error {
  constructor() {
    super('account lock acquisition was cancelled');
    this.name = 'AccountLockCancelledError';
  }
}

export class AccountLockLostError extends Error {
  constructor() {
    super('account lock ownership was lost');
    this.name = 'AccountLockLostError';
  }
}

type DatabaseRow = Record<string, unknown>;
type StateRow = {
  readonly ownerToken: string | null;
  readonly leaseExpiresAt: number;
  readonly nextDispatchAt: number;
  readonly reservationToken: string | null;
  readonly reservationBase: number | null;
  readonly reservationValue: number | null;
  readonly reservationVersion: number;
};
type Reservation = {
  readonly version: number;
  readonly base: number;
  readonly value: number;
};
type PathIdentity = {
  readonly device: number;
  readonly inode: number;
};

const SCHEMA_VERSION = 2;
const DEFAULT_BUSY_TIMEOUT_MS = 25;
const DEFAULT_POLL_INTERVAL_MS = 5;
const DEFAULT_LEASE_DURATION_MS = 5_000;
const DEFAULT_TRANSACTION_TIMEOUT_MS = 10_000;
const TRUST_BOUNDARY_SUFFIX =
  '; same-user replacement races are outside the application threat model';

function abortReason(): Error {
  return new AccountLockCancelledError();
}

function defaultSleep(milliseconds: number, signal?: AbortSignal): Promise<void> {
  if (milliseconds <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, milliseconds);
    const abort = (): void => {
      clearTimeout(timer);
      reject(abortReason());
    };
    if (signal?.aborted) {
      clearTimeout(timer);
      reject(abortReason());
      return;
    }
    signal?.addEventListener('abort', abort, { once: true });
  });
}

function currentUid(): number | undefined {
  return typeof process.getuid === 'function' ? process.getuid() : undefined;
}

/** Windows has no POSIX modes: Node reports 0666 there whatever the file's access rules say. */
function modeDiffers(mode: number, mask: number, expected: number): boolean {
  return process.platform !== 'win32' && (mode & mask) !== expected;
}

function isBusyError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const record = error as Record<string, unknown>;
  const code = record['code'];
  if (code === 'SQLITE_BUSY' || code === 'SQLITE_LOCKED') return true;
  const errcode = record['errcode'] ?? record['errno'] ?? record['sqliteCode'];
  if (typeof errcode === 'number' && (errcode === 5 || errcode === 6)) return true;
  if (typeof errcode === 'bigint' && (errcode === 5n || errcode === 6n)) return true;
  return (
    error instanceof Error &&
    /(?:database (?:is|table|schema) locked|SQLITE_(?:BUSY|LOCKED))/iu.test(error.message)
  );
}

function isAlreadyExists(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'EEXIST';
}

function isMissingPathError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT';
}

function rowNumber(row: DatabaseRow | undefined, key: string): number | null {
  const value = row?.[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function rowText(row: DatabaseRow | undefined, key: string): string | null {
  const value = row?.[key];
  return typeof value === 'string' ? value : null;
}

function changesCount(value: unknown): number {
  if (typeof value !== 'object' || value === null || !('changes' in value)) return 0;
  const changes = value.changes;
  return typeof changes === 'bigint' ? Number(changes) : typeof changes === 'number' ? changes : 0;
}

export class AccountFileLock {
  readonly #accountId: AccountId;
  readonly #directory: string;
  readonly #statePath: string;
  readonly #journalPath: string;
  readonly #walPath: string;
  readonly #shmPath: string;
  readonly #pollIntervalMs: number;
  readonly #busyTimeoutMs: number;
  readonly #leaseDurationMs: number;
  readonly #heartbeatIntervalMs: number;
  readonly #transactionTimeoutMs: number;
  readonly #now: () => number;
  readonly #sleep: (milliseconds: number, signal?: AbortSignal) => Promise<void>;

  constructor(accountId: unknown, options: AccountLockOptions) {
    this.#accountId = AccountIdSchema.parse(accountId);
    if (options.directory.length === 0)
      throw new AccountLockConfigurationError('lock state directory is required');
    this.#directory = resolve(options.directory);
    this.#statePath = join(this.#directory, `amocli-account-${this.#accountId}.sqlite`);
    this.#journalPath = `${this.#statePath}-journal`;
    this.#walPath = `${this.#statePath}-wal`;
    this.#shmPath = `${this.#statePath}-shm`;
    this.#pollIntervalMs = options.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS;
    this.#busyTimeoutMs = options.busyTimeoutMs ?? DEFAULT_BUSY_TIMEOUT_MS;
    this.#leaseDurationMs = options.leaseDurationMs ?? DEFAULT_LEASE_DURATION_MS;
    this.#heartbeatIntervalMs =
      options.heartbeatIntervalMs ?? Math.max(50, Math.floor(this.#leaseDurationMs / 3));
    this.#transactionTimeoutMs = options.transactionTimeoutMs ?? DEFAULT_TRANSACTION_TIMEOUT_MS;
    if (!Number.isSafeInteger(this.#pollIntervalMs) || this.#pollIntervalMs <= 0) {
      throw new AccountLockConfigurationError('SQLite poll interval must be positive');
    }
    if (!Number.isSafeInteger(this.#busyTimeoutMs) || this.#busyTimeoutMs <= 0) {
      throw new AccountLockConfigurationError('SQLite busy timeout must be positive');
    }
    if (!Number.isSafeInteger(this.#leaseDurationMs) || this.#leaseDurationMs <= 0) {
      throw new AccountLockConfigurationError('SQLite lease duration must be positive');
    }
    if (!Number.isSafeInteger(this.#heartbeatIntervalMs) || this.#heartbeatIntervalMs <= 0) {
      throw new AccountLockConfigurationError('SQLite heartbeat interval must be positive');
    }
    if (!Number.isSafeInteger(this.#transactionTimeoutMs) || this.#transactionTimeoutMs <= 0) {
      throw new AccountLockConfigurationError('SQLite transaction timeout must be positive');
    }
    this.#now = options.now ?? Date.now;
    this.#sleep = options.sleep ?? defaultSleep;
  }

  get accountId(): AccountId {
    return this.#accountId;
  }

  get path(): string {
    return this.#statePath;
  }

  get schedulePath(): string {
    return this.#statePath;
  }

  async acquire(signal?: AbortSignal): Promise<AccountLockLease> {
    await this.ensureStateDirectory();
    while (true) {
      this.throwIfCancelled(signal);
      try {
        const claimed = await this.tryClaim(signal);
        if (claimed === null) {
          await this.sleepOrCancel(this.#pollIntervalMs, signal);
          continue;
        }
        let released = false;
        let reservation: Reservation | null = null;
        return {
          path: this.#statePath,
          accountId: this.#accountId,
          heartbeat: async (heartbeatSignal?: AbortSignal): Promise<void> => {
            await this.heartbeat(claimed, heartbeatSignal);
          },
          heartbeatIntervalMs: this.#heartbeatIntervalMs,
          reserveDispatch: async (
            intervalMs: number,
            reserveSignal?: AbortSignal,
          ): Promise<void> => {
            await this.reserveDispatch(claimed, intervalMs, reserveSignal, (value) => {
              reservation = value;
            });
          },
          cancelReservation: async (): Promise<void> => {
            if (reservation !== null) {
              await this.cancelReservation(claimed, reservation);
              reservation = null;
            }
          },
          release: async (releaseSignal?: AbortSignal): Promise<void> => {
            if (released) return;
            released = true;
            await this.releaseOwner(claimed, releaseSignal);
          },
        };
      } catch (error) {
        if (isBusyError(error)) {
          await this.sleepOrCancel(this.#pollIntervalMs, signal);
          continue;
        }
        throw error;
      }
    }
  }

  private async tryClaim(signal?: AbortSignal): Promise<{ readonly token: string } | null> {
    return this.withTransaction(signal, (database) => {
      const row = this.readState(database);
      const now = this.#now();
      if (row.ownerToken !== null && row.leaseExpiresAt > now) return null;
      const token = cryptoToken();
      database
        .prepare(
          `UPDATE account_state
           SET owner_token = ?, lease_expires_at = ?,
               reservation_token = NULL, reservation_base = NULL,
               reservation_value = NULL, reservation_version = reservation_version + 1
           WHERE singleton = 1`,
        )
        .run(token, now + this.#leaseDurationMs);
      return { token };
    });
  }

  private async reserveDispatch(
    owner: { readonly token: string },
    intervalMs: number,
    signal: AbortSignal | undefined,
    onCommitted: (reservation: Reservation) => void,
  ): Promise<void> {
    if (!Number.isFinite(intervalMs) || intervalMs <= 0) {
      throw new AccountLockConfigurationError('dispatch interval must be positive');
    }
    if (signal?.aborted) throw abortReason();
    const reservation = await this.withTransaction(signal, (database) => {
      const row = this.readState(database);
      const now = this.#now();
      this.assertOwner(row, owner.token, now);
      const dispatchAt = Math.max(now, row.nextDispatchAt);
      const value = dispatchAt + intervalMs;
      const version = row.reservationVersion + 1;
      database
        .prepare(
          `UPDATE account_state
           SET lease_expires_at = ?, next_dispatch_at = ?,
               reservation_token = ?, reservation_base = ?,
               reservation_value = ?, reservation_version = ?
           WHERE singleton = 1 AND owner_token = ?`,
        )
        .run(
          now + this.#leaseDurationMs,
          value,
          owner.token,
          row.nextDispatchAt,
          value,
          version,
          owner.token,
        );
      return { version, base: row.nextDispatchAt, value };
    });
    onCommitted(reservation);
    const dispatchAt = reservation.value - intervalMs;
    while (true) {
      const wait = dispatchAt - this.#now();
      if (wait <= 0) break;
      await this.#sleep(wait, signal);
    }
  }

  private async cancelReservation(
    owner: { readonly token: string },
    reservation: Reservation,
  ): Promise<void> {
    await this.withTransaction(undefined, (database) => {
      const row = this.readState(database);
      const now = this.#now();
      if (
        row.ownerToken !== owner.token ||
        row.leaseExpiresAt <= now ||
        row.reservationToken !== owner.token ||
        row.reservationVersion !== reservation.version ||
        row.reservationValue !== reservation.value
      ) {
        return;
      }
      database
        .prepare(
          `UPDATE account_state
           SET next_dispatch_at = ?, reservation_token = NULL,
               reservation_base = NULL, reservation_value = NULL,
               reservation_version = reservation_version + 1
           WHERE singleton = 1 AND owner_token = ? AND reservation_token = ?
             AND reservation_version = ? AND reservation_value = ?`,
        )
        .run(reservation.base, owner.token, owner.token, reservation.version, reservation.value);
    });
  }

  private async heartbeat(owner: { readonly token: string }, signal?: AbortSignal): Promise<void> {
    if (signal?.aborted) throw abortReason();
    await this.withTransaction(signal, (database) => {
      const now = this.#now();
      const result = database
        .prepare(
          `UPDATE account_state SET lease_expires_at = ?
           WHERE singleton = 1 AND owner_token = ? AND lease_expires_at >= ?`,
        )
        .run(now + this.#leaseDurationMs, owner.token, now);
      if (changesCount(result) !== 1) throw new AccountLockLostError();
    });
  }

  private async releaseOwner(
    owner: { readonly token: string },
    signal?: AbortSignal,
  ): Promise<void> {
    await this.withTransaction(signal, (database) => {
      database
        .prepare(
          `UPDATE account_state
           SET owner_token = NULL, lease_expires_at = 0,
               reservation_token = NULL, reservation_base = NULL,
               reservation_value = NULL
           WHERE singleton = 1 AND owner_token = ?`,
        )
        .run(owner.token);
    });
    await this.validateAuxiliaryFiles();
  }

  private readState(database: DatabaseSync): StateRow {
    const row = database
      .prepare(
        `SELECT owner_token, lease_expires_at, next_dispatch_at,
              reservation_token, reservation_base, reservation_value,
              reservation_version
       FROM account_state WHERE singleton = 1`,
      )
      .get() as DatabaseRow | undefined;
    const leaseExpiresAt = rowNumber(row, 'lease_expires_at');
    const nextDispatchAt = rowNumber(row, 'next_dispatch_at');
    const reservationVersion = rowNumber(row, 'reservation_version');
    if (leaseExpiresAt === null || nextDispatchAt === null || reservationVersion === null) {
      throw new AccountLockConfigurationError('SQLite account state row is malformed');
    }
    return {
      ownerToken: rowText(row, 'owner_token'),
      leaseExpiresAt,
      nextDispatchAt,
      reservationToken: rowText(row, 'reservation_token'),
      reservationBase: rowNumber(row, 'reservation_base'),
      reservationValue: rowNumber(row, 'reservation_value'),
      reservationVersion,
    };
  }

  private assertOwner(row: StateRow, token: string, now: number): void {
    if (row.ownerToken !== token || row.leaseExpiresAt <= now) throw new AccountLockLostError();
  }

  private async withTransaction<T>(
    signal: AbortSignal | undefined,
    work: (database: DatabaseSync) => T,
  ): Promise<T> {
    const internalDeadline = signal === undefined ? new AbortController() : undefined;
    const deadlineTimer =
      internalDeadline === undefined
        ? undefined
        : setTimeout(() => internalDeadline.abort(), this.#transactionTimeoutMs);
    const retrySignal = signal ?? internalDeadline?.signal;
    let backoff = this.#pollIntervalMs;
    try {
      while (true) {
        this.throwIfCancelled(retrySignal);
        let database: DatabaseSync | undefined;
        try {
          database = await this.openDatabase();
          database.exec('BEGIN IMMEDIATE');
          this.initializeSchema(database);
          const result = work(database);
          database.exec('COMMIT');
          database.close();
          database = undefined;
          return result;
        } catch (error) {
          if (database !== undefined) {
            try {
              database.exec('ROLLBACK');
            } catch {
              void 0;
            }
            try {
              database.close();
            } catch {
              void 0;
            }
          }
          if (!isBusyError(error)) throw error;
          await this.sleepOrCancel(backoff, retrySignal);
          backoff = Math.min(backoff * 2, 100);
        }
      }
    } finally {
      if (deadlineTimer !== undefined) clearTimeout(deadlineTimer);
    }
  }

  private async ensureStateDirectory(): Promise<void> {
    await mkdir(this.#directory, { recursive: true, mode: 0o700 });
    await this.validateDirectory(this.#directory);
    await this.validatePathIfPresent(this.#statePath, false);
    await this.validatePathIfPresent(this.#journalPath, true);
    await this.validatePathIfPresent(this.#walPath, true);
    await this.validatePathIfPresent(this.#shmPath, true);
  }

  private async openDatabase(): Promise<DatabaseSync> {
    const before = await this.prepareDatabasePath();
    const database = new DatabaseSync(this.#statePath, {
      timeout: this.#busyTimeoutMs,
      enableForeignKeyConstraints: true,
      defensive: true,
    });
    try {
      const after = await this.validatePathIfPresent(this.#statePath, false);
      if (before !== null && after !== null && !sameIdentity(before, after)) {
        throw new AccountLockConfigurationError('SQLite state file identity changed');
      }
      database.exec('PRAGMA journal_mode=DELETE; PRAGMA synchronous=NORMAL;');
      const journalMode = database.prepare('PRAGMA journal_mode').get() as DatabaseRow | undefined;
      const journalModeValue = journalMode?.['journal_mode'];
      if (typeof journalModeValue !== 'string' || journalModeValue.toLowerCase() !== 'delete') {
        throw new AccountLockConfigurationError('SQLite journal mode is not DELETE');
      }
      await this.validateAuxiliaryFiles();
      return database;
    } catch (error) {
      database.close();
      throw error;
    }
  }

  private async prepareDatabasePath(): Promise<PathIdentity | null> {
    if (!(await this.pathExists(this.#statePath))) {
      let handle: FileHandle | undefined;
      try {
        handle = await open(this.#statePath, 'wx', 0o600);
        await handle.close();
        handle = undefined;
        await chmod(this.#statePath, 0o600);
      } catch (createError) {
        await handle?.close().catch(() => undefined);
        if (!isAlreadyExists(createError)) throw createError;
      }
    }
    return this.validatePathIfPresent(this.#statePath, false);
  }

  private initializeSchema(database: DatabaseSync): void {
    database.exec(`
      CREATE TABLE IF NOT EXISTS schema_version (
        singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
        version INTEGER NOT NULL
      );
      INSERT INTO schema_version(singleton, version)
      SELECT 1, ${SCHEMA_VERSION}
      WHERE NOT EXISTS (SELECT 1 FROM schema_version WHERE singleton = 1);
    `);
    const version = rowNumber(
      database.prepare('SELECT version FROM schema_version WHERE singleton = 1').get(),
      'version',
    );
    if (version !== SCHEMA_VERSION) {
      throw new AccountLockConfigurationError('unsupported SQLite account state schema');
    }
    database.exec(`
      CREATE TABLE IF NOT EXISTS account_state (
        singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
        owner_token TEXT,
        lease_expires_at REAL NOT NULL DEFAULT 0,
        next_dispatch_at REAL NOT NULL DEFAULT 0,
        reservation_token TEXT,
        reservation_base REAL,
        reservation_value REAL,
        reservation_version INTEGER NOT NULL DEFAULT 0
      );
      INSERT INTO account_state(singleton)
      SELECT 1
      WHERE NOT EXISTS (SELECT 1 FROM account_state WHERE singleton = 1);
    `);
  }

  private async validateAuxiliaryFiles(): Promise<void> {
    await this.validatePathIfPresent(this.#journalPath, true);
    await this.validatePathIfPresent(this.#walPath, true);
    await this.validatePathIfPresent(this.#shmPath, true);
    if ((await this.pathExists(this.#walPath)) || (await this.pathExists(this.#shmPath))) {
      throw new AccountLockConfigurationError('SQLite WAL or shared-memory files are forbidden');
    }
  }

  private async validateDirectory(path: string): Promise<void> {
    const absolute = resolve(path);
    const canonical = await realpath(absolute);
    const metadata = await lstat(absolute);
    const uid = currentUid();
    if (
      canonical !== absolute ||
      !metadata.isDirectory() ||
      modeDiffers(metadata.mode, 0o777, 0o700) ||
      (uid !== undefined && metadata.uid !== uid)
    ) {
      throw new AccountLockConfigurationError(
        `SQLite state directory must be a trusted 0700 directory${TRUST_BOUNDARY_SUFFIX}`,
      );
    }
  }

  private async validatePathIfPresent(
    path: string,
    auxiliary: boolean,
  ): Promise<PathIdentity | null> {
    try {
      const absolute = resolve(path);
      const metadata = await lstat(absolute);
      const uid = currentUid();
      if (
        metadata.isSymbolicLink() ||
        !metadata.isFile() ||
        (auxiliary
          ? modeDiffers(metadata.mode, 0o077, 0)
          : modeDiffers(metadata.mode, 0o777, 0o600)) ||
        (uid !== undefined && metadata.uid !== uid) ||
        (await realpath(absolute)) !== absolute
      ) {
        throw new AccountLockConfigurationError(
          (auxiliary
            ? 'SQLite auxiliary file is not trusted'
            : 'SQLite state file is not trusted') + TRUST_BOUNDARY_SUFFIX,
        );
      }
      return { device: metadata.dev, inode: metadata.ino };
    } catch (error) {
      if (isMissingPathError(error)) return null;
      throw error;
    }
  }

  private async pathExists(path: string): Promise<boolean> {
    try {
      await lstat(path);
      return true;
    } catch (error) {
      if (isMissingPathError(error)) return false;
      throw error;
    }
  }

  private async sleepOrCancel(milliseconds: number, signal?: AbortSignal): Promise<void> {
    try {
      await this.#sleep(milliseconds, signal);
    } catch {
      throw new AccountLockCancelledError();
    }
  }

  private throwIfCancelled(signal?: AbortSignal): void {
    if (signal?.aborted) throw new AccountLockCancelledError();
  }
}

export interface AccountLockLike {
  readonly accountId?: AccountId;
  acquire(signal?: AbortSignal): Promise<AccountLockLease>;
}

export interface AccountRunLease extends AccountLockLike {
  readonly accountId: AccountId;
  readonly path: string;
  readonly heartbeat: (signal?: AbortSignal) => Promise<void>;
  readonly heartbeatIntervalMs: number | undefined;
  readonly accountLock: AccountLockLike;
  readonly lock: AccountLockLike;
  close(): Promise<void>;
}

type ReleaseTurn = () => void;

function waitForTurn(turn: Promise<void>, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.reject(abortReason());
  if (signal === undefined) return turn;
  return new Promise((resolve, reject) => {
    const onAbort = (): void => reject(abortReason());
    signal.addEventListener('abort', onAbort, { once: true });
    turn.then(
      () => {
        signal.removeEventListener('abort', onAbort);
        resolve();
      },
      () => {
        signal.removeEventListener('abort', onAbort);
        reject(new AccountLockCancelledError());
      },
    );
  });
}

function onceRelease(release: ReleaseTurn): ReleaseTurn {
  let released = false;
  return (): void => {
    if (released) return;
    released = true;
    release();
  };
}

export class AccountLockAdapter implements AccountRunLease {
  readonly #accountId: AccountId;
  readonly #underlyingLease: AccountLockLease;
  readonly #heartbeatIntervalMs: number | undefined;
  #queue: Promise<void> = Promise.resolve();
  #closing = false;
  #closed = false;
  #closePromise: Promise<void> | undefined;
  #heartbeatTimer: ReturnType<typeof setTimeout> | undefined;
  #heartbeatPromise: Promise<void> = Promise.resolve();
  #failure: Error | undefined;

  constructor(accountId: unknown, underlyingLease: AccountLockLease, startHeartbeat = true) {
    this.#accountId = AccountIdSchema.parse(accountId);
    this.#underlyingLease = underlyingLease;
    this.#heartbeatIntervalMs = underlyingLease.heartbeatIntervalMs;
    if (underlyingLease.accountId !== undefined && underlyingLease.accountId !== this.#accountId) {
      throw new AccountLockConfigurationError('account run lease account binding is invalid');
    }
    if (startHeartbeat) this.scheduleHeartbeat();
  }

  get accountId(): AccountId {
    return this.#accountId;
  }

  get path(): string {
    return this.#underlyingLease.path;
  }

  get heartbeatIntervalMs(): number | undefined {
    return this.#heartbeatIntervalMs;
  }

  heartbeat(signal?: AbortSignal): Promise<void> {
    this.assertHealthy();
    return this.#underlyingLease.heartbeat?.(signal) ?? Promise.resolve();
  }

  get accountLock(): AccountLockLike {
    return this;
  }

  get lock(): AccountLockLike {
    return this;
  }

  async acquire(signal?: AbortSignal): Promise<AccountLockLease> {
    if (this.#closing || this.#closed) throw this.closedError();
    if (signal?.aborted) throw abortReason();
    this.assertHealthy();

    const previous = this.#queue;
    let advance!: ReleaseTurn;
    const turn = new Promise<void>((resolve) => {
      advance = resolve;
    });
    this.#queue = previous.then(() => turn);
    const releaseTurn = onceRelease(advance);

    try {
      await waitForTurn(previous, signal);
      if (this.#closing || this.#closed) throw this.closedError();
      this.assertHealthy();
      if (signal?.aborted) throw abortReason();

      let released = false;
      let reservationWork = Promise.resolve();
      const assertBorrowed = (): void => {
        if (released) throw new AccountLockLostError();
        this.assertHealthy();
      };
      const release = async (): Promise<void> => {
        if (released) return;
        released = true;
        await reservationWork.catch(() => undefined);
        releaseTurn();
      };

      return {
        path: this.#underlyingLease.path,
        accountId: this.#accountId,
        heartbeat: async (heartbeatSignal?: AbortSignal): Promise<void> => {
          assertBorrowed();
          if (this.#underlyingLease.heartbeat !== undefined) {
            await this.#underlyingLease.heartbeat(heartbeatSignal);
          }
        },
        ...(this.#heartbeatIntervalMs === undefined
          ? {}
          : { heartbeatIntervalMs: this.#heartbeatIntervalMs }),
        reserveDispatch: (intervalMs: number, reserveSignal?: AbortSignal): Promise<void> => {
          assertBorrowed();
          const work = reservationWork.then(async () => {
            assertBorrowed();
            if (this.#underlyingLease.reserveDispatch !== undefined) {
              await this.#underlyingLease.reserveDispatch(intervalMs, reserveSignal);
            }
          });
          reservationWork = work;
          return work;
        },
        cancelReservation: async (): Promise<void> => {
          assertBorrowed();
          let reservationError: unknown;
          try {
            await reservationWork;
          } catch (error) {
            reservationError = error;
          }
          if (this.#underlyingLease.cancelReservation !== undefined) {
            await this.#underlyingLease.cancelReservation();
          }
          if (reservationError !== undefined)
            throw reservationError instanceof Error ? reservationError : new AccountLockLostError();
        },
        release,
      };
    } catch (error) {
      releaseTurn();
      throw error;
    }
  }

  close(): Promise<void> {
    if (this.#closePromise !== undefined) return this.#closePromise;
    this.#closing = true;
    this.#closePromise = (async (): Promise<void> => {
      await this.#queue;
      this.#closed = true;
      if (this.#heartbeatTimer !== undefined) clearTimeout(this.#heartbeatTimer);
      await this.#heartbeatPromise.catch(() => undefined);
      await this.#underlyingLease.release();
    })();
    return this.#closePromise;
  }

  private assertHealthy(): void {
    if (this.#failure !== undefined) throw this.#failure;
  }

  private closedError(): AccountLockCancelledError {
    return new AccountLockCancelledError();
  }

  private scheduleHeartbeat(): void {
    if (
      this.#heartbeatIntervalMs === undefined ||
      this.#underlyingLease.heartbeat === undefined ||
      this.#closed
    ) {
      return;
    }
    this.#heartbeatTimer = setTimeout(() => {
      this.#heartbeatTimer = undefined;
      this.#heartbeatPromise = this.#heartbeatPromise
        .then(async () => {
          if (this.#closed) return;
          try {
            await this.#underlyingLease.heartbeat?.();
          } catch (error) {
            this.#failure =
              error instanceof AccountLockLostError ? error : new AccountLockLostError();
          }
        })
        .finally(() => {
          this.scheduleHeartbeat();
        });
      void this.#heartbeatPromise.catch(() => undefined);
    }, this.#heartbeatIntervalMs);
    this.#heartbeatTimer.unref?.();
  }
}

export async function acquireAccountRunLease(
  accountId: unknown,
  options: AccountRunLeaseOptions,
  signal?: AbortSignal,
): Promise<AccountRunLease> {
  const parsedAccountId = AccountIdSchema.parse(accountId);
  const { signal: optionSignal, ...lockOptions } = options;
  const underlying = new AccountFileLock(parsedAccountId, lockOptions);
  const lease = await underlying.acquire(signal ?? optionSignal);
  return new AccountLockAdapter(parsedAccountId, lease);
}

export function createAccountLockAdapter(runLease: AccountRunLease): AccountLockLike {
  if (runLease.accountLock !== runLease && runLease.accountLock.accountId !== runLease.accountId) {
    throw new AccountLockConfigurationError('account lock adapter account binding is invalid');
  }
  return runLease.accountLock;
}

function cryptoToken(): string {
  return randomUUID();
}

function sameIdentity(left: PathIdentity, right: PathIdentity): boolean {
  return left.device === right.device && left.inode === right.inode;
}
