import { chmod, mkdtemp, mkdir, rm, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { AccountFileLock, AccountLockConfigurationError } from '../../../src/transport/index.js';

const tempParent = join(process.cwd(), 'test-output', 't05-sqlite-state');
const tempDirectories: string[] = [];

beforeAll(async () => {
  await mkdir(tempParent, { recursive: true });
});

afterEach(async () => {
  await Promise.all(
    tempDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

describe('SQLite state path security', () => {
  it('rejects a symlinked account database', async () => {
    const directory = await mkdtemp(join(tempParent, 'case-'));
    tempDirectories.push(directory);
    const target = join(directory, 'target.sqlite');
    const state = join(directory, 'amocli-account-12345.sqlite');
    await writeFile(target, '', { mode: 0o600 });
    await chmod(target, 0o600);
    await symlink(target, state);
    await expect(new AccountFileLock('12345', { directory }).acquire()).rejects.toBeInstanceOf(
      AccountLockConfigurationError,
    );
  });

  it('rejects a symlinked state root', async () => {
    const directory = await mkdtemp(join(tempParent, 'case-'));
    tempDirectories.push(directory);
    const target = join(directory, 'target');
    const linked = join(directory, 'linked');
    await mkdir(target, { mode: 0o700 });
    await symlink(target, linked);
    await expect(
      new AccountFileLock('12345', { directory: linked }).acquire(),
    ).rejects.toBeInstanceOf(AccountLockConfigurationError);
  });
});
