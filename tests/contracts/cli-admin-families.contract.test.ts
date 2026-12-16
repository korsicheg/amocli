import { expect, it } from 'vitest';
import { runCli } from '../../src/cli/command.js';
import { composeOperationRegistry } from '../../src/operations/index.js';
import { generatedRegistry } from '../../src/registry/index.js';
import { routeCoverage } from '../../src/cli/route-coverage.js';
import { ADMINISTRATION_ROUTES } from '../../src/cli/route-families/administration.js';
import { errorResult, ERROR_CODES, OperationIdSchema } from '../../src/contracts/index.js';
import { executorError } from '../../src/executor/index.js';
import { validateJsonValue } from '../../src/registry/validator.js';

it('discovers role creation from the public help tree', () => {
  const root = JSON.parse(runCli(['--help', '--json']).stdout ?? '') as {
    commands: { name: string }[];
  };
  expect(root.commands.map(({ name }) => name)).toContain('roles');
  const group = JSON.parse(runCli(['roles', '--help', '--json']).stdout ?? '') as {
    commands: { name: string }[];
  };
  expect(group.commands.map(({ name }) => name)).toContain('create');
});

it('matches canonical complete-input calls for each discovered route', async () => {
  const registry = composeOperationRegistry(generatedRegistry);
  for (const [group, action, id] of ADMINISTRATION_ROUTES) {
    const root = JSON.parse(runCli(['--help', '--json']).stdout ?? '') as {
      commands: { name: string }[];
    };
    expect(
      root.commands.map(({ name }) => name),
      group,
    ).toContain(group);
    const help = JSON.parse(runCli([group, '--help', '--json']).stdout ?? '') as {
      commands: { name: string }[];
    };
    expect(
      help.commands.map(({ name }) => name),
      `${group} ${action}`,
    ).toContain(action);
    expect(runCli([group, action, '--help', '--json']).exitCode).toBe(0);
    const input: Record<string, unknown> = {};
    if (group === 'statuses') input['pipeline_id'] = 456;
    if (['get', 'update', 'delete'].includes(action)) input['id'] = 123;
    if (action === 'create') input['body'] = [{ name: 'Synthetic' }];
    if (group === 'pipelines' && action === 'create')
      input['body'] = [{ name: 'Synthetic', sort: 1, is_main: false, is_unsorted_on: false }];
    if (group === 'users' && action === 'create')
      input['body'] = [
        { name: 'Synthetic', email: 'synthetic@example.com', password: 'Synthetic123' },
      ];
    if (action === 'update') input['body'] = { name: 'Synthetic' };
    if (action === 'update-batch') input['body'] = [{ id: 123, name: 'Synthetic' }];
    expect(
      validateJsonValue(input, registry.operations[id]!.request.inputSchema),
      `${group} ${action}`,
    ).toMatchObject({ success: true });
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
    const readFile = () => Promise.resolve(JSON.stringify(input));
    const canonical = await runCli(['call', id, '--input', 'synthetic.json', '--confirm'], {
      executor,
      readFile,
    });
    const route = await runCli([group, action, '--input', 'synthetic.json', '--confirm'], {
      executor,
      readFile,
    });
    expect(route, `${group} ${action}`).toEqual(canonical);
    expect(route.exitCode, `${group} ${action}`).toBe(0);
    expect(calls[1], `${group} ${action}`).toEqual(calls[0]);
  }
});

it('covers every callable administration operation', () => {
  const registry = composeOperationRegistry(generatedRegistry);
  const report = routeCoverage(registry);
  expect(
    report.missing.filter((id) =>
      ['pipelines-statuses', 'loss-reasons', 'users-roles'].includes(
        registry.operations[id]!.metadata.family,
      ),
    ),
  ).toEqual([]);
});

it('advertises the routes in human help and shell completions', () => {
  for (const [group, action] of ADMINISTRATION_ROUTES) {
    expect(runCli([group, '--help']).stdout, `${group} ${action}`).toContain(action);
    for (const shell of ['bash', 'zsh', 'fish']) {
      const completion = runCli(['completion', shell]).stdout ?? '';
      expect(completion).toContain(group);
      expect(completion).toContain(action);
    }
  }
});

it('keeps stage selectors and protected role writes subject to execution policy', async () => {
  let dispatches = 0;
  const requests: unknown[] = [];
  const id = OperationIdSchema.parse(
    '["amocrm","crm","PATCH","/api/v4/leads/pipelines/{pipeline_id}/statuses/{id}"]',
  );
  const executor = {
    execute: (request: unknown) => {
      const value = request as {
        operationId: string;
        dryRun: boolean;
        confirmationProvided?: boolean;
      };
      const op = OperationIdSchema.parse(value.operationId);
      const registry = composeOperationRegistry(generatedRegistry);
      if (
        !validateJsonValue(
          (request as { arguments: unknown }).arguments,
          registry.operations[op]!.request.inputSchema,
        ).success
      )
        return Promise.resolve(errorResult(op, executorError(ERROR_CODES.POLICY_DENIED, 'never')));
      requests.push(request);
      if (value.dryRun)
        return Promise.resolve({
          version: 1 as const,
          operationId: op,
          outcome: 'success' as const,
        });
      if (!value.confirmationProvided)
        return Promise.resolve(errorResult(op, executorError(ERROR_CODES.POLICY_DENIED, 'never')));
      dispatches++;
      return Promise.resolve({ version: 1 as const, operationId: op, outcome: 'success' as const });
    },
  };
  const input = (value: unknown) => () => Promise.resolve(JSON.stringify(value));
  const args = ['statuses', 'update', '--input', 'synthetic.json'];
  const stage = { pipeline_id: 456, id: 123, body: { name: 'Synthetic' } };
  const missing = await runCli(args, { executor, readFile: input({ id: 123, body: stage.body }) });
  expect(missing.exitCode).not.toBe(0);
  expect(requests).toHaveLength(0);
  expect(
    (await runCli([...args, '--dry-run'], { executor, readFile: input(stage) })).exitCode,
  ).toBe(0);
  expect(requests[0]).toMatchObject({ operationId: id, arguments: stage, dryRun: true });
  const role = ['roles', 'create', '--input', 'synthetic.json'];
  const roleInput = input({ body: [{ name: 'Synthetic' }] });
  expect((await runCli(role, { executor, readFile: roleInput })).exitCode).not.toBe(0);
  expect(dispatches).toBe(0);
  expect((await runCli([...role, '--confirm'], { executor, readFile: roleInput })).exitCode).toBe(
    0,
  );
  expect(dispatches).toBe(1);
});
