import { describe, expect, it } from 'vitest';
import { runCli } from '../../src/cli/command.js';

describe('CLI contract', () => {
  it('supports help offline', () => {
    const result = runCli(['--help']);

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain('Usage: amocli');
  });

  it('supports version offline', () => {
    expect(runCli(['--version'])).toEqual({ exitCode: 0, stdout: 'amocli 0.1.0\n' });
  });

  it('supports status offline', () => {
    const result = runCli(['--status']);

    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout ?? '')).toMatchObject({
      name: 'amocli',
      mode: 'offline-bootstrap',
    });
  });

  it('reports an unknown option before help regardless of ordering', () => {
    const leading = runCli(['--unknown', '--help']);
    const trailing = runCli(['--help', '--unknown']);

    expect(leading).toEqual(trailing);
    expect(leading.stderr).toContain('Unknown option: --unknown');
  });

  it('reports an unknown option before version regardless of ordering', () => {
    const leading = runCli(['--unknown', '--version']);
    const trailing = runCli(['--version', '--unknown']);

    expect(leading).toEqual(trailing);
    expect(leading.stderr).toContain('Unknown option: --unknown');
  });

  it('rejects mixed options in either ordering', () => {
    const leading = runCli(['--help', '--version']);
    const trailing = runCli(['--version', '--help']);

    expect(leading).toEqual(trailing);
    expect(leading.stderr).toContain('Options cannot be combined');
  });

  it('rejects duplicate options including aliases', () => {
    expect(runCli(['--status', '--status']).stderr).toContain('Duplicate option: --status');
    expect(runCli(['--help', '-h']).stderr).toContain('Duplicate option: --help');
  });

  it('rejects positionals regardless of their position', () => {
    const leading = runCli(['extra', '--status']);
    const trailing = runCli(['--status', 'extra']);

    expect(leading).toEqual(trailing);
    expect(leading.stderr).toContain('Unexpected arguments: extra');
  });

  it('rejects unknown options', () => {
    const result = runCli(['--unknown']);

    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain('Unknown option');
  });
});
