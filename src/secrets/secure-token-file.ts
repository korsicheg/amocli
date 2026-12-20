import { O_NOFOLLOW, O_NONBLOCK, O_RDONLY } from 'node:constants';
import { open } from 'node:fs/promises';
import { isAbsolute } from 'node:path';

/** Exact mode required for credential files. */
export const SECURE_TOKEN_FILE_STRICT_MODE = 0o600;

/** Hard ceiling for credential file reads. */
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
 * The returned handle is closed on failure; the bounded reader closes it on
 * success.
 */
async function openSecureTokenFile(path: string): ReturnType<typeof open> {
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
      (metadata.mode & 0o7777) !== SECURE_TOKEN_FILE_STRICT_MODE ||
      (uid !== undefined && metadata.uid !== uid)
    ) {
      fail('insecure', 'token file must be a regular 0600 file owned by the current user');
    }
    return handle;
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
 * Bounded credential read. Reads in chunks and fails as soon
 * as the cumulative size exceeds 8 KiB, so a file that grows after `fstat`
 * cannot cause an unbounded read.
 */
export async function readBoundedSecureTokenFile(path: string): Promise<string> {
  const handle = await openSecureTokenFile(path);
  try {
    const chunks: Buffer[] = [];
    const buffer = Buffer.allocUnsafe(1024);
    let size = 0;
    for (;;) {
      const { bytesRead } = await handle.read(buffer, 0, buffer.byteLength, null);
      if (bytesRead === 0) break;
      size += bytesRead;
      if (size > SECURE_TOKEN_FILE_MAX_BYTES) {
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
