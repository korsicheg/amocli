import { describe, expect, it } from 'vitest';
import { runCli } from '../../src/cli/command.js';
import { OperationIdSchema } from '../../src/contracts/index.js';
import { generatedRegistry } from '../../src/registry/index.js';
import { composeOperationRegistry } from '../../src/operations/index.js';
import { routeCoverage } from '../../src/cli/route-coverage.js';

const id = '["amocrm","crm","GET","/api/v4/currencies"]';

describe('currencies route', () => {
  it('is discoverable from root JSON help', () => {
    const root = JSON.parse(runCli(['--help', '--json']).stdout ?? '') as {
      commands: { name: string }[];
    };
    expect(root.commands.map(({ name }) => name)).toContain('currencies');
    const group = JSON.parse(runCli(['currencies', '--help', '--json']).stdout ?? '') as {
      commands: { name: string }[];
    };
    expect(group.commands.map(({ name }) => name)).toContain('list');
  });
  it('matches the canonical call for complete input and accepts minimal input', async () => {
    const calls: unknown[] = [];
    const executor = {
      execute: (request: unknown) => {
        calls.push(request);
        return Promise.resolve({
          version: 1 as const,
          operationId: OperationIdSchema.parse(id),
          outcome: 'success' as const,
          value: [],
        });
      },
    };
    const stdin = () => ({
      async *[Symbol.asyncIterator]() {
        await Promise.resolve();
        yield '{"page":2}';
      },
    });
    const route = await runCli(['currencies', 'list', '--stdin'], { executor, stdin: stdin() });
    const canonical = await runCli(['call', id, '--stdin'], { executor, stdin: stdin() });
    expect(route).toEqual(canonical);
    expect(calls[0]).toEqual(calls[1]);
    expect(calls[0]).toMatchObject({ operationId: id, arguments: { page: 2 } });
    expect((await runCli(['currencies', 'list'], { executor })).exitCode).toBe(0);
  });
  it('rejects duplicate and mixed sources before dispatch', async () => {
    let calls = 0;
    const runtimeFactory = () => {
      calls++;
      throw Error('unexpected');
    };
    for (const args of [
      ['--stdin', '--input', '-'],
      ['--input', 'a', '--input', 'b'],
      ['--stdin', '--page', '1'],
      ['--stdin', '123'],
    ]) {
      expect((await runCli(['currencies', 'list', ...args], { runtimeFactory })).exitCode).toBe(2);
    }
    expect(calls).toBe(0);
  });
  it('reports effective operations still missing during migration', () => {
    const report = routeCoverage(composeOperationRegistry(generatedRegistry));
    expect(report.covered).toContain(id);
    expect(report.missing.length).toBeGreaterThan(0);
    expect(report.missing.some((value) => value.includes('@family/'))).toBe(false);
  });
  it('advertises only supported sources in help and shell completion', () => {
    expect(runCli(['--help']).stdout).toContain('currencies');
    const help = runCli(['currencies', 'list', '--help']);
    expect(help.stdout).toContain('--input');
    for (const shell of ['bash', 'zsh', 'fish']) {
      const completion = runCli(['completion', shell]).stdout ?? '';
      expect(completion).toContain('currencies');
      expect(completion).toContain('--stdin');
    }
  });
  it('reads complete input from file and stdin dash', async () => {
    const calls: unknown[] = [];
    const executor = {
      execute: (request: unknown) => {
        calls.push(request);
        return Promise.resolve({
          version: 1 as const,
          operationId: OperationIdSchema.parse(id),
          outcome: 'success' as const,
        });
      },
    };
    const stdin = {
      async *[Symbol.asyncIterator]() {
        await Promise.resolve();
        yield '{"page":2}';
      },
    };
    const readFile = () => Promise.resolve('{"page":2}');
    expect(
      (await runCli(['currencies', 'list', '--input', 'synthetic.json'], { executor, readFile }))
        .exitCode,
    ).toBe(0);
    expect(
      (await runCli(['currencies', 'list', '--input', '-'], { executor, stdin })).exitCode,
    ).toBe(0);
    expect(calls[0]).toEqual(calls[1]);
  });
});
