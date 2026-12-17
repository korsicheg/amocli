import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { verifyArchives } from './verify-archive.mjs';
import { checkRegistry, compareVersions } from './registry.mjs';

test('stable versions compare numerically and reject prereleases', () => {
  assert.equal(compareVersions('1.10.0', '1.9.9'), 1);
  assert.equal(compareVersions('1.0.0', '1.0.0'), 0);
  assert.throws(() => compareVersions('1.0.0-beta', '1.0.0'));
});

test('registry guards replay, downgrade and exact tarball', async () => {
  const root = mkdtempSync(join(tmpdir(), 'registry-test-'));
  const archive = join(root, 'release.tgz');
  writeFileSync(archive, 'release bytes');
  const original = globalThis.fetch;
  let latest = '1.2.2';
  let versions = { '1.2.2': {} };
  let bytes = 'release bytes';
  globalThis.fetch = async (url) =>
    url.endsWith('%40mxl%2Famocli')
      ? new globalThis.Response(JSON.stringify({ 'dist-tags': { latest }, versions }))
      : new globalThis.Response(bytes);
  try {
    assert.equal(await checkRegistry('1.2.3', archive, 'before'), 'publish');
    latest = '1.2.3';
    versions['1.2.3'] = { dist: { tarball: 'https://registry.npmjs.org/package.tgz' } };
    assert.equal(await checkRegistry('1.2.3', archive, 'before'), 'verified');
    bytes = 'different';
    await assert.rejects(checkRegistry('1.2.3', archive, 'after'));
    latest = '1.2.4';
    await assert.rejects(checkRegistry('1.2.3', archive, 'before'));
    latest = '1.2.2';
    versions = { '1.2.2': {}, '1.3.0-beta.1': {} };
    await assert.rejects(checkRegistry('1.2.3', archive, 'before'));
  } finally {
    globalThis.fetch = original;
    rmSync(root, { recursive: true, force: true });
  }
});

test('archive verification rejects content, identity, secrets and missing skill', () => {
  const root = mkdtempSync(join(tmpdir(), 'release-test-'));
  try {
    const dir = join(root, 'package');
    mkdirSync(join(dir, 'dist'), { recursive: true });
    mkdirSync(join(dir, 'skills/amocli'), { recursive: true });
    const put = (p, value) => writeFileSync(join(dir, p), value);
    put('package.json', JSON.stringify({ name: '@mxl/amocli', version: '1.2.3' }));
    put('dist/index.js', 'export {};');
    put('skills/amocli/SKILL.md', 'skill');
    for (const p of ['README.md', 'LICENSE', 'THIRD_PARTY_NOTICES.md']) put(p, p);
    const pack = (name) => {
      execFileSync('tar', ['-czf', join(root, name), '-C', root, 'package']);
      return join(root, name);
    };
    // npm archives do not include parent directories for skill files.
    const npmPack = (name) => {
      execFileSync('tar', [
        '-czf',
        join(root, name),
        '-C',
        root,
        'package/package.json',
        'package/dist/index.js',
        'package/skills/amocli/SKILL.md',
        'package/README.md',
        'package/LICENSE',
        'package/THIRD_PARTY_NOTICES.md',
      ]);
      return join(root, name);
    };
    const a = npmPack('a.tgz');
    const b = npmPack('b.tgz');
    assert.match(verifyArchives(a, b, 'v1.2.3'), /^[a-f0-9]{64}$/u);
    assert.throws(() => verifyArchives(a, b, 'v1.2.4'));
    put('dist/index.js', 'changed');
    npmPack('b.tgz');
    assert.throws(() => verifyArchives(a, b, 'v1.2.3'));
    put('dist/index.js', '-----BEGIN PRIVATE KEY-----');
    npmPack('b.tgz');
    assert.throws(() => verifyArchives(b, b, 'v1.2.3'));
    assert.throws(() => verifyArchives(pack('dirs.tgz'), a, 'v1.2.3'));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
