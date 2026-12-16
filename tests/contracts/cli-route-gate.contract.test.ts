import { expect, it } from 'vitest';
import { routeCoverage } from '../../src/cli/route-coverage.js';
import { composeOperationRegistry } from '../../src/operations/index.js';
import { generatedRegistry } from '../../src/registry/index.js';
import { RESOURCE_ROUTES } from '../../src/cli/routes.js';
import { COMMAND_ALIASES } from '../../src/cli/catalog.js';
import { runCli } from '../../src/cli/command.js';
import { recordingExecutor } from './fixtures/recording-executor.js';
import { OperationIdSchema } from '../../src/contracts/index.js';
import { validateJsonValue } from '../../src/registry/validator.js';
import { ADMINISTRATION_ROUTES } from '../../src/cli/route-families/administration.js';
import { FIELDS_CATALOGS_TAGS_ROUTES } from '../../src/cli/route-families/fields-catalogs-tags.js';
import { ACTIVITY_LINK_ROUTES } from '../../src/cli/route-families/activity-links.js';
import { customerSamples } from './fixtures/customerSamples.js';
import { integrationSamples } from './fixtures/integrationSamples.js';
import { unsortedSamples } from './fixtures/unsortedSamples.js';
import { fileCases } from './fixtures/fileCases.js';
import { adminInputFor } from './fixtures/adminInputFor.js';
import { fieldsInputFor } from './fixtures/fieldsInputFor.js';
import { activityInputFor } from './fixtures/activityInputFor.js';
import { exampleFor } from '../../src/cli/schema-views.js';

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
      completeInputSelectors?: { name: string; required: boolean }[];
      examples?: { input?: unknown }[];
      exampleUnavailable?: string;
    };
    if (help.commands) {
      for (const command of help.commands) queue.push([...path, command.name]);
      continue;
    }
    const [group = '', action = ''] = path;
    const target = RESOURCE_ROUTES[group]?.[action];
    if (path.length !== 2 || target !== `${group}.${action}`) continue;
    const id = aliases.get(target);
    expect(id, `unmapped route ${path.join(' ')}`).toBeDefined();
    if (!id) throw new Error(`Unmapped route: ${path.join(' ')}`);
    expect(effective, `unexpected target ${path.join(' ')}`).toContain(id);
    const schema = registry.operations[id]!.request.inputSchema;
    if (typeof schema === 'object' && schema.properties && typeof schema.properties === 'object') {
      expect(
        help.completeInputSelectors?.map(({ name }) => name),
        path.join(' '),
      ).toEqual(Object.keys(schema.properties));
      for (const field of help.completeInputSelectors ?? []) {
        expect(field.required, `${path.join(' ')} ${field.name}`).toBe(
          Array.isArray(schema.required) && schema.required.includes(field.name),
        );
      }
    }
    const synthetic = help.examples?.find((item) => item.input !== undefined)?.input;
    if (synthetic !== undefined)
      expect(validateJsonValue(synthetic, schema).success, path.join(' ')).toBe(true);
    else expect(help.exampleUnavailable, path.join(' ')).toBeTruthy();
    const { calls, executor } = recordingExecutor();
    const key = `${group}.${action}`;
    const member = (routes: readonly (readonly string[])[]) =>
      routes.some(([g, a]) => g === group && a === action);
    const sample =
      customerSamples[key] ??
      integrationSamples[key] ??
      unsortedSamples[key] ??
      fileCases.find(([g, a]) => g === group && a === action)?.[5] ??
      (member(ADMINISTRATION_ROUTES) ? adminInputFor(group, action) : undefined) ??
      (member(FIELDS_CATALOGS_TAGS_ROUTES) ? fieldsInputFor(group, action) : undefined) ??
      (member(ACTIVITY_LINK_ROUTES) ? activityInputFor(group, action) : undefined) ??
      (
        {
          'tasks.create': { body: [{ text: 'Example', complete_till: 1735689600 }] },
          'tasks.update': { id: 123, body: { text: 'Example' } },
          'tasks.update-batch': { body: [{ id: 123, text: 'Example' }] },
        } as Record<string, unknown>
      )[key] ??
      (['contacts', 'companies'].includes(group) &&
      ['create', 'update', 'update-batch'].includes(action)
        ? adminInputFor(group, action)
        : undefined) ??
      exampleFor(registry.operations[id]!) ??
      {};
    const validation = validateJsonValue(sample, registry.operations[id]!.request.inputSchema);
    expect(validation.success, `${key}: ${JSON.stringify(validation)}`).toBe(true);
    const options = { executor, readFile: () => Promise.resolve(JSON.stringify(sample)) };
    const route = await runCli([...path, '--input', 'synthetic.json', '--confirm'], options);
    const canonical = await runCli(['call', id, '--input', 'synthetic.json', '--confirm'], options);
    expect(route.exitCode, path.join(' ')).toBe(0);
    expect(canonical.exitCode, id).toBe(0);
    expect(calls, path.join(' ')).toHaveLength(2);
    expect(calls[0], path.join(' ')).toEqual(calls[1]);
    expect(calls[0], path.join(' ')).toMatchObject({
      operationId: id,
      arguments: sample,
      confirmationProvided: true,
    });
    observed.push(id);
  }
  expect(observed.sort()).toEqual(effective);
});

it('reports a removed primary route as missing and retains legacy discovery for a gap', async () => {
  const registry = composeOperationRegistry(generatedRegistry);
  const leads = Object.fromEntries(
    Object.entries(RESOURCE_ROUTES['leads']!).filter(([action]) => action !== 'get'),
  );
  const report = routeCoverage(registry, { ...RESOURCE_ROUTES, leads });
  expect(report.missing).toContain('["amocrm","crm","GET","/api/v4/leads/{id}"]');
  const original = registry.operations['["amocrm","crm","GET","/api/v4/leads/{id}"]']!;
  const id = OperationIdSchema.parse('["amocrm","crm","GET","/api/v4/unrouted-test"]');
  const incomplete = {
    ...registry,
    operations: {
      ...registry.operations,
      [id]: { ...original, metadata: { ...original.metadata, id, path: '/api/v4/unrouted-test' } },
    },
  };
  expect(routeCoverage(incomplete).missing).toContain(id);
  expect((await runCli(['--help'], { registry: incomplete })).stdout).toContain('operations');
  const root = JSON.parse(
    (await runCli(['--help', '--json'], { registry: incomplete })).stdout ?? '',
  ) as { commands: { name: string }[] };
  expect(root.commands.map(({ name }) => name)).toContain('call');
  for (const shell of ['bash', 'zsh', 'fish'])
    expect((await runCli(['completion', shell], { registry: incomplete })).stdout).toContain(
      '--human',
    );
});
