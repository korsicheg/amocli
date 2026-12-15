import type {
  ExecFileException,
  ExecFileOptionsWithStringEncoding,
  execFile as ExecFileFunction,
} from 'node:child_process';
import { validationError, TransportError } from '../../transport/index.js';

const MAX_ACL_PROBE_OUTPUT_BYTES = 64 * 1024;
const ACL_PROBE_TIMEOUT_MS = 2_000;

type NativePlatform = 'darwin' | 'linux';

function hasControlCharacter(value: string): boolean {
  return [...value].some((character) => {
    const codePoint = character.codePointAt(0);
    return codePoint !== undefined && (codePoint <= 0x1f || codePoint === 0x7f);
  });
}

function modeFromListing(output: string): {
  readonly mode: string;
  readonly owner: string;
  readonly extraLines: string[];
} {
  const lines = output.split(/\r?\n/u);
  const first = lines.shift()?.trim();
  if (first === undefined || first.length === 0) {
    throw validationError('native ACL probe returned no directory metadata');
  }
  const fields = first.split(/\s+/u);
  const mode = fields[0];
  const owner = fields[2];
  if (mode === undefined || owner === undefined || !/^d[rwxXsStT-]{9}[+@.]?$/u.test(mode)) {
    throw validationError('native ACL probe returned unrecognized directory metadata');
  }
  return { mode, owner, extraLines: lines.filter((line) => line.trim().length > 0) };
}

const MAC_KNOWN_RIGHTS = new Set([
  'read',
  'write',
  'execute',
  'readattr',
  'writeattr',
  'readextattr',
  'writeextattr',
  'readsecurity',
  'writesecurity',
  'chown',
  'delete',
  'append',
  'add_file',
  'add_subdirectory',
  'delete_child',
  'list',
  'search',
  'file_inherit',
  'directory_inherit',
  'limit_inherit',
  'only_inherit',
  'inherit_only',
  'no_inherit',
  'admin',
  'control',
]);
const MAC_NON_MUTATING_RIGHTS = new Set([
  'read',
  'execute',
  'readattr',
  'readextattr',
  'readsecurity',
  'list',
  'search',
  'file_inherit',
  'directory_inherit',
  'limit_inherit',
  'only_inherit',
  'inherit_only',
  'no_inherit',
]);

function aclCapabilities(value: string): string[] {
  const capabilities = value.split(',').map((capability) => capability.trim());
  if (capabilities.length === 0 || capabilities.some((capability) => capability.length === 0)) {
    throw validationError('native ACL probe returned empty ACL capabilities');
  }
  if (capabilities.some((capability) => !MAC_KNOWN_RIGHTS.has(capability))) {
    throw validationError('native ACL probe returned an unknown ACL capability');
  }
  return capabilities;
}

function rejectUnsafeMacAclLines(lines: readonly string[], owner: string): void {
  for (const line of lines) {
    const match = /^\s*\d+:\s+(user|group):([^\s]+)\s+(allow|deny)\s+(.+)$/u.exec(line);
    if (match === null) {
      throw validationError('native ACL probe returned unrecognized ACL metadata');
    }
    const principalType = match[1];
    const principal = match[2];
    const disposition = match[3];
    const capabilities = match[4];
    if (
      principalType === undefined ||
      principal === undefined ||
      disposition === undefined ||
      capabilities === undefined
    ) {
      throw validationError('native ACL probe returned incomplete ACL metadata');
    }
    const parsedCapabilities = aclCapabilities(capabilities);
    if (
      disposition === 'allow' &&
      !(principalType === 'user' && principal === owner) &&
      parsedCapabilities.some((capability) => !MAC_NON_MUTATING_RIGHTS.has(capability))
    ) {
      throw validationError('directory has a non-owner write ACL capability');
    }
  }
}

/**
 * Parse the macOS ACL format. Linux uses the separate getfacl parser below;
 * its `ls` output is not treated as an ACL capability proof.
 */
