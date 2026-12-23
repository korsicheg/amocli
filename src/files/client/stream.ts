import { randomUUID } from 'node:crypto';
import { constants, type Stats } from 'node:fs';
import { link, lstat, open, realpath, unlink, type FileHandle } from 'node:fs/promises';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { assertNoNonOwnerWriteAcl } from './acl.js';
import { TransportError, validationError, upstreamError } from '../../transport/index.js';

// Read from `constants`, as Windows lacks O_DIRECTORY and O_NOFOLLOW and a named import would fail there.
const { O_CREAT, O_DIRECTORY, O_EXCL, O_NOFOLLOW, O_RDONLY, O_WRONLY } = constants;

export const MAX_FILE_PART_BYTES = 64 * 1024 * 1024;
export const MAX_FILE_TRANSFER_BYTES = 8 * 1024 * 1024 * 1024;

export type FilePart = Uint8Array;

export interface FileIdentity {
  readonly dev: number;
  readonly ino: number;
}

type FileStats = Awaited<ReturnType<typeof lstat>>;

function abortReason(signal: AbortSignal | undefined): Error {
  return signal?.reason instanceof Error
    ? signal.reason
    : new DOMException('aborted', 'AbortError');
}

function throwIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) throw abortReason(signal);
}

function hasControlCharacter(value: string): boolean {
  return [...value].some((character) => {
    const codePoint = character.codePointAt(0);
    return codePoint !== undefined && (codePoint <= 0x1f || codePoint === 0x7f);
  });
}

function isMissing(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT';
}

function isExisting(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'EEXIST';
}

function currentUid(): number | undefined {
  return typeof process.getuid === 'function' ? process.getuid() : undefined;
}

function isNumericStats(value: FileStats): value is Stats {
  return (
    typeof value.dev === 'number' &&
    typeof value.ino === 'number' &&
    typeof value.mode === 'number' &&
    typeof value.uid === 'number'
  );
}

function identity(metadata: Stats): FileIdentity {
  return { dev: metadata.dev, ino: metadata.ino };
}

function sameIdentity(left: FileIdentity, right: FileIdentity): boolean {
  return left.dev === right.dev && left.ino === right.ino;
}

function assertAbsolute(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.length === 0 || !value.startsWith('/')) {
    throw validationError(`${label} must be an absolute path`);
  }
  return value;
}

function hasTraversal(value: string): boolean {
  return value.split(/[\\/]+/u).some((component) => component === '..');
}

function assertNoTraversal(value: string, label: string): void {
  if (hasTraversal(value)) throw validationError(`${label} must not contain path traversal`);
}

function isWithin(root: string, target: string): boolean {
  const remainder = relative(root, target);
  return remainder === '' || (remainder !== '..' && !remainder.startsWith(`..${sep}`));
}

function assertTrustedDirectoryMetadata(metadata: FileStats, label: string): FileIdentity {
  if (!isNumericStats(metadata)) {
    throw validationError(`${label} returned unsupported file identity data`);
  }
  const uid = currentUid();
  if (
    !metadata.isDirectory() ||
    metadata.isSymbolicLink() ||
    (metadata.mode & 0o022) !== 0 ||
    (metadata.mode & 0o700) !== 0o700 ||
    uid === undefined ||
    metadata.uid !== uid
  ) {
    throw validationError(`${label} must be an owner-trusted 0700-or-stricter directory`);
  }
  return identity(metadata);
}

async function assertTrustedAncestorChain(path: string): Promise<void> {
  let current = path;
  const uid = currentUid();
  while (true) {
    const metadata = await lstat(current).catch(() => undefined);
    if (
      metadata === undefined ||
      !isNumericStats(metadata) ||
      !metadata.isDirectory() ||
      metadata.isSymbolicLink() ||
      (metadata.mode & 0o022) !== 0 ||
      uid === undefined ||
      (metadata.uid !== uid && metadata.uid !== 0)
    ) {
      throw validationError(`untrusted ancestor directory: ${current}`);
    }
    // Ancestor default ACLs affect newly created children, not the existing
    // directory chain whose effective access ACLs are checked individually.
    await assertNoNonOwnerWriteAcl(current, `ancestor ${current}`, current === path);
    const parent = dirname(current);
    if (parent === current) return;
    current = parent;
  }
}

