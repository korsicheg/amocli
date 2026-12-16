import { describe, expect, it } from 'vitest';
import { runCli } from '../../src/cli/command.js';

describe('public JSON help', () => {
  it('keeps preferred human help and suggestions consistent without leaking internal IDs', () => {
    const root = runCli(['--help']).stdout ?? '';
    const jsonRoot = JSON.parse(runCli(['--help', '--json']).stdout ?? '') as {
      commands: { name: string }[];
    };
    for (const command of jsonRoot.commands) expect(root).toContain(command.name);
    for (const hidden of ['ops', 'operations', 'schema', 'call']) {
      expect(jsonRoot.commands.map(({ name }) => name)).not.toContain(hidden);
      expect(root).not.toMatch(new RegExp(`^  ${hidden}\\b`, 'm'));
      expect(runCli([hidden, '--help']).exitCode).toBe(0);
      expect(runCli([hidden, '--help', '--json']).exitCode).toBe(0);
    }
    expect(root).not.toContain('--human');
    expect(root).not.toMatch(/^ {2}--status\s/m);
    const human = runCli(['leads', 'list', '--help']).stdout ?? '';
    const json = JSON.parse(runCli(['leads', 'list', '--help', '--json']).stdout ?? '') as {
      options: { name: string }[];
    };
    expect(human).not.toContain('["amocrm"');
    expect(human).not.toContain('--human');
    for (const option of json.options) expect(human).toContain(option.name);
    for (const shell of ['bash', 'zsh', 'fish']) {
      const completion = runCli(['completion', shell]).stdout ?? '';
      for (const option of json.options) expect(completion).toContain(option.name);
    }
    const unknown = runCli(['leads', 'bogus', '--help', '--json']);
    expect(unknown.exitCode).toBe(2);
    expect(JSON.parse(unknown.stderr ?? '')).toMatchObject({ code: 'UNKNOWN_COMMAND' });
  });

  it('distinguishes utility, directory and shortcut inputs without inventing selector arguments', () => {
    type Help = {
      kind: string;
      arguments: { name: string; enum?: string[] }[];
      options: { name: string; type: string }[];
      effects: { type: string }[];
    };
    const help = (...path: string[]) =>
      JSON.parse(runCli([...path, '--json', '--help']).stdout ?? '') as Help;
    expect(help('completion')).toMatchObject({
      kind: 'utility',
      arguments: [{ name: 'shell', enum: ['bash', 'zsh', 'fish'] }],
    });
    expect(help('fields', 'list').arguments.map(({ name }) => name)).toEqual(['entity_type']);
    expect(help('notes', 'add').arguments).toEqual([]);
    expect(help('leads', 'list').options.find(({ name }) => name === '--all')?.type).toBe(
      'boolean',
    );
    expect(help('status').effects[0]?.type).toBe('offline');
    const legacy = runCli(['call', 'leads.get', '--help', '--json']);
    expect(legacy.stdout).toContain('Operation: ["amocrm"');
  });
  it('describes selectors, pagination conflicts, protected writes and composite reads', () => {
    type Field = {
      name: string;
      type: string;
      required: boolean;
      minimum?: number;
      conflicts?: string[];
      requires?: string[];
    };
    type Help = {
      arguments: Field[];
      options: Field[];
      effects: { type: string; confirmationRequired: boolean }[];
    };
    const help = (...path: string[]) =>
      JSON.parse(runCli([...path, '--help', '--json']).stdout ?? '') as Help;
    const statuses = help('statuses', 'get');
    expect(statuses.arguments.map((field) => field.name)).toEqual(['pipeline_id', 'id']);
    expect(statuses.arguments[0]).toMatchObject({ type: 'integer', minimum: 1, required: true });
    const list = help('leads', 'list');
    expect(list.options.find((field) => field.name === '--all')?.conflicts).toContain('--page');
    expect(list.options.find((field) => field.name === '--status')?.requires).toContain(
      '--pipeline',
    );
    expect(help('leads', 'update').effects).toContainEqual({
      type: 'write',
      confirmationRequired: true,
    });
    expect(help('leads', 'show').effects).toContainEqual({
      type: 'composite-read',
      confirmationRequired: false,
    });
    expect(help('account', 'get').arguments).toEqual([]);
  });
  it('traverses every public help path offline with both flag orders', async () => {
    type Help = {
      path: string[];
      kind: string;
      commands?: { name: string; summary: string }[];
      arguments?: unknown[];
      options?: unknown[];
      inputSources?: unknown[];
      examples?: unknown[];
      effects?: unknown[];
    };
    const options = {
      runtimeFactory: () => {
        throw new Error('runtime touched');
      },
      readFile: () => {
        throw new Error('file touched');
      },
      stdin: {
        async *[Symbol.asyncIterator]() {
          await Promise.resolve();
          throw new Error('stdin touched');
          yield '';
        },
      },
    };
    const queue: string[][] = [[]];
    while (queue.length) {
      const path = queue.shift()!;
      const first = await runCli([...path, '--help', '--json'], options);
      const second = await runCli([...path, '--json', '-h'], options);
      expect(first.exitCode, path.join(' ')).toBe(0);
      expect(first.stderr ?? '').toBe('');
      expect(second).toEqual(first);
      expect(Buffer.byteLength(first.stdout ?? '')).toBeLessThan(65536);
      expect(first.stdout, path.join(' ')).not.toContain('--human');
      const help = JSON.parse(first.stdout ?? '') as Help;
      expect(help.path).toEqual(path);
      if (help.commands)
        for (const command of help.commands) {
          expect(command.summary.length).toBeGreaterThan(0);
          queue.push([...path, command.name]);
        }
      else
        for (const key of ['arguments', 'options', 'inputSources', 'examples', 'effects'] as const)
          expect(Array.isArray(help[key]), `${path.join(' ')} ${key}`).toBe(true);
    }
  });
  it('does not suggest hidden commands for unknown help paths', () => {
    for (const typo of ['schem', 'operatons', 'cal', 'opss']) {
      for (const flags of [['--help'], ['--help', '--json'], ['--json']]) {
        const result = runCli([typo, ...flags]);
        expect(result.exitCode).toBe(2);
        const stderr = result.stderr ?? '';
        if (flags.includes('--json')) {
          const diagnostic = JSON.parse(stderr) as { suggestion?: string };
          expect(['schema', 'operations', 'call', 'ops']).not.toContain(diagnostic.suggestion);
        } else expect(stderr).not.toMatch(/Did you mean\s+(schema|operations|call|ops)\b/i);
      }
    }
  });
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
