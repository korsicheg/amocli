import { describe, expect, it } from 'vitest';
import { runCli } from '../../src/cli/command.js';
import { OperationIdSchema, errorResult, ERROR_CODES } from '../../src/contracts/index.js';
import { executorError } from '../../src/executor/index.js';

describe('task completion', () => {
  it('matches a canonical single-task update', async () => {
    const calls: unknown[] = [];
    const runtimeFactory = () => ({
      execute: (request: unknown) => {
        calls.push(request);
        return Promise.resolve({
          version: 1 as const,
          operationId: OperationIdSchema.parse((request as { operationId: string }).operationId),
          outcome: 'success' as const,
          value: {},
        });
      },
    });
    const canonical = await runCli(
      [
        'call',
        'tasks.update',
        '--id',
        '12',
        '--body',
        '{"is_completed":true,"result":{"text":"Done"}}',
        '--confirm',
      ],
      { runtimeFactory },
    );
    const complete = await runCli(['tasks', 'complete', '12', '--result', 'Done', '--confirm'], {
      runtimeFactory,
    });
    expect(complete).toEqual(canonical);
    expect(calls).toHaveLength(2);
    expect(calls[1]).toEqual(calls[0]);
    expect(calls[1]).toMatchObject({
      arguments: { id: 12, body: { is_completed: true, result: { text: 'Done' } } },
    });
  });
  it('rejects invalid or missing inputs before execution', async () => {
    let calls = 0;
    const runtimeFactory = () => {
      calls++;
      throw Error('unexpected');
    };
    for (const args of [
      ['tasks', 'complete', '0', '--result', 'Done'],
      ['tasks', 'complete', '9007199254740992', '--result', 'Done'],
      ['tasks', 'complete', '--result', 'Done'],
      ['tasks', 'complete', '12'],
      ['tasks', 'complete', '12', '--result', 'Done', '--body', '{}'],
    ])
      expect((await runCli(args, { runtimeFactory })).exitCode).toBe(2);
    expect(calls).toBe(0);
  });
  it('retains dry-run and confirmation policy and executor failures', async () => {
    let dispatches = 0;
    const calls: unknown[] = [];
    const runtimeFactory = () => ({
      execute: (request: unknown) => {
        calls.push(request);
        const req = request as {
          operationId: string;
          dryRun: boolean;
          confirmationProvided: boolean;
        };
        const id = OperationIdSchema.parse(req.operationId);
        if (!req.dryRun && !req.confirmationProvided)
          return Promise.resolve(
            errorResult(id, executorError(ERROR_CODES.POLICY_DENIED, 'never')),
          );
        if (!req.dryRun) dispatches++;
        return Promise.resolve(
          req.dryRun
            ? { version: 1 as const, operationId: id, outcome: 'success' as const, value: {} }
            : errorResult(id, executorError(ERROR_CODES.UPSTREAM_FAILURE, 'never')),
        );
      },
    });
    const args = ['tasks', 'complete', '12', '--result', 'Done'];
    expect((await runCli([...args, '--dry-run'], { runtimeFactory })).exitCode).toBe(0);
    const denied = await runCli(args, { runtimeFactory });
    expect(denied.exitCode).toBe(1);
    expect(JSON.parse(denied.stdout!)).toMatchObject({
      outcome: 'error',
      error: { code: 'POLICY_DENIED' },
    });
    const failed = await runCli([...args, '--confirm'], { runtimeFactory });
    expect(failed.exitCode).toBe(1);
    expect(JSON.parse(failed.stdout!)).toMatchObject({
      outcome: 'error',
      error: { code: 'UPSTREAM_FAILURE' },
    });
    expect(dispatches).toBe(1);
    expect(calls).toHaveLength(3);
  });
  it('documents and completes the workflow offline', () => {
    expect(runCli(['tasks', '--help']).stdout).toContain('complete');
    expect(runCli(['tasks', 'complete', '--help']).stdout).toContain('--result');
    for (const shell of ['bash', 'zsh', 'fish']) {
      const script = runCli(['completion', shell]).stdout!;
      expect(script).toContain('complete');
      expect(script).toContain('--result');
    }
  });
});