async function closeHandle(handle: FileHandle | undefined): Promise<void> {
  await handle?.close().catch(() => undefined);
}

async function assertRegularDirectory(path: string, label: string): Promise<string> {
  const parsed = assertAbsolute(path, label);
  assertNoTraversal(parsed, label);
  let metadata: FileStats;
  try {
    metadata = await lstat(parsed);
  } catch {
    throw validationError(`${label} is not a safe directory`);
  }
  assertTrustedDirectoryMetadata(metadata, label);
  const canonical = await realpath(parsed).catch(() => {
    throw validationError(`${label} is not a safe directory`);
  });
  await assertTrustedAncestorChain(canonical);
  return canonical;
}

async function openTrustedDirectory(
  path: string,
  label: string,
): Promise<{
  readonly handle: FileHandle;
  readonly identity: FileIdentity;
}> {
  let handle: FileHandle | undefined;
  try {
    const beforeMetadata = await lstat(path);
    const beforeIdentity = assertTrustedDirectoryMetadata(beforeMetadata, label);
    handle = await open(path, O_RDONLY | O_DIRECTORY | O_NOFOLLOW);
    const metadata = await handle.stat();
    const directoryIdentity = assertTrustedDirectoryMetadata(metadata, label);
    const actualPath = await realpath(path);
    if (actualPath !== path || !sameIdentity(beforeIdentity, directoryIdentity)) {
      throw validationError(`${label} changed during safe opening`);
    }
    await assertNoNonOwnerWriteAcl(path, label);
    return { handle, identity: directoryIdentity };
  } catch (error) {
    await closeHandle(handle);
    if (error instanceof TransportError) throw error;
    throw validationError(`${label} could not be opened safely`);
  }
}

async function openTrustedDirectoryTree(
  rootPath: string,
  parentPath: string,
): Promise<{
  readonly rootHandle: FileHandle;
  readonly rootIdentity: FileIdentity;
  readonly parentHandle: FileHandle;
  readonly parentIdentity: FileIdentity;
}> {
  const root = await openTrustedDirectory(rootPath, 'allowed local root');
  if (parentPath === rootPath) {
    return {
      rootHandle: root.handle,
      rootIdentity: root.identity,
      parentHandle: root.handle,
      parentIdentity: root.identity,
    };
  }
  const pathRemainder = relative(rootPath, parentPath);
  if (
    pathRemainder === '' ||
    pathRemainder === '..' ||
    pathRemainder.startsWith(`..${sep}`) ||
    pathRemainder.includes('\\')
  ) {
    await closeHandle(root.handle);
    throw validationError('destination parent must be inside the allowed local root');
  }
  const components = pathRemainder.split(sep);
  let checkedPath = rootPath;
  try {
    for (const component of components) {
      if (component.length === 0 || component === '.' || component === '..') {
        throw validationError('destination parent contains an invalid directory component');
      }
      checkedPath = join(checkedPath, component);
      const metadata = await lstat(checkedPath);
      assertTrustedDirectoryMetadata(metadata, `destination ancestor ${checkedPath}`);
      await assertNoNonOwnerWriteAcl(checkedPath, `destination ancestor ${checkedPath}`);
    }
    const parent = await openTrustedDirectory(parentPath, 'destination parent');
    return {
      rootHandle: root.handle,
      rootIdentity: root.identity,
      parentHandle: parent.handle,
      parentIdentity: parent.identity,
    };
  } catch (error) {
    await closeHandle(root.handle);
    throw error instanceof TransportError
      ? error
      : validationError('destination parent could not be opened safely');
  }
}

