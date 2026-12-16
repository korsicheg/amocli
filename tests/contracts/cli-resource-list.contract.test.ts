import { describe, expect, it } from 'vitest';
import { runCli } from '../../src/cli/command.js';
import { OperationIdSchema } from '../../src/contracts/index.js';
import type { Registry } from '../../src/registry/types.js';

const id = '["amocrm","crm","GET","/api/v4/leads"]';

describe('lead list and search', () => {
  it('uses the supplied input schema for options, bounds and help before dispatch', async () => {
    let registry: Registry | undefined;
    await runCli(['leads', 'list'], {
      runtimeFactory: (context) => {
        registry = context.registry;
        return {
          execute: () =>
            Promise.resolve({
              version: 1 as const,
              operationId: OperationIdSchema.parse(id),
              outcome: 'success' as const,
            }),
        };
      },
    });
    const original = registry!.operations[id]!;
    const schema = original.request.inputSchema as { properties: Record<string, unknown> };
    const properties = Object.fromEntries(
      Object.entries(schema.properties).filter(([key]) => key !== 'order'),
    );
    const modified: Registry = {
      ...registry!,
      operations: {
        [id]: {
          ...original,
          request: {
            ...original.request,
            inputSchema: {
              ...schema,
              properties: { ...properties, limit: { type: 'integer', minimum: 1, maximum: 3 } },
            },
          },
        },
      },
    };
    let calls = 0;
    const options = {
      registry: modified,
      runtimeFactory: () => {
        calls++;
        throw Error();
      },
    };
    expect((await runCli(['leads', 'list', '--order', '{}'], options)).exitCode).toBe(2);
    expect((await runCli(['leads', 'list', '--limit', '4'], options)).exitCode).toBe(2);
    const help = await runCli(['leads', 'list', '--help'], options);
    expect(help.stdout).not.toContain('--order');
    expect(help.stdout).toContain('1-3');
    expect(calls).toBe(0);
  });
  it.each(['leads', 'contacts', 'companies'])(
    'accepts registered JSON order for %s',
    async (resource) => {
      const calls: unknown[] = [];
      const executor = {
        execute: (request: unknown) => {
          calls.push(request);
          return Promise.resolve({
            version: 1 as const,
            operationId: OperationIdSchema.parse(
              JSON.stringify(['amocrm', 'crm', 'GET', `/api/v4/${resource}`]),
            ),
            outcome: 'success' as const,
            value: [],
          });
        },
      };
      const result = await runCli([resource, 'list', '--order', '{"id":"desc"}'], { executor });
      expect(result.exitCode).toBe(0);
      expect(calls[0]).toMatchObject({ arguments: { order: { id: 'desc' } } });
      expect(runCli([resource, 'list', '--help']).stdout).toContain('--order');
    },
  );
  it('routes search and list to the same operation and preserves text', async () => {
    const calls: unknown[] = [];
    const runtimeFactory = () => ({
      execute: (request: unknown) => {
        calls.push(request);
        return Promise.resolve({
          version: 1 as const,
          operationId: OperationIdSchema.parse(id),
          outcome: 'success' as const,
          value: { _embedded: { leads: [] } },
        });
      },
    });
    const search = await runCli(['leads', 'search', '00123'], { runtimeFactory });
    const list = await runCli(['leads', 'list', '--query', '00123'], { runtimeFactory });
    expect(search.exitCode).toBe(0);
    expect(search).toEqual(list);
    expect(calls).toHaveLength(2);
    expect(calls[0]).toEqual(calls[1]);
    expect(calls[0]).toMatchObject({ operationId: id, arguments: { query: '00123' } });
  });

  it('passes pagination and combines reviewed filter shortcuts with nested JSON', async () => {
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
    for (const limit of ['1', '250']) {
      const result = await runCli(
        [
          'leads',
          'list',
          '--limit',
          limit,
          '--page',
          '2',
          '--with',
          'contacts',
          '--filter',
          '{"price":{"from":0}}',
          '--pipeline',
          '5',
          '--status',
          '6',
          '--responsible',
          '7',
        ],
        { executor },
      );
      expect(result.exitCode).toBe(0);
    }
    expect(calls[0]).toMatchObject({
      arguments: {
        limit: 1,
        page: 2,
        with: 'contacts',
        filter: {
          price: { from: 0 },
          statuses: [{ pipeline_id: 5, status_id: 6 }],
          responsible_user_id: 7,
        },
      },
    });
    expect(calls[1]).toMatchObject({ arguments: { limit: 250 } });
  });

  it.each([
    ['--limit', '0'],
    ['--limit', '251'],
    ['--page', '0'],
    ['--page', '9007199254740992'],
    ['--filter', '{'],
    ['--filter', '[]'],
    ['--filter', '{"pipeline_id":1}', '--pipeline', '2'],
    ['--filter', '{"statuses":[]}', '--pipeline', '1', '--status', '2'],
    ['--filter', '{"responsible_user_id":1}', '--responsible', '2'],
    ['--status', '2'],
    ['--pipeline', '0'],
    ['--with', ''],
    ['--query', ''],
    ['--stdin', '--limit', '1'],
  ])('rejects invalid arguments before runtime: %s', async (...args) => {
    let called = false;
    const result = await runCli(['leads', 'list', ...args], {
      runtimeFactory: () => {
        called = true;
        throw Error();
      },
    });
    expect(result.exitCode).toBe(2);
    expect(called).toBe(false);
  });

  it('documents list constraints and exposes options in shell completions', () => {
    for (const args of [
      ['leads', 'list'],
      ['leads', 'search'],
      ['call', 'leads.list'],
    ]) {
      const help = runCli([...args, '--help']);
      expect(help.exitCode).toBe(0);
      for (const option of [
        '--query',
        '--page',
        '--limit',
        '--with',
        '--filter',
        '--pipeline',
        '--status',
        '--responsible',
      ])
        expect(help.stdout).toContain(option);
      expect(help.stdout).toContain('250');
    }
    for (const shell of ['bash', 'zsh', 'fish']) {
      const completion = runCli(['completion', shell]).stdout;
      expect(completion).toContain('--pipeline');
      expect(completion).toContain('--responsible');
    }
  });
});
