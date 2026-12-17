import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

export function compareVersions(a, b) {
  const parse = (s) => {
    if (!/^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/u.test(s))
      throw new Error('non-stable version');
    return s.split('.').map(BigInt);
  };
  const x = parse(a),
    y = parse(b);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i] ? 1 : -1;
  return 0;
}

async function get(url) {
  const parsed = new URL(url);
  if (
    parsed.protocol !== 'https:' ||
    parsed.hostname !== 'registry.npmjs.org' ||
    parsed.port ||
    parsed.username ||
    parsed.password
  )
    throw new Error('untrusted registry URL');
  const res = await fetch(url, {
    signal: globalThis.AbortSignal.timeout(15000),
    redirect: 'error',
    headers: { 'cache-control': 'no-cache' },
  });
  if (!res.ok) throw new Error(`registry HTTP ${res.status}`);
  return res;
}

export async function checkRegistry(version, archive, mode) {
  if (!['before', 'after'].includes(mode)) throw new Error('invalid registry check mode');
  compareVersions(version, version);
  const metadata = await (await get('https://registry.npmjs.org/%40mxl%2Famocli')).json();
  const latest = metadata['dist-tags']?.latest;
  if (typeof latest !== 'string' || !metadata.versions || typeof metadata.versions !== 'object')
    throw new Error('registry metadata lacks latest or versions');
  const comparison = compareVersions(version, latest);
  if (comparison < 0) throw new Error('refusing downgrade');
  const existing = metadata.versions[version];
  if (mode === 'before' && !existing) {
    if (comparison <= 0) throw new Error('latest is not older than candidate');
    // A newer published version (including a prerelease) makes replay unsafe.
    for (const v of Object.keys(metadata.versions)) {
      const base = v.split('-')[0];
      if (compareVersions(base, version) >= 0)
        throw new Error('candidate is not newer than all published versions');
    }
    return 'publish';
  }
  if (!existing || comparison !== 0) throw new Error('version not published as latest');
  const expected = createHash('sha256')
    .update(await readFile(archive))
    .digest('hex');
  const actual = createHash('sha256')
    .update(Buffer.from(await (await get(existing.dist?.tarball)).arrayBuffer()))
    .digest('hex');
  if (actual !== expected) throw new Error('registry tarball SHA256 differs from release');
  return 'verified';
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  checkRegistry(process.argv[2], process.argv[3], process.argv[4]).then(
    (result) => process.stdout.write(`${result}\n`),
    (e) => {
      process.stderr.write(`${e.message}\n`);
      process.exitCode = 1;
    },
  );
}
