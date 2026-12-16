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
    for (const args of [
      ['ops', '--help'],
      ['ops', 'list', '--help'],
      ['ops', 'search', '--help'],
    ]) {
      expect(runCli(args).exitCode).toBe(0);
    }
  });

  it('shows the short name and canonical ID for either form of operation help', () => {
    const id = '["amocrm","crm","GET","/api/v4/leads/{id}"]';
    for (const prefix of [
      ['call'],
      ['schema'],
      ['operations', 'describe'],
      ['operations', 'schema'],
    ]) {
      const help = runCli([...prefix, 'leads.get', '--help']);
      expect(help.exitCode).toBe(0);
      expect(help.stdout).toContain(`Operation: ${id}`);
      expect(help.stdout).toContain('Short name: leads.get');
      expect(help).toEqual(runCli([...prefix, id, '--help']));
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
      ['call', '--stdin', '--help'],
      ['operations', 'list', '--help'],
      ['operations', '-h'],
      ['operations', 'search', '-h'],
    ]) {
      const result = await runCli(args, options);
      expect(result.exitCode).toBe(0);
      expect(result.stdout).toContain('Usage: amocli');
    }
    const search = await runCli(['operations', 'search', '--help'], options);
    expect(search.stdout).toContain('--query');
    expect(search.stdout).toContain('<query>');
    expect(touched).toBe(false);
  });

  it('suggests a unique command correction without executing it', async () => {
    let started = false;
    const result = await runCli(['operations', 'serch'], {
      runtimeFactory: () => {
        started = true;
        throw new Error('unexpected runtime');
      },
    });
    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain('Did you mean search?');
    expect(started).toBe(false);
    expect(runCli(['operations', 'sarch', '--help']).stderr).toContain('Did you mean search?');
  });

  it('supports version offline', () => {
    expect(runCli(['--version'])).toEqual({ exitCode: 0, stdout: 'amocli 0.3.1\n' });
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