export type SafeSourceFile = {
  readonly path: string;
  readonly size: number;
  readonly handle: FileHandle;
};

export async function openSafeSourceFile(
  path: unknown,
  allowedRoot: string,
): Promise<SafeSourceFile> {
  const root = await assertRegularDirectory(allowedRoot, 'allowed local root');
  const sourcePath = assertAbsolute(path, 'source path');
  assertNoTraversal(sourcePath, 'source path');
  let metadata: FileStats;
  try {
    metadata = await lstat(sourcePath);
  } catch {
    throw validationError('source path could not be inspected safely');
  }
  if (!isNumericStats(metadata) || !metadata.isFile() || metadata.isSymbolicLink()) {
    throw validationError('source path must be a regular non-symlink file');
  }
  const canonicalPath = await realpath(sourcePath).catch(() => {
    throw validationError('source path could not be resolved safely');
  });
  if (!isWithin(root, canonicalPath) || canonicalPath === root) {
    throw validationError('source path must be inside the configured local root');
  }
  if (!Number.isSafeInteger(metadata.size) || metadata.size < 0) {
    throw validationError('source file size is not a safe integer');
  }
  let handle: FileHandle | undefined;
  try {
    handle = await open(sourcePath, O_RDONLY | O_NOFOLLOW);
    const opened = await handle.stat();
    if (
      !isNumericStats(opened) ||
      !opened.isFile() ||
      opened.isSymbolicLink() ||
      !sameIdentity(identity(opened), identity(metadata))
    ) {
      throw validationError('source file changed during safe inspection');
    }
    return { path: sourcePath, size: opened.size, handle };
  } catch (error) {
    await closeHandle(handle);
    if (error instanceof TransportError) throw error;
    throw validationError('source file could not be opened safely');
  }
}

export async function allowedLocalRoot(path: unknown): Promise<string> {
  return assertRegularDirectory(assertAbsolute(path, 'allowed local root'), 'allowed local root');
}

export function validatePartSize(value: unknown, label = 'part size'): number {
  if (
    typeof value !== 'number' ||
    !Number.isSafeInteger(value) ||
    value <= 0 ||
    value > MAX_FILE_PART_BYTES
  ) {
    throw validationError(`${label} must be a positive bounded safe integer`);
  }
  return value;
}

/** Yield bounded buffers without ever reading the complete source file. */
export async function* readFileParts(
  handle: FileHandle,
  fileSize: number,
  partSize: number,
  signal?: AbortSignal,
): AsyncGenerator<FilePart> {
  if (!Number.isSafeInteger(fileSize) || fileSize < 0) {
    throw validationError('file size must be a non-negative safe integer');
  }
  const maximum = validatePartSize(partSize);
  let offset = 0;
  let yielded = false;
  while (offset < fileSize) {
    throwIfAborted(signal);
    const requested = Math.min(maximum, fileSize - offset);
    const buffer = Buffer.allocUnsafe(requested);
    let result: { readonly bytesRead: number };
    try {
      result = await handle.read(buffer, 0, requested, offset);
    } catch {
      throw upstreamError('source file could not be read', false);
    }
    if (result.bytesRead <= 0) throw upstreamError('source file ended unexpectedly', false);
    offset += result.bytesRead;
    yielded = true;
    yield buffer.subarray(0, result.bytesRead);
  }
  if (!yielded) yield new Uint8Array(0);
}

export interface SafeSourceStreamOptions {
  readonly allowedLocalRoot: string;
  readonly maxPartSize: number;
  readonly signal?: AbortSignal;
}

/** Open, validate, stream and close a local source under the configured root. */
export async function* streamFileParts(
  sourcePath: unknown,
  options: SafeSourceStreamOptions,
): AsyncGenerator<FilePart> {
  const root = await assertRegularDirectory(options.allowedLocalRoot, 'allowed local root');
  const source = await openSafeSourceFile(sourcePath, root);
  try {
    yield* readFileParts(source.handle, source.size, options.maxPartSize, options.signal);
  } finally {
    await closeHandle(source.handle);
  }
}

