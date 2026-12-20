import { expect, it } from 'vitest';
import { runCli } from '../../src/cli/command.js';
import { OperationIdSchema } from '../../src/contracts/index.js';
import { COMMAND_ALIASES } from '../../src/cli/catalog.js';
import { GENERIC_ALIASES } from '../../src/cli/generic-routes.js';
import { composeOperationRegistry } from '../../src/operations/index.js';
import { generatedRegistry } from '../../src/registry/index.js';
import { validateJsonValue } from '../../src/registry/validator.js';

it('accepts a complete search object like the canonical list call', async () => {
  const calls: unknown[] = [];
  const id = '["amocrm","crm","GET","/api/v4/leads"]';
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
  const stdin = async function* () {
    yield await Promise.resolve('{"query":"synthetic"}');
  };
  const canonical = await runCli(['leads', 'list', '--stdin'], { executor, stdin: stdin() });
  const search = await runCli(['leads', 'search', '--stdin'], { executor, stdin: stdin() });
  expect(search).toEqual(canonical);
  expect(calls[1]).toEqual(calls[0]);
});

it.each(['leads', 'contacts', 'companies'])(
  'rejects invalid complete %s search queries before dispatch',
  async (group) => {
    for (const input of [{}, { query: '' }, { query: '   ' }, { query: 42 }, { query: null }]) {
      let dispatched = false;
      const result = await runCli([group, 'search', '--stdin'], {
        executor: {
          execute: () => {
            dispatched = true;
            throw new Error('unexpected dispatch');
          },
        },
        stdin: (async function* () {
          await Promise.resolve();
          yield JSON.stringify(input);
        })(),
      });
      expect(result.exitCode, JSON.stringify(input)).toBe(2);
      expect(dispatched).toBe(false);
    }
  },
);

