import { chmod, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
for (const path of ['dist/cli/main.js', 'dist/mcp/main.js']) {
  const file = resolve(root, path);
  if (!(await readFile(file, 'utf8')).startsWith('#!/usr/bin/env node\n')) {
    throw new Error(`${path} is missing the Node shebang`);
  }
  await chmod(file, 0o755);
}