export function parseMacAclProbeOutput(output: string): void {
  if (new TextEncoder().encode(output).byteLength > MAX_ACL_PROBE_OUTPUT_BYTES) {
    throw validationError('native ACL probe output exceeded its bound');
  }
  const { mode, owner, extraLines } = modeFromListing(output);
  if (mode.endsWith('+') && extraLines.length === 0) {
    throw validationError('macOS ACL metadata was not available for inspection');
  }
  rejectUnsafeMacAclLines(extraLines, owner);
}

function getfaclEntryKey(prefix: string, kind: string, name: string): string {
  return `${prefix}:${kind}:${name}`;
}

/** Parse complete POSIX ACL output; no `ls` mode marker is accepted as proof. */
export function parseGetfaclProbeOutput(
  output: string,
  expectedPath: string,
  checkDefaultWrite = true,
): void {
  if (new TextEncoder().encode(output).byteLength > MAX_ACL_PROBE_OUTPUT_BYTES) {
    throw validationError('native ACL probe output exceeded its bound');
  }
  const lines = output.split(/\r?\n/u);
  const fileLine = lines.shift();
  const ownerLine = lines.shift();
  const groupLine = lines.shift();
  if (
    fileLine !== `# file: ${expectedPath}` ||
    typeof ownerLine !== 'string' ||
    !ownerLine.startsWith('# owner: ') ||
    typeof groupLine !== 'string' ||
    !groupLine.startsWith('# group: ')
  ) {
    throw validationError('getfacl output header was not recognized');
  }
  const entries = lines.filter((line) => line.length > 0);
  const seen = new Set<string>();
  let hasUser = false;
  let hasGroup = false;
  let hasOther = false;
  let hasDefault = false;
  let hasDefaultMask = false;
  let hasNamedDefault = false;
  for (const line of entries) {
    const match = /^(default:)?(user|group|mask|other):([^:]*):([r-][w-][x-])$/u.exec(line);
    if (match === null) throw validationError('getfacl output contained an unknown ACL entry');
    const prefix = match[1] === undefined ? '' : 'default';
    const kind = match[2];
    const name = match[3];
    const permissions = match[4];
    if (kind === undefined || name === undefined || permissions === undefined) {
      throw validationError('getfacl output contained an incomplete ACL entry');
    }
    if (prefix === 'default') {
      hasDefault = true;
      if (kind === 'mask' && name === '') hasDefaultMask = true;
      if ((kind === 'user' || kind === 'group') && name.length > 0) {
        hasNamedDefault = true;
      }
    }
    if (kind === 'mask' && name !== '') throw validationError('getfacl mask entry was malformed');
    if ((kind === 'user' || kind === 'group') && name.length === 0 && prefix === 'default') {
      // default:user:: and default:group:: are the owning default entries.
    } else if (kind === 'other' && name !== '') {
      throw validationError('getfacl other entry was malformed');
    }
    const key = getfaclEntryKey(prefix, kind, name);
    if (seen.has(key)) throw validationError('getfacl output contained duplicate ACL entries');
    seen.add(key);
    if (prefix === '' && kind === 'user' && name === '') hasUser = true;
    if (prefix === '' && kind === 'group' && name === '') hasGroup = true;
    if (prefix === '' && kind === 'other' && name === '') hasOther = true;
    const isOwningUser = kind === 'user' && name === '';
    if (
      kind !== 'mask' &&
      !isOwningUser &&
      permissions[1] === 'w' &&
      (prefix === '' || checkDefaultWrite)
    ) {
      throw validationError('getfacl output granted non-owner write capability');
    }
  }
  if (!hasUser || !hasGroup || !hasOther) {
    throw validationError('getfacl output omitted required base ACL entries');
  }
  if (hasDefault) {
    for (const kind of ['user', 'group', 'other'] as const) {
      const key = getfaclEntryKey('default', kind, '');
      if (!seen.has(key))
        throw validationError('getfacl output omitted required default ACL entries');
    }
    if (hasNamedDefault && !hasDefaultMask) {
      throw validationError('getfacl named default ACL entries require a default mask');
    }
  }
}

