import { chmod, mkdtemp, mkdir, rm, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { ExternalTokenFileCredentialProvider } from '../../../src/account/index.js';

const tempParent = join(process.cwd(), 'test-output', 't05-token-file');
const tempDirectories: string[] = [];

beforeAll(async () => {
  await mkdir(tempParent, { recursive: true });
});

afterEach(async () => {
  await Promise.all(
    tempDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

describe('owner-only token file security', () => {
  it('rejects symlink paths before reading token contents', async () => {
    const directory = await mkdtemp(join(tempParent, 'case-'));
    tempDirectories.push(directory);
    const targetPath = join(directory, 'target');
    const linkPath = join(directory, 'link');
    await writeFile(targetPath, 'token-file-secret-123456789\n', { mode: 0o600 });
    await chmod(targetPath, 0o600);
    await symlink(targetPath, linkPath);
    const provider = new ExternalTokenFileCredentialProvider(linkPath);
    await expect(provider.getCredential({ audience: 'crm-service' })).rejects.toThrow(
      'token file could not be opened safely',
    );
  });
});
