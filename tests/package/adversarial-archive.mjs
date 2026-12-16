import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildHarnessEnvironment } from '../../scripts/package/harness-environment.mjs';
import {
  assertPackMembers,
  assertSafePackText,
  assertTarEntryTypes,
  packageFileAllowed,
  tarOutputLines,
} from '../../scripts/package/archive-policy.mjs';

function writeString(header, offset, length, value) {
  header.write(value.slice(0, length), offset, length, 'utf8');
}

function writeOctal(header, offset, length, value, checksum = false) {
  const text = checksum
    ? `${value.toString(8).padStart(length - 2, '0')}\0 `
    : `${value.toString(8).padStart(length - 1, '0')}\0`;
  writeString(header, offset, length, text);
}

function tarHeader({ name, type = '0', linkName = '', body = Buffer.alloc(0) }) {
  const header = Buffer.alloc(512);
  writeString(header, 0, 100, name);
  writeOctal(header, 100, 8, 0o644);
  writeOctal(header, 108, 8, 0);
  writeOctal(header, 116, 8, 0);
  writeOctal(header, 124, 12, body.byteLength);
  writeOctal(header, 136, 12, 0);
  header.fill(0x20, 148, 156);
  header[156] = type.charCodeAt(0);
  writeString(header, 157, 100, linkName);
  writeString(header, 257, 6, 'ustar\0');
  writeString(header, 263, 2, '00');
  writeString(header, 265, 32, 'package');
  writeString(header, 297, 32, 'package');
  const checksum = header.reduce((total, byte) => total + byte, 0);
  writeOctal(header, 148, 8, checksum, true);
  const padding = Buffer.alloc((512 - (body.byteLength % 512)) % 512);
  return Buffer.concat([header, body, padding]);
}

function createTar(entries) {
  return gzipSync(Buffer.concat([...entries.map((entry) => tarHeader(entry)), Buffer.alloc(1024)]));
}

function tarListing(archivePath) {
  const listed = spawnSync('tar', ['-tzf', archivePath], { encoding: 'utf8' });
  if (listed.status !== 0) throw new Error(String(listed.stderr));
  const verbose = spawnSync('tar', ['-tvzf', archivePath], { encoding: 'utf8' });
  if (verbose.status !== 0) throw new Error(String(verbose.stderr));
  return { members: tarOutputLines(listed.stdout), verbose: verbose.stdout };
}

async function expectRejected(label, entries, pattern) {
  const root = await mkdtemp(join(tmpdir(), `amocli-package-${label}-`));
  const archivePath = join(root, `${label}.tgz`);
  try {
    await writeFile(archivePath, createTar(entries));
    const { members, verbose } = tarListing(archivePath);
    assert.throws(() => assertPackMembers(members, verbose), pattern, label);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

assert.equal(packageFileAllowed('package/skills/amocli/SKILL.md'), true);
assert.equal(packageFileAllowed('package/skills/amocli/extra.md'), false);
assert.equal(packageFileAllowed('package/skills/../amocli/SKILL.md'), false);
await expectRejected(
  'skill-symlink',
  [{ name: 'package/skills/amocli/SKILL.md', type: '2', linkName: 'other.md' }],
  /unsupported entry type/u,
);

await expectRejected(
  'symlink',
  [
    { name: 'package/', type: '5' },
    { name: 'package/dist/', type: '5' },
    { name: 'package/dist/target.js', body: Buffer.from('export {}\n') },
    { name: 'package/dist/link.js', type: '2', linkName: 'target.js' },
  ],
  /unsupported entry type/u,
);

await expectRejected(
  'hardlink',
  [
    { name: 'package/', type: '5' },
    { name: 'package/dist/', type: '5' },
    { name: 'package/dist/target.js', body: Buffer.from('export {}\n') },
    { name: 'package/dist/link.js', type: '1', linkName: 'target.js' },
  ],
  /unsupported entry type/u,
);

await expectRejected(
  'traversal',
  [
    { name: 'package/package.json', body: Buffer.from('{}\\n') },
    { name: 'package/dist/index.js', body: Buffer.from('export {}\\n') },
    { name: 'package/../escape.js', body: Buffer.from('not packaged\\n') },
  ],
  /non-runtime members/u,
);

const spaceRoot = await mkdtemp(join(tmpdir(), 'amocli-package-space-'));
try {
  const archivePath = join(spaceRoot, 'space.tgz');
  await writeFile(
    archivePath,
    createTar([
      { name: 'package/package.json', body: Buffer.from('{}\\n') },
      { name: 'package/dist/index.js', body: Buffer.from('export {}\\n') },
      { name: 'package/dist/name with spaces.js', body: Buffer.from('export {}\\n') },
    ]),
  );
  const { members, verbose } = tarListing(archivePath);
  assert.doesNotThrow(() => assertTarEntryTypes(members, verbose));
  assert.doesNotThrow(() => assertPackMembers(members, verbose));
} finally {
  await rm(spaceRoot, { recursive: true, force: true });
}

for (const marker of [
  'PRIVATE KEY',
  'ENCRYPTED PRIVATE KEY',
  'RSA PRIVATE KEY',
  'EC PRIVATE KEY',
  'OPENSSH PRIVATE KEY',
  'PKCS8 PRIVATE KEY',
]) {
  assert.throws(
    () => assertSafePackText('package/dist/canary.js', `-----BEGIN ${marker}-----\n`),
    /potential secret pattern/u,
    marker,
  );
}
assert.doesNotThrow(() => assertSafePackText('package/dist/safe.js', 'export const value = 1;\n'));

const cleanEnvironment = buildHarnessEnvironment(
  {
    PATH: '/trusted/bin',
    HOME: '/trusted/home',
    DATABASE_URL: 'postgres://user:password@db.example.test/secret',
    AMOCRM_TOKEN: 'fixture-token-must-not-pass',
    NODE_OPTIONS: '--require=/untrusted/preload.cjs',
    HTTPS_PROXY: 'http://proxy.example.test',
  },
  '/trusted/network-guard.mjs',
);
assert.deepEqual(cleanEnvironment, {
  PATH: '/trusted/bin',
  HOME: '/trusted/home',
  NODE_OPTIONS: '--import=/trusted/network-guard.mjs',
  NO_PROXY: 'localhost,127.0.0.1,::1',
  no_proxy: 'localhost,127.0.0.1,::1',
  npm_config_audit: 'false',
  npm_config_fund: 'false',
});
assert.throws(
  () => buildHarnessEnvironment({}, '/trusted/network-guard.mjs', { DATABASE_URL: 'forbidden' }),
  /unsafe harness environment override/u,
);

process.stdout.write(
  'Package adversarial archive and private-key canary fixtures passed before artifact verification\n',
);
