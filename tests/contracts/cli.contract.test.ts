import { describe, expect, it } from 'vitest';
import { runCli } from '../../src/cli/command.js';

describe('CLI contract', () => {
  it('supports help offline', () => {
    const result = runCli(['--help']);

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain('Usage: amocli');
  });

  it('keeps huge help paths and diagnostics bounded and suggests resource commands', () => {
    expect(runCli(['ledas']).stderr).toContain('leads');
    for (const args of [
      ['status', 'x'.repeat(100000)],
      ['leads', 'get', 'x'.repeat(100000), '--help'],
    ]) {
      const result = runCli(args);
      expect(result.exitCode).toBe(2);
      expect(Buffer.byteLength(result.stderr ?? '')).toBeLessThan(2048);
    }
  });

  it('shows contextual help before input and runtime initialization', async () => {
    let touched = false;
    const options = {
      runtimeFactory: () => {
        touched = true;
        throw new Error('unexpected runtime');
      },
      stdin: {
        async *[Symbol.asyncIterator]() {
          await Promise.resolve();
          touched = true;
          yield '{}';
        },
      },
    };
    for (const args of [
      ['leads', 'get', '--stdin', '--help'],
      ['leads', 'list', '--help'],
      ['leads', '-h'],
      ['leads', 'search', '-h'],
    ]) {
      const result = await runCli(args, options);
      expect(result.exitCode).toBe(0);
      expect(result.stdout).toContain('Usage: amocli');
    }
    const search = await runCli(['leads', 'search', '--help'], options);
    expect(search.stdout).toContain('--query');
    expect(search.stdout).toContain('<query>');
    expect(touched).toBe(false);
  });

  it('suggests a unique command correction without executing it', async () => {
    let started = false;
    const result = await runCli(['leads', 'serch'], {
      runtimeFactory: () => {
        started = true;
        throw new Error('unexpected runtime');
      },
    });
    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain('Did you mean search?');
    expect(started).toBe(false);
    expect(runCli(['leads', 'sarch', '--help']).stderr).toContain('Did you mean search?');
  });

  it('supports version offline', () => {
    expect(runCli(['--version'])).toEqual({ exitCode: 0, stdout: 'amocli 0.6.0\n' });
  });

  it('supports status offline', () => {
    const result = runCli(['status']);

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
    expect(runCli(['--help', '-h']).stderr).toContain('Duplicate option: --help');
  });

  it('rejects positionals regardless of their position', () => {
    expect(runCli(['status', 'extra']).exitCode).toBe(2);
  });

  it('rejects unknown options', () => {
    const result = runCli(['--unknown']);

    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain('Unknown option');
  });
});