export interface SafeDownloadPath {
  readonly destinationPath: string;
  readonly localRoot: string;
  readonly parentPath: string;
  readonly destinationName: string;
  readonly rootHandle: FileHandle;
  readonly rootIdentity: FileIdentity;
  readonly parentHandle: FileHandle;
  readonly parentIdentity: FileIdentity;
}

/**
 * Prepare a transfer using owner-trusted directories, retained directory
 * handles, identity snapshots, and an atomic no-overwrite publication path.
 * This is fail-closed hardening, not an OS sandbox: Node's portable fs API
 * cannot make a same-user rename that races the final syscall impossible.
 */
export async function prepareDownloadPath(
  destinationPath: unknown,
  localRoot: unknown,
): Promise<SafeDownloadPath> {
  const root = await assertRegularDirectory(
    assertAbsolute(localRoot, 'allowed local root'),
    'allowed local root',
  );
  const destination = assertAbsolute(destinationPath, 'destination path');
  assertNoTraversal(destination, 'destination path');
  const resolvedDestination = resolve(destination);
  const parentPath = await realpath(dirname(resolvedDestination)).catch(() => {
    throw validationError('destination parent must be an existing safe directory');
  });
  if (!isWithin(root, parentPath)) {
    throw validationError('destination parent must be inside the allowed local root');
  }
  const destinationName = validateFileName(basename(resolvedDestination));
  const tree = await openTrustedDirectoryTree(root, parentPath);
  const safePath: SafeDownloadPath = {
    destinationPath: resolvedDestination,
    localRoot: root,
    parentPath,
    destinationName,
    ...tree,
  };
  try {
    await lstat(join(parentPath, destinationName));
    throw validationError('destination already exists');
  } catch (error) {
    if (!isMissing(error)) {
      await closeSafeDownloadPath(safePath);
      throw error;
    }
  }
  return safePath;
}

async function assertDirectoryPlacement(
  path: string,
  handle: FileHandle,
  expectedIdentity: FileIdentity,
  label: string,
): Promise<void> {
  const handleMetadata = await handle.stat();
  const handleIdentity = assertTrustedDirectoryMetadata(handleMetadata, label);
  if (!sameIdentity(handleIdentity, expectedIdentity)) {
    throw validationError(`${label} identity changed during transfer`);
  }
  const pathnameRealPath = await realpath(path).catch(() => null);
  if (pathnameRealPath !== path) throw validationError(`${label} moved during transfer`);
  const pathnameMetadata = await lstat(path).catch(() => undefined);
  if (
    pathnameMetadata === undefined ||
    !isNumericStats(pathnameMetadata) ||
    pathnameMetadata.isSymbolicLink() ||
    !sameIdentity(identity(pathnameMetadata), expectedIdentity)
  ) {
    throw validationError(`${label} identity changed during transfer`);
  }
}

export async function assertSafeDownloadPlacement(path: SafeDownloadPath): Promise<void> {
  await assertDirectoryPlacement(
    path.localRoot,
    path.rootHandle,
    path.rootIdentity,
    'allowed local root',
  );
  if (path.parentHandle !== path.rootHandle) {
    await assertDirectoryPlacement(
      path.parentPath,
      path.parentHandle,
      path.parentIdentity,
      'destination parent',
    );
  }
}

export async function closeSafeDownloadPath(path: SafeDownloadPath): Promise<void> {
  if (path.parentHandle !== path.rootHandle) await closeHandle(path.parentHandle);
  await closeHandle(path.rootHandle);
}

export interface OwnedTemporaryFile {
  readonly path: string;
  readonly handle: FileHandle;
  readonly identity: FileIdentity;
}