it('routes every named operation with schema-valid complete arguments like its canonical call', async () => {
  const registry = composeOperationRegistry(generatedRegistry);
  const genericNames = new Set<string>(GENERIC_ALIASES.map(([name]) => name));
  const existingAliases = COMMAND_ALIASES.filter(([name]) => !genericNames.has(name));
  expect(existingAliases).toHaveLength(30);
  for (const [alias, id] of existingAliases) {
    const [group, action] = alias.split('.');
    const input: Record<string, unknown> = {};
    if ((action === 'get' && group !== 'account') || action === 'update') input['id'] = 123;
    if (group === 'statuses') input['pipeline_id'] = 456;
    if (group === 'fields') input['entity_type'] = 'leads';
    if (action === 'create' || action === 'create-complex') input['body'] = [{ name: 'Synthetic' }];
    if (action === 'update') input['body'] = { name: 'Synthetic' };
    if (action === 'update-batch') input['body'] = [{ id: 123, name: 'Synthetic' }];
    if (group === 'tasks' && action === 'create')
      input['body'] = [{ text: 'Synthetic', complete_till: 2000000000 }];
    if (group === 'tasks' && action === 'update') input['body'] = { text: 'Synthetic' };
    if (group === 'tasks' && action === 'update-batch')
      input['body'] = [{ id: 123, text: 'Synthetic' }];
    expect(
      validateJsonValue(input, registry.operations[id]!.request.inputSchema),
      alias,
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
    const canonical = await runCli([group!, action!, '--input', 'synthetic.json', '--confirm'], {
      executor,
      readFile,
    });
    const preferred = await runCli([group!, action!, '--input', 'synthetic.json', '--confirm'], {
      executor,
      readFile,
    });
    expect(preferred, alias).toEqual(canonical);
    expect(preferred.exitCode, alias).toBe(0);
    expect(calls[1], alias).toEqual(calls[0]);
    const stream = () =>
      (async function* () {
        yield await Promise.resolve(JSON.stringify(input));
      })();
    for (const source of [['--stdin'], ['--input', '-']]) {
      const result = await runCli([group!, action!, ...source, '--confirm'], {
        executor,
        stdin: stream(),
      });
      expect(result, `${alias} ${source.join(' ')}`).toEqual(canonical);
      expect(calls.at(-1), alias).toEqual(calls[0]);
    }
    const count = calls.length;
    const mixed = await runCli([group!, action!, '--input', 'synthetic.json', '--stdin'], {
      executor,
      readFile,
    });
    expect(mixed.exitCode, alias).toBe(2);
    expect(calls.length, alias).toBe(count);
    const help = JSON.parse(runCli([group!, action!, '--help', '--json']).stdout ?? '') as {
      options: { name: string; type: string }[];
    };
    const argumentFlag = help.options.find(
      ({ name, type }) =>
        type !== 'boolean' && !['--input', '--fields', '--max-items'].includes(name),
    );
    if (argumentFlag) {
      const result = await runCli(
        [group!, action!, '--input', 'synthetic.json', argumentFlag.name, '123'],
        { executor, readFile },
      );
      expect(result.exitCode, `${alias} ${argumentFlag.name}`).toBe(2);
      expect(calls.length, alias).toBe(count);
    }
    const positional =
      action === 'get' && group !== 'account'
        ? group === 'fields'
          ? 'leads'
          : '123'
        : action === 'update'
          ? '123'
          : undefined;
    if (positional) {
      const result = await runCli([group!, action!, positional, '--input', 'synthetic.json'], {
        executor,
        readFile,
      });
      expect(result.exitCode, alias).toBe(2);
      expect(calls.length, alias).toBe(count);
    }
  }
});

it('distinguishes single, batch and composite effects in help', () => {
  const help = (action: string) =>
    JSON.parse(runCli(['leads', action, '--help', '--json']).stdout ?? '') as {
      effectScope: string;
    };
  expect(help('get').effectScope).toBe('single');
  expect(help('update-batch').effectScope).toBe('batch');
  expect(help('show').effectScope).toBe('composite');
});

it.each([
  ['customer-segments', 'create', 'single'],
  ['tasks', 'create', 'batch'],
  ['notes', 'list-for-entity', 'multiple'],
  ['links', 'list-for-entity', 'multiple'],
  ['customers', 'list-transactions', 'multiple'],
  ['customers', 'list-customer-transactions', 'multiple'],
  ['sources', 'buttons-list', 'multiple'],
  ['notes', 'update-batch-for-entity', 'batch'],
  ['sources', 'delete-batch', 'batch'],
])('reports %s %s scope in human and JSON help', (group, action, scope) => {
  const document = JSON.parse(runCli([group, action, '--help', '--json']).stdout ?? '') as {
    effectScope: string;
    completeInputSelectors?: {
      name: string;
      type: string;
      minItems?: number;
      maxItems?: number;
      items?: { type: string; properties?: unknown[] };
    }[];
  };
  expect(document.effectScope).toBe(scope);
  expect(runCli([group, action, '--help']).stdout).toContain(`Effect scope: ${scope}`);
  if (group === 'tasks' && action === 'create')
    expect(document.completeInputSelectors?.find(({ name }) => name === 'body')).toMatchObject({
      type: 'array',
      minItems: 1,
      maxItems: 50,
      items: { type: 'object' },
    });
  if (group === 'tasks' && action === 'create')
    expect(runCli([group, action, '--help']).stdout).toContain('body: array (required)');
  if (group === 'customer-segments' && action === 'create') {
    expect(document.completeInputSelectors?.find(({ name }) => name === 'body')?.type).toBe(
      'object',
    );
    expect(runCli([group, action, '--help']).stdout).toContain('body: object (required)');
  }
});

it('describes complete inputs and alternatives without exposing hidden output modes', () => {
  const help = (group: string, action: string) =>
    JSON.parse(runCli([group, action, '--help', '--json']).stdout ?? '') as {
      completeInputSelectors: unknown[];
      arguments: { requiredUnless: string[] }[];
      effectScope: string;
    };
  expect(help('files', 'get').completeInputSelectors).toEqual(
    expect.arrayContaining([expect.objectContaining({ name: 'uuid', required: true })]),
  );
  expect(help('notes', 'update-batch-for-entity').completeInputSelectors).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ name: 'entity_id', required: true }),
      expect.objectContaining({ name: 'body', required: true }),
    ]),
  );
  expect(help('leads', 'get').arguments[0]?.requiredUnless).toContain('--id');
  expect(JSON.stringify(help('leads', 'get'))).not.toContain('--human');
  expect(help('notes', 'update-batch-for-entity').effectScope).toBe('batch');
  expect(help('sources', 'delete-batch').effectScope).toBe('batch');
});

it.each(['create', 'update'])(
  'provides a valid synthetic complete input example for leads %s',
  async (action) => {
    const help = JSON.parse(runCli(['leads', action, '--help', '--json']).stdout ?? '') as {
      examples: { input?: unknown }[];
    };
    const example = help.examples.find((item) => item.input !== undefined)?.input;
    expect(example).toBeDefined();
    const id = COMMAND_ALIASES.find(([name]) => name === `leads.${action}`)![1];
    const registry = composeOperationRegistry(generatedRegistry);
    expect(validateJsonValue(example, registry.operations[id]!.request.inputSchema).success).toBe(
      true,
    );
    let request: unknown;
    const executor = {
      execute: (value: unknown) => {
        request = value;
        return Promise.resolve({
          version: 1 as const,
          operationId: OperationIdSchema.parse(id),
          outcome: 'success' as const,
          value: {},
        });
      },
    };
    const result = await runCli(['leads', action, '--stdin', '--dry-run'], {
      executor,
      stdin: (async function* () {
        yield await Promise.resolve(JSON.stringify(example));
      })(),
    });
    expect(result.exitCode).toBe(0);
    expect(request).toMatchObject({ arguments: example, dryRun: true });
  },
);
