import { describe, expect, it } from 'vitest';
import { runCli } from '../../src/cli/command.js';
import { OperationIdSchema } from '../../src/contracts/index.js';
import { errorResult, ERROR_CODES } from '../../src/contracts/index.js';
import { executorError } from '../../src/executor/index.js';

describe('lead write commands', () => {
  it('only dispatches an explicitly confirmed write, not a dry run or denied request', async () => {
    let dispatches = 0;
    const id = OperationIdSchema.parse('["amocrm","crm","POST","/api/v4/leads"]');
    const runtimeFactory = () => ({
      execute: (value: unknown) => {
        const request = value as { dryRun: boolean; confirmationProvided?: boolean };
        if (request.dryRun)
          return Promise.resolve({
            version: 1 as const,
            operationId: id,
            outcome: 'success' as const,
            value: {},
          });
        if (!request.confirmationProvided)
          return Promise.resolve(
            errorResult(id, executorError(ERROR_CODES.POLICY_DENIED, 'never')),
          );
        dispatches += 1;
        return Promise.resolve({
          version: 1 as const,
          operationId: id,
          outcome: 'success' as const,
          value: {},
        });
      },
    });
    const base = ['leads', 'create', '--name', 'Deal'];
    expect((await runCli([...base, '--dry-run'], { runtimeFactory })).exitCode).toBe(0);
    expect((await runCli(base, { runtimeFactory })).exitCode).toBe(1);
    expect(dispatches).toBe(0);
    expect((await runCli([...base, '--confirm'], { runtimeFactory })).exitCode).toBe(0);
    expect(dispatches).toBe(1);
  });
  it('normalizes simple creation like the canonical complete input', async () => {
    const calls: unknown[] = [];
    const id = '["amocrm","crm","POST","/api/v4/leads"]';
    const runtimeFactory = () => ({
      execute: (request: unknown) => {
        calls.push(request);
        return Promise.resolve({
          version: 1 as const,
          operationId: OperationIdSchema.parse(id),
          outcome: 'success' as const,
          value: {},
        });
      },
    });
    const stdin = async function* () {
      yield await Promise.resolve('{"body":[{"name":"Deal","price":123}]}');
    };
    const canonical = await runCli(['call', id, '--stdin', '--confirm'], {
      runtimeFactory,
      stdin: stdin(),
    });
    const resource = await runCli(
      ['leads', 'create', '--name', 'Deal', '--price', '123', '--confirm'],
      { runtimeFactory },
    );
    expect(resource).toEqual(canonical);
    expect(calls[1]).toEqual(calls[0]);
    expect(calls[0]).toMatchObject({
      arguments: { body: [{ name: 'Deal', price: 123 }] },
      confirmationProvided: true,
    });
  });

  it('passes raw bodies and IDs, preserves arrays and forwards policy', async () => {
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
    for (const args of [
      ['leads', 'update', '12', '--body', '{"name":"New"}', '--dry-run'],
      ['leads', 'update-batch', '--body', '[{"id":12,"price":0}]', '--confirm'],
      ['leads', 'create-complex', '--body', '[{"name":"New"}]'],
      ['call', 'leads.update', '--id', '12', '--name', 'New', '--dry-run'],
    ])
      expect((await runCli(args, { runtimeFactory })).exitCode).toBe(0);
    expect(calls[0]).toMatchObject({ arguments: { id: 12, body: { name: 'New' } }, dryRun: true });
    expect(calls[1]).toMatchObject({
      arguments: { body: [{ id: 12, price: 0 }] },
      confirmationProvided: true,
    });
    expect(calls[2]).toMatchObject({ arguments: { body: [{ name: 'New' }] }, dryRun: false });
    expect(calls[2]).not.toHaveProperty('confirmationProvided');
    expect(calls[3]).toEqual(calls[0]);
  });

  it.each([
    ['leads', 'update', '1', '--body', '{'],
    ['leads', 'create', '--body', '[]', '--name', 'x'],
    ['leads', 'create', '--stdin', '--name', 'x'],
    ['leads', 'update', '1', '--input', '-'],
    ['leads', 'update-batch', '--name', 'x'],
    ['leads', 'update', '0', '--name', 'x'],
    ['leads', 'create', '--price', '9007199254740992'],
  ])('rejects invalid input without runtime: %s', async (...args) => {
    let called = false;
    const result = await runCli(args, {
      runtimeFactory: () => {
        called = true;
        throw Error();
      },
    });
    expect(result.exitCode).toBe(2);
    expect(called).toBe(false);
  });

  it('documents and completes writes offline', () => {
    const help = runCli(['leads', 'update', '--name', 'x', '--help']);
    expect(help.exitCode).toBe(0);
    expect(help.stdout).toContain('--body');
    expect(help.stdout).toContain('--confirm');
    for (const shell of ['bash', 'zsh', 'fish']) {
      const completion = runCli(['completion', shell]).stdout!;
      expect(completion).toContain('update-batch');
      expect(completion).toContain('--body');
    }
  });

  it('passes complete file and stdin sources without changing batch bodies', async () => {
    const calls: unknown[] = [];
    const id = '["amocrm","crm","PATCH","/api/v4/leads"]';
    const executor = {
      execute: (request: unknown) => {
        calls.push(request);
        return Promise.resolve({
          version: 1 as const,
          operationId: OperationIdSchema.parse(id),
          outcome: 'success' as const,
          value: {},
        });
      },
    };
    const input = '{"body":[{"id":42,"name":"Deal"}]}';
    const stdin = async function* () {
      yield await Promise.resolve(input);
    };
    expect(
      (
        await runCli(['leads', 'update-batch', '--input', 'batch.json'], {
          executor,
          readFile: () => Promise.resolve(input),
        })
      ).exitCode,
    ).toBe(0);
    expect(
      (await runCli(['leads', 'update-batch', '--input', '-'], { executor, stdin: stdin() }))
        .exitCode,
    ).toBe(0);
    expect(
      (await runCli(['leads', 'update-batch', '--stdin'], { executor, stdin: stdin() })).exitCode,
    ).toBe(0);
    expect(calls[0]).toEqual(calls[1]);
    expect(calls[1]).toEqual(calls[2]);
    expect(calls[0]).toMatchObject({ arguments: { body: [{ id: 42, name: 'Deal' }] } });
  });
});
