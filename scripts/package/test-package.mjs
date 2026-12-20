import { spawnSync } from 'node:child_process';
import {
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertPackMembers, assertSafePackText, tarOutputLines } from './archive-policy.mjs';
import { assertBuildOutputs, expectedBuildOutputs } from './build-outputs.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const temp = await realpath(await mkdtemp(join(tmpdir(), 'amocli-package-')));
const sandbox = join(temp, 'sandbox');
const env = {
  PATH: `${dirname(process.execPath)}:${process.env.PATH ?? ''}`,
  HOME: join(temp, 'home'),
  LANG: 'C',
  npm_config_userconfig: join(temp, 'empty-npmrc'),
  npm_config_globalconfig: join(temp, 'empty-global-npmrc'),
  npm_config_cache: join(temp, 'npm-cache'),
  npm_config_audit: 'false',
  npm_config_fund: 'false',
};
function run(command, args, cwd = root, extra = {}, checkWarnings = false) {
  const result = spawnSync(command, args, {
    cwd,
    env: { ...env, ...extra },
    encoding: 'utf8',
    timeout: 180000,
    maxBuffer: 8 * 1024 * 1024,
  });
  if (result.error || result.status !== 0) {
    throw new Error(
      `${command} failed: ${result.error?.message ?? `exit ${result.status}`}\n${result.stderr}`,
    );
  }
  const warnings = result.stderr
    .split('\n')
    .filter((line) => /npm warn (?:publish|pkg)/iu.test(line))
    .filter(
      (line) =>
        !/npm warn publish This command requires you to be logged in .*\(dry-run\)/u.test(line),
    );
  if (checkWarnings && warnings.length > 0) {
    throw new Error(`npm publish warning:\n${warnings.join('\n')}`);
  }
  return result.stdout;
}
try {
  await mkdir(sandbox);
  await mkdir(env.HOME);
  run(process.execPath, ['scripts/clean-build.mjs']);
  for (const path of ['dist/cli/main.js', 'dist/mcp/main.js']) {
    if (((await stat(join(root, path))).mode & 0o111) === 0) {
      throw new Error(`${path} is not executable`);
    }
  }
  run(
    'npm',
    ['publish', '--dry-run', '--access', 'public', '--ignore-scripts', '--offline'],
    root,
    {},
    true,
  );
  const manifestCopy = join(temp, 'manifest');
  await mkdir(manifestCopy);
  await copyFile(join(root, 'package.json'), join(manifestCopy, 'package.json'));
  run('npm', ['pkg', 'fix'], manifestCopy);
  const original = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
  const normalized = JSON.parse(await readFile(join(manifestCopy, 'package.json'), 'utf8'));
  if (JSON.stringify(original.bin) !== JSON.stringify(normalized.bin)) {
    throw new Error('npm pkg fix changed bin targets');
  }
  const packed = JSON.parse(
    run('npm', ['pack', '--json', '--ignore-scripts', '--pack-destination', temp]),
  );
  if (packed.length !== 1) throw new Error('npm pack did not return one artifact');
  if (packed[0].name !== '@mxl/amocli' || packed[0].filename !== 'mxl-amocli-0.3.3.tgz') {
    throw new Error('npm pack returned an unexpected package name or tarball filename');
  }
  const artifact = join(temp, packed[0].filename);
  const members = tarOutputLines(run('tar', ['-tzf', artifact]));
  assertPackMembers(
    members,
    run('tar', ['-tvzf', artifact]),
    packed[0].files.map((f) => `package/${f.path}`),
  );
  assertBuildOutputs(
    members
      .filter((member) => member.startsWith('package/dist/') && !member.endsWith('/'))
      .map((member) => member.slice('package/'.length)),
    expectedBuildOutputs(root),
  );
  for (const member of members.filter((name) => !name.endsWith('/'))) {
    assertSafePackText(member, run('tar', ['-xOf', artifact, member]));
  }
  for (const required of [
    'package/README.md',
    'package/LICENSE',
    'package/THIRD_PARTY_NOTICES.md',
    'package/skills/amocli/SKILL.md',
  ]) {
    if (!members.includes(required)) throw new Error(`archive omitted ${required}`);
  }
  await writeFile(join(sandbox, 'package.json'), JSON.stringify({ private: true, type: 'module' }));
  run(
    'npm',
    [
      'install',
      '--ignore-scripts',
      '--no-package-lock',
      artifact,
      '@modelcontextprotocol/client@2.0.0',
    ],
    sandbox,
  );
  await copyFile(
    join(root, 'scripts/package/verify-installed.mjs'),
    join(sandbox, 'verify-installed.mjs'),
  );
  await copyFile(join(root, 'scripts/network-guard.mjs'), join(sandbox, 'network-guard.mjs'));
  const guard = `--import=${join(sandbox, 'network-guard.mjs')}`;
  process.stdout.write(
    run(process.execPath, ['verify-installed.mjs'], sandbox, { NODE_OPTIONS: guard }),
  );
  await mkdir(join(sandbox, 'scripts'));
  const smoke = (await readFile(join(root, 'scripts/mcp-http-smoke.mjs'), 'utf8')).replace(
    "resolve(repositoryRoot, 'dist/mcp/main.js')",
    "resolve(repositoryRoot, 'node_modules/.bin/amocli-mcp')",
  );
  await writeFile(join(sandbox, 'scripts/http-smoke.mjs'), smoke);
  process.stdout.write(
    run(process.execPath, ['scripts/http-smoke.mjs'], sandbox, { NODE_OPTIONS: guard }),
  );
  process.stdout.write(
    `npm tarball verified: ${members.length} members; Node ${process.versions.node}\n`,
  );
} finally {
  await rm(temp, { recursive: true, force: true });
}
