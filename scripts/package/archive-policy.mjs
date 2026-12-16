const forbiddenPathParts = new Set([
  '.env',
  '.git',
  'coverage',
  'docs',
  'evidence',
  'node_modules',
  'private',
  'references',
  'scripts',
  'specs',
  'test-output',
  'tests',
]);

export const secretPatterns = Object.freeze([
  /-----BEGIN (?:[A-Z0-9][A-Z0-9 -]* )?PRIVATE KEY-----/u,
  /\bAKIA[0-9A-Z]{16}\b/u,
  /\bgh[pousr]_[A-Za-z0-9_]{20,}\b/u,
  /\bxox[baprs]-[A-Za-z0-9-]{20,}\b/u,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/u,
  /\b(?:api[_-]?key|access[_-]?token|client[_-]?secret|secret[_-]?key|password)\b\s*[:=]\s*["']?[A-Za-z0-9+/=_-]{20,}/iu,
]);

export function packageFileAllowed(member) {
  if (!member.startsWith('package/')) return false;
  const path = member.slice('package/'.length);
  if (path === '') return member === 'package/';
  if (path === 'skills/amocli/SKILL.md') return true;
  if (
    /^(?:package\.json|README(?:\.[^/]*)?|LICEN[CS]E(?:\.[^/]*)?|NOTICE(?:\.[^/]*)?|THIRD_PARTY_NOTICES\.md)$/iu.test(
      path,
    )
  )
    return true;
  if (path.includes('\\') || path.includes('\0')) return false;
  const parts = path.split('/');
  if (
    parts.some((part) => part === '.' || part === '..') ||
    parts.some((part, index) => part.length === 0 && index !== parts.length - 1)
  ) {
    return false;
  }
  if (path.endsWith('/')) {
    return path.startsWith('dist/') && !parts.some((part) => forbiddenPathParts.has(part));
  }
  if (parts.some((part) => forbiddenPathParts.has(part))) return false;
  return /^dist\/(?:[^/]+\/)*[^/]+\.(?:js|d\.ts)$/u.test(path);
}

export function tarOutputLines(output) {
  return String(output)
    .split(/\r?\n/u)
    .filter((line) => line.length > 0);
}

export function assertTarEntryTypes(members, verboseOutput) {
  const verboseEntries = tarOutputLines(verboseOutput);
  if (verboseEntries.length !== members.length) {
    throw new Error(
      `tar verbose entry count ${verboseEntries.length} does not match member count ${members.length}`,
    );
  }
  for (const [index, entry] of verboseEntries.entries()) {
    const type = entry[0];
    if (type !== '-' && type !== 'd') {
      throw new Error(
        `tar member ${members[index] ?? index} has unsupported entry type ${type ?? '?'}`,
      );
    }
  }
}

export function assertPackMembers(members, verboseOutput, expectedFiles = undefined) {
  assertTarEntryTypes(members, verboseOutput);
  const unique = new Set(members);
  if (unique.size !== members.length) throw new Error('npm pack emitted duplicate tar members');
  const forbidden = members.filter((member) => !packageFileAllowed(member));
  if (forbidden.length > 0) {
    throw new Error(`npm pack emitted non-runtime members: ${forbidden.join(', ')}`);
  }
  const files = members.filter((member) => !member.endsWith('/'));
  if (!files.includes('package/package.json')) {
    throw new Error('npm pack omitted package.json');
  }
  if (!files.includes('package/dist/index.js')) {
    throw new Error('npm pack omitted the ESM entry point');
  }
  if (expectedFiles !== undefined) {
    const expected = [...expectedFiles].sort();
    const actual = [...files].sort();
    if (JSON.stringify(actual) !== JSON.stringify(expected)) {
      throw new Error('npm pack tar members differ from the npm pack manifest');
    }
  }
}

export function assertSafePackText(member, text) {
  for (const pattern of secretPatterns) {
    if (pattern.test(text)) throw new Error(`potential secret pattern in packaged ${member}`);
  }
}
