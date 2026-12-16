import { unsortedSamples } from './fixtures/unsortedSamples.js';
import { expect, it } from 'vitest';
import { runCli } from '../../src/cli/command.js';
import { UNSORTED_SOURCES_ROUTES } from '../../src/cli/route-families/unsorted-sources.js';
import { generatedRegistry } from '../../src/registry/index.js';
import { composeOperationRegistry } from '../../src/operations/index.js';
import { validateJsonValue } from '../../src/registry/validator.js';
import { OperationIdSchema } from '../../src/contracts/index.js';
import { routeCoverage } from '../../src/cli/route-coverage.js';
import { createSingleAccountConfig } from '../../src/account/index.js';
import { createOperationExecutor } from '../../src/executor/index.js';

it('matches canonical calls for every effective family operation using complete synthetic input', async () => {
  const registry = composeOperationRegistry(generatedRegistry);
  const report = routeCoverage(registry);
  const familyIds = Object.values(registry.operations)
    .filter(
      (op) =>
        ['unsorted', 'sources'].includes(op.metadata.family) &&
        [...report.covered, ...report.missing].includes(op.metadata.id),
    )
    .map((op) => op.metadata.id)
    .sort();
  expect(UNSORTED_SOURCES_ROUTES.map(([, , id]) => id).sort()).toEqual(familyIds);
  expect(UNSORTED_SOURCES_ROUTES).toHaveLength(19);
  for (const [group, action, id] of UNSORTED_SOURCES_ROUTES) {
    const name = `${group}.${action}`;
    const input = unsortedSamples[name];
    expect(
      validateJsonValue(input, registry.operations[id]!.request.inputSchema),
      name,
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
    const route = await runCli([group, action, '--input', 'synthetic.json', '--confirm'], {
      executor,
      readFile,
    });
    const canonical = await runCli(['call', id, '--input', 'synthetic.json', '--confirm'], {
      executor,
      readFile,
    });
    expect(route, name).toEqual(canonical);
    expect(route.exitCode, name).toBe(0);
    expect(calls[0], name).toMatchObject({ operationId: id, arguments: input });
    expect(calls[0], name).toEqual(calls[1]);
    if (!id.includes('"GET"')) {
      const dryRoute = await runCli([group, action, '--input', 'synthetic.json', '--dry-run'], {
        executor,
        readFile,
      });
      const dryCanonical = await runCli(['call', id, '--input', 'synthetic.json', '--dry-run'], {
        executor,
        readFile,
      });
      expect(dryRoute, name).toEqual(dryCanonical);
      expect(calls[2], name).toMatchObject({ dryRun: true });
      expect(calls[2], name).toEqual(calls[3]);
    }
    const count = calls.length;
    expect(
      (
        await runCli([group, action, '--input', 'synthetic.json', '--stdin'], {
          executor,
          readFile,
        })
      ).exitCode,
      name,
    ).toBe(2);
    expect(calls).toHaveLength(count);
    expect(runCli([group, action, '--help']).exitCode, name).toBe(0);
    expect(runCli([group, action, '--help', '--json']).exitCode, name).toBe(0);
  }
});

it('discovers unsorted and source actions', () => {
  for (const [group, action] of [
    ['unsorted', 'list'],
    ['sources', 'list'],
  ]) {
    expect(runCli([group!, action!, '--help']).exitCode).toBe(0);
    expect(runCli([group!, action!, '--help', '--json']).exitCode).toBe(0);
  }
});

it('advertises both families in completions', () => {
  for (const shell of ['bash', 'zsh', 'fish']) {
    const output = runCli(['completion', shell]).stdout ?? '';
    expect(output).toContain('unsorted');
    expect(output).toContain('sources');
    expect(output).toContain('online-chat-update');
  }
});

it('blocks missing selectors and unconfirmed transitions without transport calls', async () => {
  let transportCalls = 0;
  const executor = createOperationExecutor({
    account: createSingleAccountConfig({ accountId: '12345', subdomain: 'example' }),
    registry: composeOperationRegistry(generatedRegistry),
    transport: {
      request: () => {
        transportCalls++;
        throw Error('unexpected transport');
      },
    },
  });
  for (const [group, action] of [
    ['unsorted', 'accept'],
    ['unsorted', 'decline'],
    ['unsorted', 'link'],
    ['unsorted', 'submit'],
    ['sources', 'get'],
    ['sources', 'buttons-get'],
    ['sources', 'online-chat-update'],
  ]) {
    expect((await runCli([group!, action!], { executor })).exitCode).not.toBe(0);
  }
  const readFile = () => Promise.resolve(JSON.stringify({ uid: '001' }));
  for (const action of ['accept', 'decline', 'link']) {
    expect(
      (await runCli(['unsorted', action, '--input', 'synthetic.json'], { executor, readFile }))
        .exitCode,
    ).not.toBe(0);
  }
  expect(transportCalls).toBe(0);
});
