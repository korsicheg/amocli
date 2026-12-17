import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const repositoryRoot = resolve(import.meta.dirname, '../..');
const packageJson = JSON.parse(readFileSync(resolve(repositoryRoot, 'package.json'), 'utf8')) as {
  readonly name?: unknown;
  readonly version?: unknown;
  readonly publishConfig?: unknown;
  readonly type?: unknown;
  readonly main?: unknown;
  readonly types?: unknown;
  readonly exports?: unknown;
  readonly bin?: unknown;
  readonly files?: unknown;
  readonly scripts?: Record<string, unknown>;
};

function record(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('expected an object');
  }
  return value as Record<string, unknown>;
}

describe('package manifest contract', () => {
  it('keeps the published surface ESM-only and runtime allowlisted', () => {
    expect(packageJson.name).toBe('@mxl/amocli');
    expect(packageJson.version).toBe('0.3.1');
    expect(packageJson.publishConfig).toEqual({ access: 'public' });
    expect(packageJson.type).toBe('module');
    expect(packageJson.main).toBe('./dist/index.js');
    expect(packageJson.types).toBe('./dist/index.d.ts');
    expect(packageJson.files).toEqual([
      'dist/**/*.js',
      'dist/**/*.d.ts',
      'skills/amocli/SKILL.md',
      'NOTICE*',
      'THIRD_PARTY_NOTICES.md',
    ]);
    expect(packageJson.bin).toEqual({
      amocli: 'dist/cli/main.js',
      'amocli-mcp': 'dist/mcp/main.js',
    });
    expect(packageJson.exports).toEqual({
      '.': { types: './dist/index.d.ts', import: './dist/index.js' },
    });
  });

  it('builds cleanly before packing and keeps publication outside package scripts', () => {
    expect(packageJson.scripts?.['prepack']).toBe('node scripts/clean-build.mjs');
    expect(packageJson.scripts?.['test:package']).toContain('scripts/package/test-package.mjs');
    const manifestText = readFileSync(resolve(repositoryRoot, 'package.json'), 'utf8');
    expect(manifestText).not.toMatch(/npm\s+publish|git\s+push/u);
  });

  it('does not expose credential-bearing configuration through exports', () => {
    const exportsValue = record(packageJson.exports);
    const rootExport = record(exportsValue['.']);
    expect(Object.keys(rootExport).sort()).toEqual(['import', 'types']);
    expect(JSON.stringify(packageJson.exports)).not.toMatch(/token|secret|password|credential/iu);
  });
});
