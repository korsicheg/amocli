import { describe, expect, it } from 'vitest';
import { runCli } from '../../src/cli/command.js';
import { LEAD_ALIASES, verifyCommandCatalog } from '../../src/cli/catalog.js';
import { generatedRegistry } from '../../src/registry/index.js';
import { OperationIdSchema } from '../../src/contracts/index.js';

const id = '["amocrm","crm","GET","/api/v4/leads/{id}"]';

describe('CLI operation aliases', () => {
  it('describes a short name exactly like its canonical ID', () => {
    expect(runCli(['schema', 'leads.get'])).toEqual(runCli(['schema', id]));
  });

  it('keeps the reviewed public mappings stable and rejects invalid catalogs', () => {
    expect(LEAD_ALIASES).toEqual([
      ['leads.list', '["amocrm","crm","GET","/api/v4/leads"]'],
      ['leads.get', id],
      ['leads.create', '["amocrm","crm","POST","/api/v4/leads"]'],
      ['leads.update', '["amocrm","crm","PATCH","/api/v4/leads/{id}"]'],
      ['leads.update-batch', '["amocrm","crm","PATCH","/api/v4/leads"]'],
      ['leads.create-complex', '["amocrm","crm","POST","/api/v4/leads/complex"]'],
    ]);
    expect(() => verifyCommandCatalog(generatedRegistry, LEAD_ALIASES)).not.toThrow();
    expect(() =>
      verifyCommandCatalog(generatedRegistry, [
        ['x', id],
        ['x', id],
      ]),
    ).toThrow(/collision/);
    expect(() => verifyCommandCatalog(generatedRegistry, [['x', 'missing']])).toThrow(/Missing/);
  });

  it.each(LEAD_ALIASES)(
    'preserves canonical calls and discovery for %s',
    async (alias, canonical) => {
      for (const prefix of [['schema'], ['operations', 'schema'], ['operations', 'describe']]) {
        expect(runCli([...prefix, alias])).toEqual(runCli([...prefix, canonical]));
      }
      const calls: unknown[] = [];
      const runtimeFactory = () => ({
        execute: (request: unknown) => {
          calls.push(request);
          return Promise.resolve({
            version: 1 as const,
            operationId: OperationIdSchema.parse(canonical),
            outcome: 'success' as const,
            value: { ok: true },
          });
        },
      });
      const input = async function* () {
        yield await Promise.resolve('{"id":123,"body":{"name":"test"}}');
      };
      for (const confirm of [[], ['--confirm']]) {
        const short = await runCli(['call', alias, '--stdin', ...confirm], {
          runtimeFactory,
          stdin: input(),
        });
        const full = await runCli(['call', canonical, '--stdin', ...confirm], {
          runtimeFactory,
          stdin: input(),
        });
        expect(short).toEqual(full);
        expect(short.exitCode).toBe(0);
        expect(calls.at(-1)).toEqual(calls.at(-2));
        expect(calls.at(-1)).toMatchObject({
          operationId: canonical,
          arguments: { id: 123, body: { name: 'test' } },
          ...(confirm.length ? { confirmationProvided: true } : {}),
        });
      }
    },
  );

  it('rejects unknown short names without creating an executor', async () => {
    let called = false;
    const result = await runCli(['call', 'leads.GET'], {
      runtimeFactory: () => {
        called = true;
        throw Error();
      },
    });
    expect(result.exitCode).toBe(2);
    expect(called).toBe(false);
  });
});
