/* eslint-disable @typescript-eslint/require-await */
import { describe, expect, it } from 'vitest';
import { runCli } from '../../src/cli/command.js';
import { OperationIdSchema } from '../../src/contracts/index.js';

const id = OperationIdSchema.parse('["amocrm","crm","GET","/api/v4/leads"]');

describe('record output', () => {
  it('retains explicit legacy human output and canonical and short-name equivalence', async () => {
    const executor = {
      execute: async () => ({
        version: 1 as const,
        operationId: id,
        outcome: 'success' as const,
        value: {},
      }),
    };
    const short = await runCli(['call', 'leads.list', '--human'], { executor });
    const canonical = await runCli(['call', id, '--human'], { executor });
    expect(short).toEqual(canonical);
    expect(short.exitCode).toBe(0);
    expect(short.stderr).toBeUndefined();
    expect(short.stdout).toBe(
      `${id}: success\n${JSON.stringify({ operationId: id, outcome: 'success', value: {}, version: 1 }, null, 2)}\n`,
    );
  });
  it('projects only the requested collection when other embedded relations precede it', async () => {
    const executor = {
      execute: async () => ({
        version: 1 as const,
        operationId: id,
        outcome: 'success' as const,
        value: {
          _embedded: { contacts: [{ id: 7, name: 'Contact' }], leads: [{ id: 12, name: 'Lead' }] },
        },
      }),
    };
    const table = await runCli(['leads', 'list', '--table', '--fields', 'name'], { executor });
    expect(table.stdout).toBe('name\nLead\n');
    const json = await runCli(['leads', 'list', '--fields', 'name'], { executor });
    expect((JSON.parse(json.stdout!) as { value: unknown }).value).toEqual({
      _embedded: { contacts: [{ id: 7, name: 'Contact' }], leads: [{ name: 'Lead' }] },
    });
  });

  it('rejects account projection because account is not a record-list payload', async () => {
    let called = false;
    const result = await runCli(['account', 'get', '--fields', 'id'], {
      runtimeFactory: () => {
        called = true;
        throw Error();
      },
    });
    expect(result.exitCode).toBe(2);
    expect(called).toBe(false);
  });
  it('projects a single lead rather than its embedded contacts', async () => {
    const executor = {
      execute: async () => ({
        version: 1 as const,
        operationId: OperationIdSchema.parse('["amocrm","crm","GET","/api/v4/leads/{id}"]'),
        outcome: 'success' as const,
        value: { id: 12, name: 'Lead', _embedded: { contacts: [{ id: 7 }] } },
      }),
    };
    const json = await runCli(['leads', 'get', '12', '--fields', 'id,name'], { executor });
    expect((JSON.parse(json.stdout!) as { value: unknown }).value).toEqual({
      id: 12,
      name: 'Lead',
    });
    const table = await runCli(['leads', 'get', '12', '--table', '--fields', 'id,name'], {
      executor,
    });
    expect(table.stdout).toBe('id\tname\n12\tLead\n');
  });
  it('projects a HAL collection without losing its envelope or pagination', async () => {
    const executor = {
      execute: async () => ({
        version: 1 as const,
        operationId: id,
        outcome: 'success' as const,
        value: { _page: 2, _embedded: { leads: [{ id: 1, name: 'First', price: 42 }] } },
      }),
    };
    const result = await runCli(['leads', 'list', '--json', '--fields', 'name,id'], { executor });
    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout!)).toEqual({
      version: 1,
      operationId: id,
      outcome: 'success',
      value: { _page: 2, _embedded: { leads: [{ name: 'First', id: 1 }] } },
    });
    expect(result.stderr).toBeUndefined();
  });

  it('renders the same collection as plain and table, with safe cells', async () => {
    const executor = {
      execute: async () => ({
        version: 1 as const,
        operationId: id,
        outcome: 'success' as const,
        value: {
          _embedded: {
            leads: [
              { id: 1, name: 'A\tB' },
              { id: 2, name: 'Next' },
            ],
          },
        },
      }),
    };
    const plain = await runCli(['leads', 'list', '--plain', '--fields', 'name,id', '--no-color'], {
      executor,
    });
    const table = await runCli(['leads', 'list', '--table', '--fields', 'name,id'], { executor });
    expect(plain.stdout).toBe('A B\t1\nNext\t2\n');
    expect(table.stdout).toBe('name\tid\nA B\t1\nNext\t2\n');
    expect(plain.exitCode).toBe(0);
    expect(table.exitCode).toBe(0);
  });

  it('handles empty responses and enforces the final output limit', async () => {
    const executor = {
      execute: async () => ({
        version: 1 as const,
        operationId: id,
        outcome: 'success' as const,
        value: { _embedded: { leads: [] } },
      }),
    };
    expect((await runCli(['leads', 'list', '--plain'], { executor })).stdout).toBe('');
    const large = {
      execute: async () => ({
        version: 1 as const,
        operationId: id,
        outcome: 'success' as const,
        value: Array.from({ length: 32 }, () => ({ name: 'x'.repeat(2048) })),
      }),
    };
    const result = await runCli(['leads', 'list', '--plain', '--fields', 'name'], {
      executor: large,
    });
    expect(result.exitCode).toBe(4);
    expect(result.stdout).toBeUndefined();
  });

  it('rejects incompatible and unsupported projections before execution', async () => {
    let calls = 0;
    const executor = {
      execute: async () => {
        calls++;
        return { version: 1 as const, operationId: id, outcome: 'success' as const };
      },
    };
    for (const args of [
      ['leads', 'list', '--json', '--plain'],
      ['leads', 'list', '--fields', 'id,,name'],
      ['leads', 'create', '--fields', 'id'],
    ]) {
      expect((await runCli(args, { executor })).exitCode).toBe(2);
    }
    expect(calls).toBe(0);
  });

  it('retains partial failure details and the partial exit status', async () => {
    const error = {
      code: 'UPSTREAM_FAILURE' as const,
      message: 'failed',
      retryability: 'never' as const,
    };
    const executor = {
      execute: async () => ({
        version: 1 as const,
        operationId: id,
        outcome: 'partial' as const,
        error: {
          code: 'PARTIAL_BATCH' as const,
          message: 'partial',
          retryability: 'after-reconciliation' as const,
        },
        items: [
          { index: 0, outcome: 'success' as const, value: { id: 1, name: 'A' } },
          { index: 1, outcome: 'error' as const, error },
        ],
      }),
    };
    const result = await runCli(['leads', 'list', '--json', '--fields', 'id'], { executor });
    expect(result.exitCode).toBe(1);
    expect(JSON.parse(result.stdout!)).toMatchObject({
      outcome: 'partial',
      items: [{ value: { id: 1 } }, { error }],
    });
  });
});
