import { constants } from 'node:fs';
import { lstat, open, realpath, unlink, type FileHandle } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import { AuditValidationError } from './errors.js';
import { FileAuditSinkOptionsSchema } from './options.js';
import { sanitizeAuditMetadata, serializeAuditEvent } from './metadata.js';
import type { AuditMetadata } from '../contracts/audit.js';
import type { AuditSanitizationOptions, FileAuditSinkOptions, AuditSink } from './types.js';

const DEFAULT_MAX_BYTES = 8 * 1024 * 1024;
const LOCK_WAIT_MS = 5_000;
const LOCK_RETRY_MS = 2;

type FileStats = Awaited<ReturnType<FileHandle['stat']>>;

type FileLock = {
  readonly filePath: string;
  readonly handle: FileHandle;
  readonly stats: FileStats;
};

function getUid(): number {
  if (process.getuid === undefined)
    throw new AuditValidationError('audit file ownership cannot be verified');
  return process.getuid();
}

function errorCode(error: unknown): string | undefined {
  if (error instanceof Error && 'code' in error) {
    const code = error.code;
    return typeof code === 'string' ? code : undefined;
  }
  return undefined;
}

function isNotFound(error: unknown): boolean {
  return errorCode(error) === 'ENOENT';
}

function sameFile(left: FileStats, right: FileStats): boolean {
  return String(left.dev) === String(right.dev) && String(left.ino) === String(right.ino);
}

async function verifyDirectory(directory: string): Promise<void> {
  const directoryStats = await lstat(directory);
  if (
    !directoryStats.isDirectory() ||
    directoryStats.uid !== getUid() ||
    (directoryStats.mode & 0o077) !== 0
  ) {
    throw new AuditValidationError('audit directory is not owner-controlled');
  }
}

async function verifyPathChain(filePath: string, allowMissingLeaf: boolean): Promise<void> {
  const normalizedPath = resolve(filePath);
  const parent = dirname(normalizedPath);
  await verifyDirectory(parent);
  let realParent: string;
  try {
    realParent = await realpath(parent);
  } catch {
    throw new AuditValidationError('audit path cannot be verified');
  }
  if (realParent !== parent) throw new AuditValidationError('audit path contains a symlink');

  try {
    const stats = await lstat(normalizedPath);
    if (stats.isSymbolicLink()) throw new AuditValidationError('audit path contains a symlink');
    if (!stats.isFile()) throw new AuditValidationError('audit path is not a regular file');
  } catch (error) {
    if (allowMissingLeaf && isNotFound(error)) return;
    if (error instanceof AuditValidationError) throw error;
    throw new AuditValidationError('audit path cannot be verified');
  }
}

async function expectedRealPath(filePath: string): Promise<string> {
  await verifyPathChain(filePath, true);
  const parent = await realpath(dirname(filePath));
  return join(parent, basename(filePath));
}

async function verifyFileHandle(handle: FileHandle): Promise<FileStats> {
  const fileStats = await handle.stat();
  if (
    !fileStats.isFile() ||
    fileStats.uid !== getUid() ||
    (fileStats.mode & 0o077) !== 0 ||
    (fileStats.mode & 0o200) === 0
  ) {
    throw new AuditValidationError('audit file is not owner-controlled');
  }
  return fileStats;
}

async function verifyPathIdentity(
  filePath: string,
  expectedPath: string,
  handleStats: FileStats,
): Promise<void> {
  await verifyPathChain(filePath, false);
  let actualPath: string;
  try {
    actualPath = await realpath(filePath);
  } catch {
    throw new AuditValidationError('audit path identity changed');
  }
  if (actualPath !== expectedPath) throw new AuditValidationError('audit path identity changed');
  let pathStats: Awaited<ReturnType<typeof lstat>>;
  try {
    pathStats = await lstat(filePath);
  } catch {
    throw new AuditValidationError('audit path identity changed');
  }
  if (!sameFile(pathStats, handleStats)) {
    throw new AuditValidationError('audit path identity changed');
  }
}

function sleep(milliseconds: number): Promise<void> {
  return new Promise((resolveSleep) => setTimeout(resolveSleep, milliseconds));
}

