import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import {
  assertPackMembers,
  assertSafePackText,
  tarOutputLines,
} from '../package/archive-policy.mjs';

function tar(args) {
  const result = spawnSync('tar', args, { maxBuffer: 32 * 1024 * 1024, timeout: 30000 });
  if (result.error || result.status !== 0) throw new Error('tar failed to read archive');
  return result.stdout;
}

function inspect(archive) {
  const members = tarOutputLines(tar(['-tzf', archive]));
  const verbose = tar(['-tvzf', archive]);
  assertPackMembers(members, verbose);
  for (const required of [
    'package/skills/amocli/SKILL.md',
    'package/README.md',
    'package/LICENSE',
    'package/THIRD_PARTY_NOTICES.md',
  ]) {
    if (!members.includes(required)) throw new Error(`archive omitted ${required}`);
  }
  const files = new Map();
  for (const [index, member] of members.entries()) {
    if (member.endsWith('/')) continue;
    const bytes = tar(['-xOzf', archive, member]);
    assertSafePackText(member, bytes.toString('utf8'));
    files.set(
      member,
      `${tarOutputLines(verbose)[index].slice(0, 10)}:${createHash('sha256').update(bytes).digest('hex')}`,
    );
  }
  return files;
}

export function verifyArchives(release, built, tag) {
  if (!/^v(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/u.test(tag))
    throw new Error('tag must be a stable vMAJOR.MINOR.PATCH');
  const a = inspect(release);
  const b = inspect(built);
  if (JSON.stringify([...a].sort()) !== JSON.stringify([...b].sort()))
    throw new Error('release archive differs from clean build');
  const pkg = JSON.parse(tar(['-xOzf', release, 'package/package.json']).toString('utf8'));
  if (pkg.name !== '@mxl/amocli' || pkg.version !== tag.slice(1))
    throw new Error('package identity does not match tag');
  return createHash('sha256').update(readFileSync(release)).digest('hex');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    process.stdout.write(`${verifyArchives(process.argv[2], process.argv[3], process.argv[4])}\n`);
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}
