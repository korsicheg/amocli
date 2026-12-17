import { spawnSync } from 'node:child_process';
import { rm } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertDistOutputs, expectedBuildOutputs } from './package/build-outputs.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
// Validate the destination before removing only the repository's fixed dist path.
if (process.argv[2] === '--verify-only') {
  await assertDistOutputs(root);
  process.exit(0);
}
if (process.argv.length > 2 && process.argv[2] !== '--clean-only')
  throw new Error('invalid build option');
expectedBuildOutputs(root);
await rm(resolve(root, 'dist'), { recursive: true, force: true });
if (process.argv[2] === '--clean-only') process.exit(0);
const result = spawnSync(
  process.execPath,
  ['node_modules/typescript/bin/tsc', '-p', 'tsconfig.build.json'],
  { cwd: root, stdio: 'inherit' },
);
if (result.error) throw result.error;
if (result.status !== 0) throw new Error(`tsc failed (${result.status ?? result.signal})`);
await import('./mark-bin-executable.mjs');
await assertDistOutputs(root);
