import { describe, expect, it } from 'vitest';
import { runCli } from '../../src/cli/command.js';
import { OperationIdSchema, errorResult, ERROR_CODES } from '../../src/contracts/index.js';
import { executorError } from '../../src/executor/index.js';

describe('lead move and assign', () => {
  it('previews the current and proposed stage with one read and no write', async () => {
    const calls: unknown[] = [];
    const runtimeFactory = () => ({
      execute: (request: unknown) => {
        calls.push(request);
        return Promise.resolve({
          version: 1 as const,
          operationId: OperationIdSchema.parse((request as { operationId: string }).operationId),
          outcome: 'success' as const,
          value: { id: 12, status_id: 3 },
        });
      },
    });
    const result = await runCli(['leads', 'move', '12', '--status', '7', '--preview'], {
      runtimeFactory,
    });
    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout!)).toMatchObject({ field: 'status_id', old: 3, proposed: 7 });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      operationId: '["amocrm","crm","GET","/api/v4/leads/{id}"]',
      arguments: { id: 12 },
      dryRun: false,
    });
  });
  it('passes only the chosen field to the single-lead write and preserves confirmation policy', async () => {
    const calls: unknown[] = [];
    let writes = 0;
    const runtimeFactory = () => ({
      execute: (request: unknown) => {
        calls.push(request);
        const typed = request as {
          operationId: string;
          dryRun: boolean;
          confirmationProvided?: boolean;
        };
        const id = OperationIdSchema.parse(typed.operationId);
        if (!typed.dryRun && !typed.confirmationProvided)
          return Promise.resolve(
            errorResult(id, executorError(ERROR_CODES.POLICY_DENIED, 'never')),
          );
        if (!typed.dryRun) writes++;
        return Promise.resolve({
          version: 1 as const,
          operationId: id,
          outcome: 'success' as const,
          value: {},
        });
      },
    });
    for (const [action, flag, field] of [
      ['move', '--status', 'status_id'],
      ['assign', '--user', 'responsible_user_id'],
    ]) {
      const args = ['leads', action!, '12', flag!, '7'];
      expect((await runCli([...args, '--dry-run'], { runtimeFactory })).exitCode).toBe(0);
      expect((await runCli(args, { runtimeFactory })).exitCode).toBe(1);
      expect((await runCli([...args, '--confirm'], { runtimeFactory })).exitCode).toBe(0);
      expect(calls.at(-1)).toMatchObject({
        operationId: '["amocrm","crm","PATCH","/api/v4/leads/{id}"]',
        arguments: { id: 12, body: { [field!]: 7 } },
        confirmationProvided: true,
      });
    }
    expect(writes).toBe(2);
  });
  it('rejects invalid and conflicting inputs before runtime', async () => {
    let calls = 0;
    const runtimeFactory = () => {
      calls++;
      throw Error();
    };
    for (const args of [
      ['leads', 'move', '0', '--status', '2'],
      ['leads', 'assign', '1', '--user', '9007199254740992'],
      ['leads', 'move', '1', '--status', '2', '--preview', '--confirm'],
      ['leads', 'move', '1', '--status', '2', '--preview', '--dry-run'],
      ['leads', 'assign', '1', '--user', '2', '--body', '{}'],
    ])
      expect((await runCli(args, { runtimeFactory })).exitCode).toBe(2);
    expect(calls).toBe(0);
  });
  it('returns a failed preview read unchanged and performs no write', async () => {
    const calls: unknown[] = [];
    const runtimeFactory = () => ({
      execute: (request: unknown) => {
        calls.push(request);
        return Promise.resolve(
          errorResult(
            OperationIdSchema.parse((request as { operationId: string }).operationId),
            executorError(ERROR_CODES.UPSTREAM_FAILURE, 'never'),
          ),
        );
      },
    });
    const result = await runCli(['leads', 'assign', '12', '--user', '7', '--preview'], {
      runtimeFactory,
    });
    expect(result.exitCode).toBe(1);
    expect(JSON.parse(result.stdout!) as unknown).toMatchObject({ outcome: 'error' });
    expect(calls).toHaveLength(1);
  });
  it('documents and completes both workflows offline', () => {
    for (const action of ['move', 'assign']) {
      const help = runCli(['leads', action, '--help']);
      expect(help.stdout).toContain('--preview');
      expect(help.stdout).toContain('concurrent');
    }
    for (const shell of ['bash', 'zsh', 'fish']) {
      const script = runCli(['completion', shell]).stdout!;
      for (const candidate of ['move', 'assign', '--status', '--user', '--preview'])
        expect(script).toContain(candidate);
    }
  });
});
