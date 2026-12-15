import { O_NOFOLLOW, O_NONBLOCK, O_RDONLY } from 'node:constants';
import { open } from 'node:fs/promises';
import { isAbsolute } from 'node:path';

/**
 * Permission policy for a token file:
 *
 * - `legacy` — the amoCRM credential contract: owner-only (no group/world bits)
 *   and owner-readable. This accepts `0400`, `0600`, and `0700`, matching what
 *   the CLI/stdio provider accepted before. No size limit is imposed here; the
 *   caller reads the whole file as it always has.
 * - `strict` — the HTTP transport contract: exactly `0600`, with a bounded read
 *   enforced by the caller.
 */
export type SecureTokenFilePolicy = 'legacy' | 'strict';

/** Exact mode required by the `strict` policy. */
export const SECURE_TOKEN_FILE_STRICT_MODE = 0o600;

/** Hard ceiling for the `strict` bounded read. */
export const SECURE_TOKEN_FILE_MAX_BYTES = 8 * 1024;

export type SecureTokenFileCode =
  'not-absolute' | 'insecure' | 'unreadable' | 'invalid' | 'too-large';

/**
 * Thrown by the helpers in this module. Callers map `code` to their own domain
 * error so each module keeps its own vocabulary (credentials, HTTP transport).
 * The helper never returns raw bytes to callers on failure.
 */
export class SecureTokenFileError extends Error {
  readonly code: SecureTokenFileCode;

  constructor(code: SecureTokenFileCode, message: string) {
    super(message);
    this.name = 'SecureTokenFileError';
    this.code = code;
  }
}

function fail(code: SecureTokenFileCode, message: string): never {
  throw new SecureTokenFileError(code, message);
}

function modeAllowed(mode: number, policy: SecureTokenFilePolicy): boolean {
  if (policy === 'strict') return (mode & 0o777) === SECURE_TOKEN_FILE_STRICT_MODE;
  // legacy: no group/world bits and owner-readable (0400/0600/0700 accepted).
  return (mode & 0o077) === 0 && (mode & 0o400) !== 0;
}

export type OpenSecureTokenFile = {
  /** The opened descriptor; the caller must close it. */
  readonly handle: Awaited<ReturnType<typeof open>>;
  /** Size reported by `fstat` at open time (informational only). */
  readonly size: number;
};

/**
 * Open a token file and validate it with POSIX-safe primitives without reading
 * its contents:
 *
 * - absolute path only (`node:path` `isAbsolute`);
 * - `O_NOFOLLOW` so the final component cannot be a symlink;
 * - `O_NONBLOCK` so a FIFO/device raced onto the path cannot block the open;
 * - `fstat` on the opened descriptor (not `stat` on the path), so the checks
 *   apply to the exact inode the caller reads.
 *
 * The `policy` selects the permission rule. Reading and any size bound are the
 * caller's responsibility so the legacy CRM and strict HTTP contracts stay
 * separate. The returned handle is closed on any failure; on success the caller
 * owns it and must close it.
 */
export async function openSecureTokenFile(
  path: string,
  policy: SecureTokenFilePolicy,
): Promise<OpenSecureTokenFile> {
  if (!isAbsolute(path)) {
    fail('not-absolute', 'token file path must be absolute');
  }
  // `O_NOFOLLOW`/`O_NONBLOCK` may be 0 on platforms that lack them.
  const flags = O_RDONLY | (O_NOFOLLOW ?? 0) | (O_NONBLOCK ?? 0);
  let handle: Awaited<ReturnType<typeof open>> | undefined;
  try {
    handle = await open(path, flags);
    const metadata = await handle.stat();
    const uid = typeof process.getuid === 'function' ? process.getuid() : undefined;
    if (
      !metadata.isFile() ||
      !modeAllowed(metadata.mode & 0o777, policy) ||
      (uid !== undefined && metadata.uid !== uid)
    ) {
      fail(
        'insecure',
        policy === 'strict'
          ? 'token file must be a regular 0600 file owned by the current user'
          : 'token file must be a readable owner-only regular file',
      );
    }
    return { handle, size: metadata.size };
  } catch (error) {
    await handle?.close().catch(() => undefined);
    if (error instanceof SecureTokenFileError) throw error;
    throw new SecureTokenFileError('unreadable', 'token file could not be opened safely');
  }
}

/** Normalise and validate a single opaque token from file contents. */
export function parseSingleToken(raw: string): string {
  const token = raw.trim();
  if (token.length === 0 || token.includes('\n') || token.includes('\r')) {
    fail('invalid', 'token file must contain exactly one token');
  }
  return token;
}

/**
 * Strict bounded read for the HTTP transport. Reads in chunks and fails as soon
 * as the cumulative size exceeds `limit`, so a file that grows after `fstat`
 * cannot cause an unbounded read.
 */
export async function readBoundedSecureTokenFile(
  path: string,
  limit: number = SECURE_TOKEN_FILE_MAX_BYTES,
): Promise<string> {
  const { handle } = await openSecureTokenFile(path, 'strict');
  try {
    const chunks: Buffer[] = [];
    const buffer = Buffer.allocUnsafe(Math.min(1024, limit + 1));
    let size = 0;
    for (;;) {
      const { bytesRead } = await handle.read(buffer, 0, buffer.byteLength, null);
      if (bytesRead === 0) break;
      size += bytesRead;
      if (size > limit) {
        fail('too-large', 'token file is too large');
      }
      chunks.push(Buffer.from(buffer.subarray(0, bytesRead)));
    }
    return parseSingleToken(Buffer.concat(chunks).toString('utf8'));
  } catch (error) {
    if (error instanceof SecureTokenFileError) throw error;
    throw new SecureTokenFileError('unreadable', 'token file could not be opened safely');
  } finally {
    await handle.close().catch(() => undefined);
  }
}
