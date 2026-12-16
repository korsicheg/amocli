import { expect, it } from 'vitest';
import { routeCoverage } from '../../src/cli/route-coverage.js';
import { composeOperationRegistry } from '../../src/operations/index.js';
import { generatedRegistry } from '../../src/registry/index.js';
import { RESOURCE_ROUTES } from '../../src/cli/routes.js';
import { COMMAND_ALIASES } from '../../src/cli/catalog.js';
import { runCli } from '../../src/cli/command.js';
import { OperationIdSchema } from '../../src/contracts/index.js';

it('covers every effective operation before hiding legacy discovery', () => {
  const report = routeCoverage(composeOperationRegistry(generatedRegistry));
  expect(report.missing).toEqual([]);
});

it('records route and canonical calls found through the public help tree', async () => {
  const registry = composeOperationRegistry(generatedRegistry);
  const effective = routeCoverage(registry).covered;
  const aliases = new Map(COMMAND_ALIASES);
  const observed: string[] = [];
  const queue: string[][] = [[]];
  while (queue.length) {
    const path = queue.shift()!;
    const help = JSON.parse(runCli([...path, '--help', '--json']).stdout ?? '') as {
      commands?: { name: string }[];
    };
    if (help.commands) {
      for (const command of help.commands) queue.push([...path, command.name]);
      continue;
    }
    const [group = '', action = ''] = path;
    const target = RESOURCE_ROUTES[group]?.[action];
    if (path.length !== 2 || target !== `${group}.${action}`) continue;
    const id = aliases.get(target);
    if (!id || !effective.includes(id)) continue;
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
    const options = { executor, readFile: () => Promise.resolve('{}') };
    const route = await runCli([...path, '--input', 'synthetic.json', '--confirm'], options);
    const canonical = await runCli(['call', id, '--input', 'synthetic.json', '--confirm'], options);
    expect(route.exitCode, path.join(' ')).toBe(0);
    expect(canonical.exitCode, id).toBe(0);
    expect(calls, path.join(' ')).toHaveLength(2);
    expect(calls[0], path.join(' ')).toEqual(calls[1]);
    expect(calls[0], path.join(' ')).toMatchObject({ operationId: id });
    observed.push(id);
  }
  expect(observed.sort()).toEqual(effective);
});

it('reports a removed primary route as missing', () => {
  const registry = composeOperationRegistry(generatedRegistry);
  const leads = Object.fromEntries(
    Object.entries(RESOURCE_ROUTES['leads']!).filter(([action]) => action !== 'get'),
  );
  const report = routeCoverage(registry, { ...RESOURCE_ROUTES, leads });
  expect(report.missing).toContain('["amocrm","crm","GET","/api/v4/leads/{id}"]');
  expect(runCli(['--help']).stdout).toContain('operations');
});