async function acquireLock(filePath: string): Promise<FileLock> {
  const lockPath = `${filePath}.lock`;
  const deadline = Date.now() + LOCK_WAIT_MS;
  const flags =
    constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY | (constants.O_NOFOLLOW ?? 0);

  while (true) {
    await verifyPathChain(filePath, true);
    await verifyPathChain(lockPath, true);
    try {
      const handle = await open(lockPath, flags, 0o600);
      try {
        const stats = await verifyFileHandle(handle);
        return { filePath: lockPath, handle, stats };
      } catch (error) {
        await handle.close();
        throw error;
      }
    } catch (error) {
      if (errorCode(error) !== 'EEXIST') {
        if (error instanceof AuditValidationError) throw error;
        throw new AuditValidationError('audit lock cannot be acquired');
      }
      if (Date.now() >= deadline) throw new AuditValidationError('audit lock timeout');
      await sleep(LOCK_RETRY_MS);
    }
  }
}

async function releaseLock(lock: FileLock): Promise<void> {
  let failure: AuditValidationError | undefined;
  try {
    const pathStats = await lstat(lock.filePath);
    if (!sameFile(pathStats, lock.stats)) {
      failure = new AuditValidationError('audit lock identity changed');
    } else {
      await unlink(lock.filePath);
    }
  } catch {
    failure = new AuditValidationError('audit lock cannot be released');
  } finally {
    try {
      await lock.handle.close();
    } catch {
      failure ??= new AuditValidationError('audit lock cannot be released');
    }
  }
  if (failure) throw failure;
}

export class FileAuditSink implements AuditSink {
  readonly filePath: string;
  private readonly maxBytes: number;
  private readonly sanitizationOptions: AuditSanitizationOptions;
  private readonly flags: number;
  private identity: { expectedPath: string; stats: FileStats } | undefined;

  constructor(filePath: string, options: FileAuditSinkOptions = {}) {
    if (!isAbsolute(filePath)) throw new AuditValidationError('audit path must be absolute');
    const parsed = FileAuditSinkOptionsSchema.safeParse(options);
    if (!parsed.success) throw new AuditValidationError('audit file sink options are invalid');
    this.filePath = resolve(filePath);
    this.maxBytes = parsed.data.maxBytes ?? DEFAULT_MAX_BYTES;
    this.sanitizationOptions =
      parsed.data.recognizedSecrets === undefined
        ? {}
        : { recognizedSecrets: parsed.data.recognizedSecrets };
    this.flags = constants.O_APPEND | constants.O_WRONLY | (constants.O_NOFOLLOW ?? 0);
  }

  async append(event: AuditMetadata): Promise<void> {
    const serialized = serializeAuditEvent(event, this.sanitizationOptions);
    const bytes = Buffer.from(`${serialized}\n`, 'utf8');
    if (bytes.byteLength > this.maxBytes) {
      throw new AuditValidationError('audit event exceeds file size limit');
    }

    let lock: FileLock | undefined;
    try {
      lock = await acquireLock(this.filePath);
      const expectedPath = await expectedRealPath(this.filePath);
      let existingStats: FileStats | undefined;
      try {
        existingStats = await lstat(this.filePath);
      } catch (error) {
        if (!isNotFound(error)) throw new AuditValidationError('audit file cannot be inspected');
      }
      if (
        this.identity &&
        (this.identity.expectedPath !== expectedPath ||
          existingStats === undefined ||
          !sameFile(existingStats, this.identity.stats))
      ) {
        throw new AuditValidationError('audit path identity changed');
      }
      const openFlags =
        existingStats === undefined
          ? this.flags | constants.O_CREAT | constants.O_EXCL
          : this.flags;
      const handle = await open(this.filePath, openFlags, 0o600);
      try {
        const stats = await verifyFileHandle(handle);
        if (existingStats && !sameFile(existingStats, stats)) {
          throw new AuditValidationError('audit path identity changed');
        }
        await verifyPathIdentity(this.filePath, expectedPath, stats);
        if (Number(stats.size) + bytes.byteLength > this.maxBytes) {
          throw new AuditValidationError('audit file size limit exceeded');
        }
        const result = await handle.write(bytes, 0, bytes.byteLength, null);
        if (result.bytesWritten !== bytes.byteLength) {
          throw new AuditValidationError('audit append was not atomic');
        }
        await verifyPathIdentity(this.filePath, expectedPath, stats);
        this.identity = { expectedPath, stats };
      } finally {
        await handle.close();
      }
    } catch (error) {
      if (error instanceof AuditValidationError) throw error;
      throw new AuditValidationError('audit append failed');
    } finally {
      if (lock) await releaseLock(lock);
    }
  }

  async write(event: AuditMetadata): Promise<void> {
    await this.append(sanitizeAuditMetadata(event, this.sanitizationOptions));
  }

  async close(): Promise<void> {}
}

export function createFileAuditSink(
  filePath: string,
  options: FileAuditSinkOptions = {},
): FileAuditSink {
  return new FileAuditSink(filePath, options);
}
