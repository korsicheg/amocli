import { describe, expect, it } from 'vitest';
import { runCli } from '../../../src/cli/index.js';

describe('CLI offline contract', () => {
  it('supports resource help and version without runtime configuration', () => {
    const root = runCli(['--help']);
    expect(root.exitCode).toBe(0);
    expect(root.stdout).toContain('leads');
    expect(root.stdout).toContain('contacts');
    expect(root.stdout).not.toMatch(/^\s+(?:operations|ops|schema|call)\s/m);
    expect(root.stdout).not.toContain('--human');
    expect(root.stdout).not.toContain('--status');
    const leads = runCli(['leads', '--help']);
    expect(leads.exitCode).toBe(0);
    expect(leads.stdout).toContain('get');
    expect(leads.stdout).toContain('list');
    expect(runCli(['--version'])).toEqual({ exitCode: 0, stdout: 'amocli 0.6.0\n' });
  });

  it('rejects removed commands and global options even with explicit help', () => {
    for (const command of [['operations'], ['ops'], ['schema'], ['call']]) {
      expect(runCli([...command, '--help']).exitCode, command.join(' ')).toBe(2);
    }
    expect(runCli(['--status']).exitCode).toBe(2);
    expect(runCli(['leads', 'list', '--human']).exitCode).toBe(2);
  });

  it('produces deterministic resource discovery output', () => {
    expect(runCli(['leads', 'get', '--help', '--json'])).toEqual(
      runCli(['leads', 'get', '--help', '--json']),
    );
  });

  it('rejects unknown options and duplicates', () => {
    const tokenResult = runCli(['leads', 'list', '--token', 'secret']);
    expect(tokenResult.exitCode).toBe(2);
    expect(tokenResult.stderr).toContain('Unknown option: --token');
    expect(runCli(['leads', 'list', '--dry-run', '--dry-run']).stderr).toContain(
      'Duplicate option: --dry-run',
    );
    expect(runCli(['leads', 'list', '--host', 'evil.test']).exitCode).toBe(2);
  });

  it('reports missing live composition without reading credentials', () => {
    expect(runCli(['leads', 'list'])).toEqual({
      exitCode: 3,
      stderr: 'Live execution is unavailable: no runtime executor is configured.\n',
    });
  });
});
