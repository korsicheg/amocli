import { describe, expect, it } from 'vitest';
import { runCli } from '../../src/cli/command.js';
import { OperationIdSchema } from '../../src/contracts/index.js';

describe.each(['contacts', 'companies'])('%s commands', (resource) => {
  it('preserves phone queries and matches canonical calls', async () => {
    const calls: unknown[] = [];
    const executor = {
      execute: (request: unknown) => {
        calls.push(request);
        return Promise.resolve({
          version: 1 as const,
          operationId: OperationIdSchema.parse((request as { operationId: string }).operationId),
          outcome: 'success' as const,
          value: {},
        });
      },
    };
    const id = `["amocrm","crm","GET","/api/v4/${resource}"]`;
    const stdin = async function* () {
      yield await Promise.resolve('{"query":"+00123","with":"leads"}');
    };
    const canonical = await runCli([resource, 'list', '--stdin'], { executor, stdin: stdin() });
    const actual = await runCli([resource, 'search', '+00123', '--with', 'leads'], { executor });
    expect(actual).toEqual(canonical);
    expect(calls[1]).toEqual(calls[0]);
    expect(calls[1]).toMatchObject({
      operationId: id,
      arguments: { query: '+00123', with: 'leads' },
    });
  });
  it('matches canonical get and writes, while rejecting unsupported options', async () => {
    const calls: unknown[] = [];
    const executor = {
      execute: (request: unknown) => {
        calls.push(request);
        return Promise.resolve({
          version: 1 as const,
          operationId: OperationIdSchema.parse((request as { operationId: string }).operationId),
          outcome: 'success' as const,
          value: {},
        });
      },
    };
    for (const [action, method, suffix, args, input] of [
      ['get', 'GET', '/{id}', ['7', '--with', 'leads'], '{"id":7,"with":"leads"}'],
      ['create', 'POST', '', ['--name', 'Example', '--confirm'], '{"body":[{"name":"Example"}]}'],
      [
        'update',
        'PATCH',
        '/{id}',
        ['7', '--name', 'Example', '--confirm'],
        '{"id":7,"body":{"name":"Example"}}',
      ],
      [
        'update-batch',
        'PATCH',
        '',
        ['--body', '[{"id":7,"name":"Example"}]', '--confirm'],
        '{"body":[{"id":7,"name":"Example"}]}',
      ],
    ] as const) {
      const id = `["amocrm","crm","${method}","/api/v4/${resource}${suffix}"]`;
      const stdin = async function* () {
        yield await Promise.resolve(input);
      };
      const canonical = await runCli(
        [resource, action, '--stdin', ...(method === 'GET' ? [] : ['--confirm'])],
        { executor, stdin: stdin() },
      );
      const actual = await runCli([resource, action, ...args], { executor });
      expect(actual).toEqual(canonical);
      expect(calls.at(-1)).toEqual(calls.at(-2));
      expect(calls.at(-1)).toMatchObject({ operationId: id });
    }
    const count = calls.length;
    for (const args of [
      ['list', '--pipeline', '1'],
      ['create', '--price', '1'],
      ['create', '--body', '{'],
    ]) {
      expect((await runCli([resource, ...args], { executor })).exitCode).toBe(2);
    }
    expect(calls).toHaveLength(count);
  });
  it('documents and completes applicable options', () => {
    const help = runCli([resource, 'update', '--help']);
    expect(help.stdout).not.toContain(`${resource}.update`);
    expect(help.stdout).toContain('--body');
    expect(help.stdout).not.toContain('--price');
    for (const shell of ['bash', 'zsh', 'fish'])
      expect(runCli(['completion', shell]).stdout).toContain(resource);
  });
});
