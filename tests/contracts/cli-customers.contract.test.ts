import { describe, expect, it } from 'vitest';
import { runCli } from '../../src/cli/command.js';
import { OperationIdSchema } from '../../src/contracts/index.js';
import { CUSTOMER_ROUTES } from '../../src/cli/route-families/customers.js';
import { routeCoverage } from '../../src/cli/route-coverage.js';
import { composeOperationRegistry } from '../../src/operations/index.js';
import { generatedRegistry } from '../../src/registry/index.js';
import { createOperationExecutor } from '../../src/executor/index.js';
import { accountConfig } from './fixtures/contracts.fixture.js';
import { composeCustomerTransactionsWrite } from '../../src/operations/customers/transactions-write/index.js';

describe('customer routes', () => {
  it('covers both families and preserves complete input and execution policy for every route', async () => {
    const inputs: Record<string, unknown> = {
      'customers.list': { filter: { id: [12] }, page: 2 },
      'customers.get': { id: 12, with: 'contacts' },
      'customers.create': { body: [{ name: 'Example', _embedded: { segments: [{ id: 33 }] } }] },
      'customers.update': {
        id: 12,
        body: { custom_fields_values: [{ field_id: 8, values: [{ value: 'sample' }] }] },
      },
      'customers.update-batch': { body: [{ id: 12, name: 'Example' }] },
      'customers.list-transactions': { filter: { id: [44] }, page: 2 },
      'customers.list-customer-transactions': { customer_id: 12, filter: { id: [44] }, limit: 10 },
      'customers.create-transactions': {
        customer_id: 12,
        accrue_bonus: true,
        body: [{ price: 500, comment: 'Example' }],
      },
      'customers.delete-transaction': { customer_id: 12, transaction_id: 44 },
      'customers.adjust-bonus-points': { customer_id: 12, body: { earn: 10 } },
      'customers.set-mode': { body: { is_enabled: true, mode: 'segments' } },
      'customer-statuses.list': {},
      'customer-statuses.get': { id: 8 },
      'customer-statuses.create': { body: [{ name: 'Example', sort: 10 }] },
      'customer-statuses.update': { id: 8, body: { name: 'Updated' } },
      'customer-statuses.delete': { id: 8 },
      'customer-segments.list': {},
      'customer-segments.get': { id: 9 },
      'customer-segments.create': { body: [{ name: 'Example' }] },
      'customer-segments.update': { id: 9, body: { name: 'Updated' } },
      'customer-segments.delete': { id: 9 },
    };
    const report = routeCoverage(composeOperationRegistry(generatedRegistry));
    expect(CUSTOMER_ROUTES).toHaveLength(21);
    for (const [group, action, id] of CUSTOMER_ROUTES) {
      const key = `${group}.${action}`;
      expect(report.covered, key).toContain(id);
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
      const readFile = () => Promise.resolve(JSON.stringify(inputs[key]));
      const route = await runCli([group, action, '--input', 'synthetic.json', '--confirm'], {
        executor,
        readFile,
      });
      const canonical = await runCli(['call', id, '--input', 'synthetic.json', '--confirm'], {
        executor,
        readFile,
      });
      expect(route.exitCode, key).toBe(0);
      expect(route, key).toEqual(canonical);
      expect(calls[0], key).toEqual(calls[1]);
      expect(calls[0], key).toMatchObject({
        operationId: id,
        arguments: inputs[key],
        confirmationProvided: true,
      });
    }
  });
  it('documents feature prerequisites, effects and distinct transaction routes', () => {
    for (const [group, action] of CUSTOMER_ROUTES) {
      const human = runCli([group, action, '--help']).stdout ?? '';
      const json = JSON.parse(runCli([group, action, '--help', '--json']).stdout ?? '') as {
        prerequisite: string;
        effects: { type: string; confirmationRequired: boolean }[];
        examples: { input?: unknown }[];
      };
      expect(human).toContain('account permissions');
      expect(json.prerequisite).toContain('account permissions');
      expect(json.effects[0]?.type).toBe(/^(get|list)/.test(action) ? 'read' : 'write');
      if (action === 'create-transactions')
        expect(JSON.stringify(json.examples)).toContain('customer_id');
      for (const shell of ['bash', 'zsh', 'fish']) {
        const completion = runCli(['completion', shell]).stdout ?? '';
        expect(completion).toContain(action);
        expect(completion).toContain(group);
      }
    }
    expect(runCli(['customers', '--help']).stdout).toContain('across the account');
    expect(runCli(['customers', '--help']).stdout).toContain('for one customer');
  });
  it('runs the compact transaction example as complete input', async () => {
    const help = JSON.parse(
      runCli(['customers', 'create-transactions', '--help', '--json']).stdout ?? '',
    ) as {
      examples: { input?: unknown }[];
    };
    const input = help.examples.find((example) => example.input !== undefined)?.input;
    expect(JSON.stringify(input).length).toBeLessThan(200);
    let request: unknown;
    const executor = {
      execute: (value: unknown) => {
        request = value;
        return Promise.resolve({
          version: 1 as const,
          operationId: OperationIdSchema.parse(
            '["amocrm","crm","POST","/api/v4/customers/{customer_id}/transactions"]',
          ),
          outcome: 'success' as const,
        });
      },
    };
    const result = await runCli(
      ['customers', 'create-transactions', '--input', 'example.json', '--confirm'],
      { executor, readFile: () => Promise.resolve(JSON.stringify(input)) },
    );
    expect(result.exitCode).toBe(0);
    expect(request).toMatchObject({ arguments: input });
  });
  it('does not send invalid input, dry runs or unconfirmed protected writes to transport', async () => {
    let dispatched = 0;
    const transport = {
      request: () => {
        dispatched++;
        throw Error('unexpected dispatch');
      },
    };
    const composition = composeCustomerTransactionsWrite(generatedRegistry, transport);
    const executor = createOperationExecutor({ ...composition, account: accountConfig, transport });
    for (const [input, flags] of [
      ['not json', ['--confirm']],
      ['{"customer_id":12,"transaction_id":"bad"}', ['--confirm']],
      ['{"customer_id":12,"transaction_id":44}', ['--dry-run', '--confirm']],
      ['{"customer_id":12,"transaction_id":44}', []],
    ] as const) {
      const result = await runCli(['customers', 'delete-transaction', '--stdin', ...flags], {
        executor,
        stdin: (async function* () {
          yield await Promise.resolve(input);
        })(),
      });
      expect(result.exitCode === 0, JSON.stringify(result)).toBe(
        flags.includes('--dry-run' as never),
      );
    }
    expect(dispatched).toBe(0);
  });
  it('routes complete customer input to the canonical operation', async () => {
    const calls: unknown[] = [];
    const id = '["amocrm","crm","GET","/api/v4/customers"]';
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
        yield await Promise.resolve('{"filter":{"id":[12]},"page":2}');
      },
    });
    const route = await runCli(['customers', 'list', '--stdin'], { executor, stdin: stdin() });
    const canonical = await runCli(['call', id, '--stdin'], { executor, stdin: stdin() });
    expect(route.exitCode).toBe(0);
    expect(route).toEqual(canonical);
    expect(calls[0]).toEqual(calls[1]);
    expect(calls[0]).toMatchObject({
      operationId: id,
      arguments: { filter: { id: [12] }, page: 2 },
    });
  });
});
