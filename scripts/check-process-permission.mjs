import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

assert.throws(
  () => spawnSync(process.execPath, ['--version'], { env: {} }),
  (error) => error?.code === 'ERR_ACCESS_DENIED',
);

process.stdout.write('Node named child_process import denied by permission model\n');
