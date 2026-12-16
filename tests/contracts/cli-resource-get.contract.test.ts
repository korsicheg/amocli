import { describe, expect, it } from 'vitest';
import { runCli } from '../../src/cli/command.js';
import { OperationIdSchema } from '../../src/contracts/index.js';

const id = '["amocrm","crm","GET","/api/v4/leads/{id}"]';

describe('lead get command', () => {
  it('routes resource and named arguments through the canonical executor', async () => {
    const calls: unknown[] = [];
    const runtimeFactory = () => ({
      execute: (request: unknown) => {
        calls.push(request);
        return Promise.resolve({
          version: 1 as const,
          operationId: OperationIdSchema.parse(id),
          outcome: 'success' as const,
          value: { ok: true },
        });
      },
    });
    const stdin = async function* () {
      yield await Promise.resolve('{"id":123}');
    };
    const canonical = await runCli(['call', id, '--stdin'], { runtimeFactory, stdin: stdin() });
    const named = await runCli(['call', 'leads.get', '--id', '123'], { runtimeFactory });
    const resource = await runCli(['leads', 'get', '123'], { runtimeFactory });
    expect(named).toEqual(canonical);
    expect(resource).toEqual(canonical);
    expect(calls).toHaveLength(3);
    expect(calls[1]).toEqual(calls[0]);
    expect(calls[2]).toEqual(calls[0]);
    expect(calls[0]).toMatchObject({ operationId: id, arguments: { id: 123 }, dryRun: false });
  });

  it('passes with as a registered input and shows it in offline help', async () => {
    const calls: unknown[] = [];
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
    const result = await runCli(['leads', 'get', '123', '--with', 'contacts'], { executor });
    expect(result.exitCode).toBe(0);
    expect(calls[0]).toMatchObject({ arguments: { id: 123, with: 'contacts' } });
    for (const args of [
      ['leads', 'get', '--help'],
      ['call', 'leads.get', '--help'],
    ]) {
      expect(runCli(args).stdout).toContain('--with');
    }
  });

  it.each([
    ['leads', 'get'],
    ['leads', 'get', '0'],
    ['leads', 'get', '-1'],
    ['leads', 'get', '9007199254740992'],
    ['leads', 'get', '1', '--id', '2'],
    ['call', 'leads.get', '--id', '1', '--id', '2'],
    ['leads', 'get', '1', '--stdin'],
    ['call', 'leads.get', '--id', '1', '--input', 'x'],
    ['leads', 'get', '1', '--host', 'example'],
    ['leads', 'get', '1', '--risk', 'read'],
    ['leads', 'get', '1', '--unknown', 'x'],
  ])('rejects invalid input without dispatch: %s', async (...args) => {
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
});