export async function createOwnedTemporaryFile(
  destination: SafeDownloadPath,
): Promise<OwnedTemporaryFile> {
  await assertSafeDownloadPlacement(destination);
  const path = join(destination.localRoot, `.amocli-${randomUUID()}.part`);
  let handle: FileHandle | undefined;
  try {
    handle = await open(path, O_CREAT | O_EXCL | O_NOFOLLOW | O_WRONLY, 0o600);
    const metadata = await handle.stat();
    if (!isNumericStats(metadata) || !metadata.isFile() || metadata.isSymbolicLink()) {
      throw validationError('temporary download file is not a regular file');
    }
    await assertSafeDownloadPlacement(destination);
    const actualPath = await realpath(path).catch(() => null);
    if (actualPath !== path) throw validationError('temporary download left the trusted root');
    return { path, handle, identity: identity(metadata) };
  } catch (error) {
    await closeHandle(handle);
    if (isExisting(error)) throw validationError('temporary download path already exists');
    if (error instanceof TransportError) throw error;
    throw validationError('temporary download file could not be created safely');
  }
}

export async function writeAll(handle: FileHandle, bytes: Uint8Array): Promise<void> {
  let offset = 0;
  while (offset < bytes.byteLength) {
    const result = await handle.write(bytes, offset, bytes.byteLength - offset);
    if (result.bytesWritten <= 0) throw upstreamError('download file could not be written', false);
    offset += result.bytesWritten;
  }
}

export async function commitOwnedTemporaryFile(
  temporary: OwnedTemporaryFile,
  destination: SafeDownloadPath,
): Promise<void> {
  await assertSafeDownloadPlacement(destination);
  const openedMetadata = await temporary.handle.stat();
  if (
    !isNumericStats(openedMetadata) ||
    !sameIdentity(identity(openedMetadata), temporary.identity)
  ) {
    throw validationError('temporary download identity changed');
  }
  const pathMetadata = await lstat(temporary.path).catch(() => undefined);
  if (
    pathMetadata === undefined ||
    !isNumericStats(pathMetadata) ||
    !sameIdentity(identity(pathMetadata), temporary.identity)
  ) {
    throw validationError('temporary download was replaced before publication');
  }
  const destinationPath = join(destination.parentPath, destination.destinationName);
  try {
    await lstat(destinationPath);
    throw validationError('destination already exists');
  } catch (error) {
    if (!isMissing(error)) throw error;
  }
  try {
    await link(temporary.path, destinationPath);
  } catch (error) {
    if (isExisting(error)) throw validationError('destination already exists');
    throw upstreamError('download file could not be committed safely', false);
  } finally {
    await removeOwnedTemporaryFile(temporary);
  }
}

export async function removeOwnedTemporaryFile(
  temporary: OwnedTemporaryFile | undefined,
): Promise<void> {
  if (temporary === undefined) return;
  const metadata = await lstat(temporary.path).catch(() => undefined);
  if (
    metadata === undefined ||
    !isNumericStats(metadata) ||
    !sameIdentity(identity(metadata), temporary.identity)
  ) {
    return;
  }
  await unlink(temporary.path).catch(() => undefined);
}

export function defaultUploadName(sourcePath: string): string {
  const name = basename(sourcePath);
  if (
    name.length === 0 ||
    name === '.' ||
    name === '..' ||
    hasControlCharacter(name) ||
    name.includes('\\') ||
    name.includes('/')
  ) {
    throw validationError('file name is invalid');
  }
  return name;
}

export function validateFileName(value: unknown): string {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.length > 255 ||
    value === '.' ||
    value === '..' ||
    value.includes('\\') ||
    value.includes('/') ||
    hasControlCharacter(value)
  ) {
    throw validationError('file name is invalid');
  }
  return value;
}

export function validateContentType(value: unknown): string {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.length > 255 ||
    hasControlCharacter(value)
  ) {
    throw validationError('content type is invalid');
  }
  return value;
}

export function sourceFileName(sourcePath: string): string {
  return validateFileName(defaultUploadName(sourcePath));
}
