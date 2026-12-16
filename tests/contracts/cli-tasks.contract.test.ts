import { describe, expect, it } from 'vitest';
import { runCli } from '../../src/cli/command.js';
import { OperationIdSchema } from '../../src/contracts/index.js';
import { errorResult, ERROR_CODES } from '../../src/contracts/index.js';
import { executorError } from '../../src/executor/index.js';
import { taskArgumentSchemas } from '../../src/operations/activity/tasks/index.js';
import { validateJsonValue } from '../../src/registry/validator.js';

describe('task commands', () => {
  it('maps a filtered list to the canonical operation', async () => {
    const calls: unknown[] = [];
    const executor = {
      execute: (request: unknown) => {
        calls.push(request);
        return Promise.resolve({
          version: 1 as const,
          operationId: OperationIdSchema.parse((request as { operationId: string }).operationId),
          outcome: 'success' as const,
          value: [],
        });
      },
    };
    const input = async function* () {
      await Promise.resolve();
      yield '{"filter":{"is_completed":false},"page":2,"order":{"complete_till":"asc"}}';
    };
    const canonical = await runCli(['call', '["amocrm","crm","GET","/api/v4/tasks"]', '--stdin'], {
      executor,
      stdin: input(),
    });
    const result = await runCli(
      [
        'tasks',
        'list',
        '--filter',
        '{"is_completed":false}',
        '--page',
        '2',
        '--order',
        '{"complete_till":"asc"}',
      ],
      { executor },
    );
    expect(result).toEqual(canonical);
    expect(calls[1]).toEqual(calls[0]);
  });
  it('maps get and single and batch writes to their canonical calls and preserves policy', async () => {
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
    for (const [action, method, path, input, flags, expected] of [
      ['get', 'GET', '/api/v4/tasks/{id}', '{"id":12}', ['12'], { id: 12 }],
      [
        'create',
        'POST',
        '/api/v4/tasks',
        '{"body":[{"text":"Call","complete_till":100}]}',
        ['--body', '[{"text":"Call","complete_till":100}]', '--dry-run'],
        { body: [{ text: 'Call', complete_till: 100 }] },
      ],
      [
        'update',
        'PATCH',
        '/api/v4/tasks/{id}',
        '{"id":12,"body":{"text":"New"}}',
        ['12', '--body', '{"text":"New"}', '--confirm'],
        { id: 12, body: { text: 'New' } },
      ],
      [
        'update-batch',
        'PATCH',
        '/api/v4/tasks',
        '{"body":[{"id":12,"is_completed":false}]}',
        ['--body', '[{"id":12,"is_completed":false}]', '--confirm'],
        { body: [{ id: 12, is_completed: false }] },
      ],
    ] as const) {
      const policy = flags.filter((flag) => flag === '--confirm' || flag === '--dry-run');
      const stdin = async function* () {
        await Promise.resolve();
        yield input;
      };
      const id = JSON.stringify(['amocrm', 'crm', method, path]);
      const canonical = await runCli(['call', id, '--stdin', ...policy], {
        executor,
        stdin: stdin(),
      });
      const resource = await runCli(['tasks', action, ...flags], { executor });
      expect(resource).toEqual(canonical);
      expect(calls.at(-1)).toEqual(calls.at(-2));
      expect(calls.at(-1)).toMatchObject({ arguments: expected });
    }
  });
  it('rejects unsupported arguments and documents task options offline', () => {
    for (const args of [
      ['tasks', 'search', 'hello'],
      ['tasks', 'list', '--query', 'x'],
      ['tasks', 'get', '0'],
      ['tasks', 'create', '--name', 'x'],
    ]) {
      expect(runCli(args).exitCode).toBe(2);
    }
    const help = runCli(['tasks', 'list', '--help']);
    expect(help.stdout).toContain('--filter');
    expect(help.stdout).toContain('--order');
    expect(help.stdout).not.toContain('--query');
    expect(runCli(['tasks', 'update', '--help']).stdout).toContain('--confirm');
    for (const shell of ['bash', 'zsh', 'fish']) {
      expect(runCli(['completion', shell]).stdout).toContain('tasks');
      expect(runCli(['completion', shell]).stdout).toContain('--order');
    }
  });
  it('passes invalid fields, dry runs and unconfirmed writes to the shared policy boundary without dispatch', async () => {
    let dispatches = 0;
    const executor = {
      execute: (value: unknown) => {
        const request = value as {
          operationId: string;
          arguments: unknown;
          dryRun: boolean;
          confirmationProvided?: boolean;
        };
        const id = OperationIdSchema.parse(request.operationId);
        if (!validateJsonValue(request.arguments, taskArgumentSchemas[id]!).success)
          return Promise.resolve(
            errorResult(id, executorError(ERROR_CODES.VALIDATION_ERROR, 'never')),
          );
        if (!request.dryRun && !request.confirmationProvided)
          return Promise.resolve(
            errorResult(id, executorError(ERROR_CODES.POLICY_DENIED, 'never')),
          );
        if (!request.dryRun) dispatches++;
        return Promise.resolve({
          version: 1 as const,
          operationId: id,
          outcome: 'success' as const,
          value: {},
        });
      },
    };
    expect(
      (
        await runCli(
          [
            'tasks',
            'create',
            '--body',
            '[{"text":"Call","complete_till":100,"bad":1}]',
            '--confirm',
          ],
          { executor },
        )
      ).exitCode,
    ).toBe(1);
    const args = ['tasks', 'create', '--body', '[{"text":"Call","complete_till":100}]'];
    expect((await runCli(args, { executor })).exitCode).toBe(1);
    expect((await runCli([...args, '--dry-run'], { executor })).exitCode).toBe(0);
    expect(dispatches).toBe(0);
    expect((await runCli([...args, '--confirm'], { executor })).exitCode).toBe(0);
    expect(dispatches).toBe(1);
  });
});
