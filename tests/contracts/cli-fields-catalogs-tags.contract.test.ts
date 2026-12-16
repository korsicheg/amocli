import { describe, expect, it } from 'vitest';
import { runCli } from '../../src/cli/command.js';
import { OperationIdSchema } from '../../src/contracts/index.js';
import { composeOperationRegistry } from '../../src/operations/index.js';
import { generatedRegistry } from '../../src/registry/index.js';
import { validateJsonValue } from '../../src/registry/validator.js';
import { FIELDS_CATALOGS_TAGS_ROUTES } from '../../src/cli/route-families/fields-catalogs-tags.js';
import { errorResult, ERROR_CODES } from '../../src/contracts/index.js';
import { executorError } from '../../src/executor/index.js';
import { routeCoverage } from '../../src/cli/route-coverage.js';

describe('fields, catalogs and tags routes', () => {
  it('discovers field creation alongside existing field reads', () => {
    const help = JSON.parse(runCli(['fields', '--help', '--json']).stdout ?? '') as {
      commands: { name: string }[];
    };
    expect(help.commands.map(({ name }) => name)).toEqual(
      expect.arrayContaining(['list', 'get', 'create']),
    );
  });

  it('routes complete synthetic inputs identically to canonical calls', async () => {
    const registry = composeOperationRegistry(generatedRegistry);
    for (const [group, action, id] of FIELDS_CATALOGS_TAGS_ROUTES) {
      const input: Record<string, unknown> = {};
      if (['fields', 'field-groups', 'tags'].includes(group)) input['entity_type'] = 'leads';
      if (group === 'catalog-elements') input['catalog_id'] = 456;
      if (['get', 'update', 'delete'].includes(action)) input['id'] = 123;
      if (action === 'create') input['body'] = [{ name: 'Synthetic' }];
      if (action === 'update') input['body'] = { name: 'Synthetic' };
      if (action === 'update-batch') input['body'] = [{ id: 123, name: 'Synthetic' }];
      if (group === 'fields' && action === 'create')
        input['body'] = [
          { name: 'Synthetic', type: 'multiselect', enums: [{ value: 'A', sort: 1 }] },
        ];
      if (group === 'catalog-elements' && action === 'create')
        input['body'] = [
          {
            name: 'Synthetic',
            custom_fields_values: [{ field_id: 8, values: [{ value: false }] }],
          },
        ];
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
      const canonical = await runCli(['call', id, '--input', 'input.json', '--confirm'], {
        executor,
        readFile,
      });
      const preferred = await runCli([group, action, '--input', 'input.json', '--confirm'], {
        executor,
        readFile,
      });
      expect(preferred, `${group} ${action}`).toEqual(canonical);
      expect(preferred.exitCode, `${group} ${action}`).toBe(0);
      expect(calls[1], `${group} ${action}`).toEqual(calls[0]);
      const stdin = (async function* () {
        yield await Promise.resolve(JSON.stringify(input));
      })();
      expect(
        await runCli([group, action, '--stdin', '--confirm'], { executor, stdin }),
        `${group} ${action}`,
      ).toEqual(canonical);
      expect(calls[2], `${group} ${action}`).toEqual(calls[0]);
    }
  });

  it('covers the effective family operations and advertises selectors and completions', () => {
    const coverage = routeCoverage(composeOperationRegistry(generatedRegistry));
    for (const [, , id] of FIELDS_CATALOGS_TAGS_ROUTES) expect(coverage.covered).toContain(id);
    const help = JSON.parse(
      runCli(['catalog-elements', 'get', '--help', '--json']).stdout ?? '',
    ) as {
      completeInputSelectors: { name: string }[];
      arguments: unknown[];
    };
    expect(help.arguments).toEqual([]);
    expect(help.completeInputSelectors.map(({ name }) => name)).toEqual(['catalog_id', 'id']);
    expect(runCli(['field-groups', 'list', '--help']).stdout).toContain('entity_type');
    expect(runCli(['catalog-elements', 'get', '--help']).stdout).toContain('catalog_id');
    for (const shell of ['bash', 'zsh', 'fish']) {
      const completion = runCli(['completion', shell]).stdout ?? '';
      expect(completion).toContain('list get create update-batch update delete');
      expect(completion).toContain('field-groups');
    }
  });

  it('rejects invalid and conflicting input and preserves write safety policy', async () => {
    const id = OperationIdSchema.parse('["amocrm","crm","POST","/api/v4/{entity_type}/tags"]');
    let remoteCalls = 0;
    const executor = {
      execute: (value: unknown) => {
        const request = value as {
          dryRun?: boolean;
          confirmationProvided?: boolean;
          arguments: unknown;
        };
        if (
          !validateJsonValue(
            request.arguments,
            composeOperationRegistry(generatedRegistry).operations[id]!.request.inputSchema,
          ).success
        )
          return Promise.resolve(
            errorResult(id, executorError(ERROR_CODES.POLICY_DENIED, 'never')),
          );
        if (!request.dryRun && !request.confirmationProvided)
          return Promise.resolve(
            errorResult(id, executorError(ERROR_CODES.POLICY_DENIED, 'never')),
          );
        if (!request.dryRun) remoteCalls++;
        return Promise.resolve({
          version: 1 as const,
          operationId: id,
          outcome: 'success' as const,
        });
      },
    };
    const readFile = () =>
      Promise.resolve(JSON.stringify({ entity_type: 'leads', body: [{ name: 'Synthetic' }] }));
    const invalidFile = () =>
      Promise.resolve(JSON.stringify({ entity_type: 'invalid', body: [{ name: 'Synthetic' }] }));
    const base = ['tags', 'create', '--input', 'input.json'];
    expect((await runCli([...base, '--stdin'], { executor, readFile })).exitCode).toBe(2);
    expect((await runCli(base, { executor, readFile: () => Promise.resolve('{') })).exitCode).toBe(
      2,
    );
    expect(
      (await runCli([...base, '--confirm'], { executor, readFile: invalidFile })).exitCode,
    ).not.toBe(0);
    expect((await runCli([...base, '--dry-run'], { executor, readFile })).exitCode).toBe(0);
    expect((await runCli(base, { executor, readFile })).exitCode).not.toBe(0);
    expect(remoteCalls).toBe(0);
    expect((await runCli([...base, '--confirm'], { executor, readFile })).exitCode).toBe(0);
    expect(remoteCalls).toBe(1);
  });
});
