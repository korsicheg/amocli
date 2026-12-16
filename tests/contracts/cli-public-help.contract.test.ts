import { describe, expect, it } from 'vitest';
import { runCli } from '../../src/cli/command.js';

describe('public JSON help', () => {
  it('discovers the root offline in either flag order', async () => {
    const options = {
      runtimeFactory: () => {
        throw new Error('must remain offline');
      },
    };
    const first = await runCli(['--help', '--json'], options);
    const second = await runCli(['--json', '-h'], options);
    expect(first.exitCode).toBe(0);
    expect(first.stderr ?? '').toBe('');
    expect(JSON.parse(first.stdout ?? '')).toMatchObject({
      version: 1,
      path: [],
      kind: 'root',
    });
    expect(
      (JSON.parse(first.stdout ?? '') as { commands: { name: string }[] }).commands.some(
        (command) => command.name === 'leads',
      ),
    ).toBe(true);
    expect(second.stdout).toBe(first.stdout);
  });

  it('describes a resource action without reading inputs or constructing a runtime', async () => {
    const result = await runCli(['leads', 'get', '--input', 'absent.json', '-h', '--json'], {
      runtimeFactory: () => {
        throw new Error('must remain offline');
      },
      readFile: () => {
        throw new Error('must not read');
      },
    });
    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout ?? '')).toMatchObject({
      path: ['leads', 'get'],
      kind: 'action',
    });
    const help = JSON.parse(result.stdout ?? '') as {
      arguments: { name: string; required: boolean }[];
      inputSources: string[];
    };
    expect(help.arguments.some((argument) => argument.name === 'id' && argument.required)).toBe(
      true,
    );
    expect(help.inputSources).toContain('--input');
    expect(help.inputSources).toContain('--stdin');
  });
});
