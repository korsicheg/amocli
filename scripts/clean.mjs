import { readdir, rm } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const knownPaths = ['dist', 'coverage', '.tmp', 'test-output', 'test-results', '.DS_Store'];
const entries = await readdir(repositoryRoot, { withFileTypes: true });
const generatedFiles = entries
  .filter(
    (entry) =>
      entry.isFile() && (entry.name.endsWith('.tgz') || entry.name.startsWith('pnpm-debug.log')),
  )
  .map((entry) => entry.name);

await Promise.all([
  ...knownPaths.map((entry) =>
    rm(resolve(repositoryRoot, entry), { force: true, recursive: true }),
  ),
  ...generatedFiles.map((entry) => rm(resolve(repositoryRoot, entry), { force: true })),
]);
