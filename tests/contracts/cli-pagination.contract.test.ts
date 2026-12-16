import { describe, expect, it } from 'vitest';
import { runCli } from '../../src/cli/command.js';
import { OperationIdSchema } from '../../src/contracts/index.js';
import { createSingleAccountConfig } from '../../src/account/index.js';

type Output = {
  value: { _embedded: { leads: { id: number }[] } };
  outcome: string;
  items: { value: { _embedded: { leads: { id: number }[] } } }[];
};
const output = (text: string): Output => JSON.parse(text) as Output;

const operationId = OperationIdSchema.parse('["amocrm","crm","GET","/api/v4/leads"]');

describe('bounded lead pagination', () => {
  it('accepts only the runtime account origin for absolute continuation signals', async () => {
    for (const host of ['example.amocrm.ru', 'other.amocrm.ru']) {
      let calls = 0;
      const executor = {
        execute: () => {
          calls++;
          return Promise.resolve({
            version: 1 as const,
            operationId,
            outcome: 'success' as const,
            value: {
              _embedded: { leads: [] },
              _links: calls === 1 ? { next: { href: `https://${host}/api/v4/leads?page=2` } } : {},
            },
          });
        },
      };
      const account = createSingleAccountConfig({ accountId: '12345', subdomain: 'example' });
      const result = await runCli(['leads', 'list', '--all'], {
        runtimeFactory: () => ({ executor, account }),
      });
      expect(result.exitCode).toBe(host === 'example.amocrm.ru' ? 0 : 1);
      expect(calls).toBe(host === 'example.amocrm.ru' ? 2 : 1);
    }
  });
  it.each([
    { _embedded: null },
    { _embedded: { leads: null } },
    { _embedded: { leads: [] }, _links: null },
    {
      _embedded: { leads: [] },
      _links: { next: { href: 'https://evil.example/api/v4/leads?page=2' } },
    },
    {
      _embedded: { leads: [] },
      _links: { next: { href: 'https://user@acme.amocrm.ru/api/v4/leads?page=2' } },
    },
    { _embedded: { leads: [] }, _links: { next: { href: '?page=2&page=2' } } },
  ])(
    'marks malformed pages or continuation signals incomplete without following them',
    async (value) => {
      let calls = 0;
      const executor = {
        execute: () => {
          calls++;
          return Promise.resolve({
            version: 1 as const,
            operationId,
            outcome: 'success' as const,
            value,
          });
        },
      };
      const result = await runCli(['leads', 'list', '--all'], { executor });
      expect(result.exitCode).toBe(1);
      expect(calls).toBe(1);
    },
  );
  it('keeps a stable page size and returns more than 32 redacted records', async () => {
    const calls: { arguments: { page: number; limit: number } }[] = [];
    const executor = {
      execute: (request: unknown) => {
        const call = request as { arguments: { page: number; limit: number } };
        calls.push(call);
        const start = (call.arguments.page - 1) * call.arguments.limit;
        const leads = Array.from(
          { length: Math.min(call.arguments.limit, 50 - start) },
          (_, i) => ({
            id: start + i + 1,
            access_token: 'secret-value',
          }),
        );
        return Promise.resolve({
          version: 1 as const,
          operationId,
          outcome: 'success' as const,
          value: {
            _embedded: { leads },
            _links:
              start + leads.length < 50
                ? { next: { href: `?page=${call.arguments.page + 1}` } }
                : {},
          },
        });
      },
    };
    const result = await runCli(['leads', 'list', '--all', '--limit', '20', '--max-items', '25'], {
      executor,
    });
    expect(result.exitCode).toBe(1);
    expect(calls.map((call) => call.arguments.limit)).toEqual([20, 20]);
    const body = output(result.stdout!);
    expect(body.items[0]!.value._embedded.leads.map((lead) => lead.id)).toEqual(
      Array.from({ length: 25 }, (_, i) => i + 1),
    );
    expect(result.stdout).not.toContain('secret-value');
    const complete = await runCli(['leads', 'list', '--all'], { executor });
    expect(complete.exitCode).toBe(0);
    expect(output(complete.stdout!).value._embedded.leads).toHaveLength(50);
  });
  it('collects HAL pages in order without losing filters', async () => {
    const calls: unknown[] = [];
    const executor = {
      execute: (request: unknown) => {
        calls.push(request);
        return Promise.resolve({
          version: 1 as const,
          operationId,
          outcome: 'success' as const,
          value: {
            _embedded: { leads: [{ id: calls.length }] },
            _links: calls.length === 1 ? { next: { href: '?page=2' } } : {},
          },
        });
      },
    };
    const result = await runCli(['leads', 'list', '--all', '--filter', '{"price":{"from":1}}'], {
      executor,
    });
    expect(result.exitCode).toBe(0);
    expect(calls).toHaveLength(2);
    expect(calls[1]).toMatchObject({ arguments: { page: 2, filter: { price: { from: 1 } } } });
    expect(output(result.stdout!).value._embedded.leads).toEqual([{ id: 1 }, { id: 2 }]);
  });

  it.each(['contacts', 'companies'])('collects %s HAL collections', async (resource) => {
    let calls = 0;
    const id = OperationIdSchema.parse(`["amocrm","crm","GET","/api/v4/${resource}"]`);
    const executor = {
      execute: () => {
        calls++;
        return Promise.resolve({
          version: 1 as const,
          operationId: id,
          outcome: 'success' as const,
          value: {
            _embedded: { [resource]: [{ id: calls }] },
            _links: calls === 1 ? { next: { href: '?page=2' } } : {},
          },
        });
      },
    };
    const result = await runCli([resource, 'list', '--all'], { executor });
    expect(result.exitCode).toBe(0);
    expect(calls).toBe(2);
    expect(result.stdout).toContain(`"${resource}"`);
    expect(result.stdout).toContain('"id": 2');
  });

  it('limits requests and stops at max items', async () => {
    const calls: unknown[] = [];
    const executor = {
      execute: (request: unknown) => {
        calls.push(request);
        return Promise.resolve({
          version: 1 as const,
          operationId,
          outcome: 'success' as const,
          value: {
            _embedded: { leads: [{ id: 1 }, { id: 2 }] },
            _links: { next: { href: '?page=2' } },
          },
        });
      },
    };
    const result = await runCli(['call', 'leads.list', '--all', '--max-items', '1'], { executor });
    expect(result.exitCode).toBe(1);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ arguments: { page: 1, limit: 32 } });
    expect(output(result.stdout!).items[0]!.value._embedded.leads).toEqual([{ id: 1 }]);
  });

  it.each([
    ['--all', '--page', '1'],
    ['--max-items', '1'],
    ['--all', '--max-items', '0'],
    ['--all', '--stdin'],
    ['--all', '--dry-run'],
  ])('rejects invalid pagination before dispatch: %s', async (...args) => {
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

  it('preserves collected pages on failure or repeated cursor', async () => {
    for (const fail of [true, false]) {
      let calls = 0;
      const executor = {
        execute: () => {
          calls++;
          if (fail && calls === 2)
            return Promise.resolve({
              version: 1 as const,
              operationId,
              outcome: 'error' as const,
              error: {
                code: 'UPSTREAM_FAILURE' as const,
                message: 'failed',
                retryability: 'never' as const,
              },
            });
          return Promise.resolve({
            version: 1 as const,
            operationId,
            outcome: 'success' as const,
            value: { _embedded: { leads: [{ id: calls }] }, _links: { next: { href: '?page=2' } } },
          });
        },
      };
      const result = await runCli(['leads', 'list', '--all'], { executor });
      expect(result.exitCode).toBe(1);
      expect(calls).toBe(2);
      const body = output(result.stdout!);
      expect(body.outcome).toBe('partial');
      expect(body.items[0]!.value._embedded.leads.length).toBe(fail ? 1 : 2);
    }
  });

  it('stops at the finite page budget', async () => {
    let calls = 0;
    const executor = {
      execute: () =>
        Promise.resolve({
          version: 1 as const,
          operationId,
          outcome: 'success' as const,
          value: { _embedded: { leads: [] }, _links: { next: { href: `?page=${++calls + 1}` } } },
        }),
    };
    const result = await runCli(['leads', 'list', '--all'], { executor });
    expect(calls).toBe(100);
    expect(result.exitCode).toBe(1);
  });

  it('accepts empty executor responses and stops without another request', async () => {
    let calls = 0;
    const executor = {
      execute: () => {
        calls++;
        return Promise.resolve({ version: 1 as const, operationId, outcome: 'success' as const });
      },
    };
    expect((await runCli(['leads', 'list', '--all'], { executor })).exitCode).toBe(0);
    expect(calls).toBe(1);
  });

  it('preserves interrupt and deadline status during a later page', async () => {
    for (const timed of [false, true]) {
      const controller = new AbortController();
      let calls = 0;
      const executor = {
        execute: () => {
          calls++;
          if (calls === 1)
            return Promise.resolve({
              version: 1 as const,
              operationId,
              outcome: 'success' as const,
              value: { _embedded: { leads: [] }, _links: { next: { href: '?page=2' } } },
            });
          if (!timed) controller.abort();
          return new Promise<never>(() => {});
        },
      };
      const result = await runCli(['leads', 'list', '--all'], {
        executor,
        signal: controller.signal,
        ...(timed ? { deadline: Date.now() + 30 } : {}),
      });
      expect(result.exitCode).toBe(timed ? 124 : 130);
      expect(calls).toBe(2);
    }
  });

  it('preserves output limit errors when collecting pages', async () => {
    const executor = {
      execute: () =>
        Promise.resolve({
          version: 1 as const,
          operationId,
          outcome: 'success' as const,
          value: {
            _embedded: {
              leads: Array.from({ length: 32 }, (_, id) => ({ id, name: 'x'.repeat(3000) })),
            },
          },
        }),
    };
    expect((await runCli(['leads', 'list', '--all'], { executor })).exitCode).toBe(4);
  });

  it('documents flags and offers shell completion', () => {
    expect(runCli(['leads', 'list', '--help']).stdout).toContain('100 pages');
    for (const shell of ['bash', 'zsh', 'fish']) {
      const output = runCli(['completion', shell]).stdout;
      expect(output).toContain('--all');
      expect(output).toContain('--max-items');
    }
  });
});