function normalizeProbeError(
  error: ExecFileException,
): Error & { readonly code?: string | number | null } {
  const normalized = new Error(String(error.message));
  if (error.code !== undefined) {
    Object.defineProperty(normalized, 'code', { value: error.code, enumerable: true });
  }
  return normalized;
}

function executeAclProbe(
  execFile: typeof ExecFileFunction,
  binary: string,
  argumentsValue: readonly string[],
  label: string,
): Promise<{ readonly stdout: string; readonly stderr: string }> {
  return new Promise((resolve, reject) => {
    const options: ExecFileOptionsWithStringEncoding = {
      encoding: 'utf8',
      env: { LC_ALL: 'C', PATH: '/usr/bin:/bin' },
      maxBuffer: MAX_ACL_PROBE_OUTPUT_BYTES,
      timeout: ACL_PROBE_TIMEOUT_MS,
      windowsHide: true,
    };
    execFile(binary, [...argumentsValue], options, (error, stdout, stderr) => {
      if (error !== null) {
        reject(normalizeProbeError(error));
        return;
      }
      if (typeof stdout !== 'string' || typeof stderr !== 'string') {
        reject(validationError(`${label} ACL capability probe returned non-text output`));
        return;
      }
      if (
        new TextEncoder().encode(stdout).byteLength > MAX_ACL_PROBE_OUTPUT_BYTES ||
        new TextEncoder().encode(stderr).byteLength > MAX_ACL_PROBE_OUTPUT_BYTES
      ) {
        reject(validationError(`${label} ACL capability probe output exceeded its bound`));
        return;
      }
      if (stderr.length > 0) {
        reject(validationError(`${label} ACL capability probe returned diagnostic output`));
        return;
      }
      resolve({ stdout, stderr });
    });
  });
}

/**
 * ACL inspection is a capability, not an optional enhancement. If the fixed
 * system probe cannot run (including Node's child-process permission model),
 * callers fail closed instead of falling back to mode bits.
 */
export async function assertNoNonOwnerWriteAcl(
  path: string,
  label: string,
  checkDefaultWrite = true,
): Promise<void> {
  if (
    typeof path !== 'string' ||
    path.length === 0 ||
    path.length > 4_096 ||
    !path.startsWith('/') ||
    hasControlCharacter(path)
  ) {
    throw validationError(`${label} is not a valid native ACL probe path`);
  }
  const platform: NativePlatform | null =
    process.platform === 'darwin' ? 'darwin' : process.platform === 'linux' ? 'linux' : null;
  if (platform === null) {
    throw validationError('native ACL checks are unsupported on this platform');
  }
  let execFile: typeof ExecFileFunction;
  try {
    ({ execFile } = await import('node:child_process'));
  } catch {
    throw validationError(`${label} ACL capability probe was unavailable`);
  }

  if (platform === 'darwin') {
    try {
      const result = await executeAclProbe(execFile, '/bin/ls', ['-lde', path], label);
      parseMacAclProbeOutput(result.stdout);
      return;
    } catch (error) {
      if (error instanceof TransportError) throw error;
      throw validationError(`${label} ACL capability probe was unavailable`);
    }
  }

  for (const binary of ['/usr/bin/getfacl', '/bin/getfacl']) {
    try {
      const result = await executeAclProbe(execFile, binary, ['-p', path], label);
      parseGetfaclProbeOutput(result.stdout, path, checkDefaultWrite);
      return;
    } catch (error) {
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        error.code === 'ENOENT'
      ) {
        continue;
      }
      if (error instanceof TransportError) throw error;
      throw validationError(`${label} getfacl capability probe was unavailable`);
    }
  }
  throw validationError(`${label} getfacl capability probe was unavailable`);
}
