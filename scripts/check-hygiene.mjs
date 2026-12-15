import { readFile } from 'node:fs/promises';
import { dirname, extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const scannableExtensions = new Set([
  '.cjs',
  '.js',
  '.json',
  '.mjs',
  '.md',
  '.ts',
  '.tsx',
  '.toml',
  '.txt',
  '.yaml',
  '.yml',
]);
const excludedDirectories = new Set([
  '.git',
  '.opencode',
  '.tmp',
  'coverage',
  'dist',
  'node_modules',
]);
const secretPatterns = [
  { name: 'private key', pattern: /-----BEGIN (?:RSA|EC|OPENSSH|DSA|PGP) PRIVATE KEY-----/ },
  { name: 'AWS access key', pattern: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: 'GitHub token', pattern: /\bgh[pousr]_[A-Za-z0-9_]{20,}\b/ },
  { name: 'Slack token', pattern: /\bxox[baprs]-[A-Za-z0-9-]{20,}\b/ },
  { name: 'JWT', pattern: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/ },
  {
    name: 'credential assignment',
    pattern:
      /\b(?:api[_-]?key|access[_-]?token|client[_-]?secret|secret[_-]?key|password)\b\s*[:=]\s*["']?[A-Za-z0-9+/=_-]{20,}/i,
  },
];

function runGit(args) {
  const result = spawnSync('git', args, {
    cwd: repositoryRoot,
    encoding: 'buffer',
  });
  if (result.status !== 0) {
    throw new Error(`git ${args.join(' ')} failed with code ${result.status ?? 1}`);
  }
  return result.stdout;
}

function isForbiddenPath(path) {
  const parts = path.split('/');
  const basename = parts.at(-1) ?? '';
  return (
    basename === '.env' ||
    (basename.startsWith('.env.') && basename !== '.env.example') ||
    basename === 'session.json' ||
    basename === '.DS_Store' ||
    basename.startsWith('pnpm-debug.log') ||
    basename.endsWith('.tgz') ||
    parts.some((part) => excludedDirectories.has(part))
  );
}

function isScannable(path) {
  return scannableExtensions.has(extname(path).toLowerCase());
}

const candidates = runGit(['ls-files', '--cached', '--others', '--exclude-standard', '-z'])
  .toString('utf8')
  .split('\0')
  .filter(Boolean);
const forbidden = candidates.filter(isForbiddenPath);
if (forbidden.length > 0) {
  throw new Error(`Forbidden candidate paths: ${forbidden.join(', ')}`);
}

for (const path of candidates.filter(isScannable)) {
  const content = await readFile(resolve(repositoryRoot, path), 'utf8');
  for (const { name, pattern } of secretPatterns) {
    if (pattern.test(content)) {
      throw new Error(`Potential ${name} found in ${path}`);
    }
  }
}

for (const args of [
  ['diff', '--check', '--'],
  ['diff', '--cached', '--check', '--'],
]) {
  const result = spawnSync('git', args, {
    cwd: repositoryRoot,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  if (result.status !== 0) {
    throw new Error(`git ${args.join(' ')} failed:\n${result.stdout}${result.stderr}`);
  }
}

process.stdout.write(`hygiene passed for ${candidates.length} candidate paths\n`);
