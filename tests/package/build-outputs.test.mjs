import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  assertBuildOutputs,
  assertDistOutputs,
  expectedBuildOutputs,
} from '../../scripts/package/build-outputs.mjs';

test('configured TypeScript outputs detect stale and missing archive entries', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'amocli-output-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, 'src', 'nested'), { recursive: true });
  await writeFile(
    join(root, 'tsconfig.build.json'),
    JSON.stringify({
      compilerOptions: { rootDir: 'src', outDir: 'dist', declaration: true, sourceMap: true },
      include: ['src/**/*.ts'],
    }),
  );
  await writeFile(join(root, 'src', 'index.ts'), 'export const x = 1;');
  await writeFile(join(root, 'src', 'nested', 'other.ts'), 'export const y = 2;');
  const expected = expectedBuildOutputs(root);
  assert.deepEqual([...expected].sort(), [
    'dist/index.d.ts',
    'dist/index.js',
    'dist/nested/other.d.ts',
    'dist/nested/other.js',
  ]);
  assertBuildOutputs([...expected], expected);
  for (const stale of ['dist/old.js', 'dist/old.d.ts']) {
    assert.throws(
      () => assertBuildOutputs([...expected, stale], expected),
      /unexpected: dist\/old/u,
    );
  }
  for (const missing of ['dist/index.js', 'dist/index.d.ts']) {
    assert.throws(
      () =>
        assertBuildOutputs(
          [...expected].filter((path) => path !== missing),
          expected,
        ),
      /missing: dist\/index/u,
    );
  }
  await mkdir(join(root, 'dist', 'nested'), { recursive: true });
  for (const path of expected) await writeFile(join(root, path), '');
  await assertDistOutputs(root);
  await writeFile(join(root, 'dist', 'old.js'), '');
  await assert.rejects(assertDistOutputs(root), /unexpected: dist\/old.js/u);
  await rm(join(root, 'dist', 'old.js'));
  await symlink(join(root, 'src'), join(root, 'dist', 'linked'));
  await assert.rejects(assertDistOutputs(root), /symlink in build output/u);
});

test('refuses unsafe compiler output configuration', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'amocli-output-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, 'src'));
  await writeFile(join(root, 'src', 'index.ts'), 'export {};');
  await writeFile(
    join(root, 'tsconfig.build.json'),
    JSON.stringify({
      compilerOptions: { rootDir: 'src', outDir: '../elsewhere', declaration: true },
      include: ['src/**/*.ts'],
    }),
  );
  assert.throws(() => expectedBuildOutputs(root), /must emit/u);
});
