import { fileCases } from './fixtures/fileCases.js';
import { describe, expect, it } from 'vitest';
import { runCli } from '../../src/cli/command.js';
import { errorResult, ERROR_CODES, OperationIdSchema } from '../../src/contracts/index.js';
import { executorError } from '../../src/executor/index.js';
import { composeOperationRegistry } from '../../src/operations/index.js';
import { generatedRegistry } from '../../src/registry/index.js';
import { validateJsonValue } from '../../src/registry/validator.js';
import { classifyConfirmation } from '../../src/confirmation/index.js';

describe('file and entity attachment routes', () => {
  it('distinguishes file operations from entity attachments in discovery', () => {
    const root = JSON.parse(runCli(['--help', '--json']).stdout ?? '') as {
      commands: { name: string }[];
    };
    expect(root.commands.map(({ name }) => name)).toEqual(
      expect.arrayContaining(['files', 'entity-files']),
    );
    expect(runCli(['files', '--help']).stdout).toContain('files');
    expect(runCli(['entity-files', '--help']).stdout).toContain('entity');
  });
  it('routes schema-valid complete inputs and policy exactly like canonical calls', async () => {
    const registry = composeOperationRegistry(generatedRegistry);
    const calls: unknown[] = [];
    const executor = {
      execute: (request: unknown) => {
        calls.push(request);
        return Promise.resolve({
          version: 1 as const,
          operationId: OperationIdSchema.parse((request as { operationId: string }).operationId),
          outcome: 'success' as const,
          value: {},
        });
      },
    };
    for (const [group, action, service, method, path, input] of fileCases) {
      const id = JSON.stringify(['amocrm', service, method, path]);
      expect(
        validateJsonValue(input, registry.operations[id]!.request.inputSchema).success,
        id,
      ).toBe(true);
      const stdin = async function* () {
        await Promise.resolve();
        yield JSON.stringify(input);
      };
      const operation = registry.operations[id]!;
      const policy = classifyConfirmation(operation).required ? ['--confirm'] : [];
      const route = await runCli([group, action, '--stdin', ...policy], {
        executor,
        stdin: stdin(),
      });
      const canonical = await runCli(['call', id, '--stdin', ...policy], {
        executor,
        stdin: stdin(),
      });
      expect(route.exitCode, id).toBe(0);
      expect(route).toEqual(canonical);
      expect(calls.at(-1)).toEqual(calls.at(-2));
      expect(calls.at(-1)).toMatchObject({ operationId: id, arguments: input });
      const help = JSON.parse(runCli([group, action, '--help', '--json']).stdout ?? '') as {
        effects: unknown[];
        arguments: unknown[];
        summary: string;
      };
      expect(help.effects[0]).toMatchObject({
        type: operation.metadata.risk.effect === 'read' ? 'read' : 'write',
        confirmationRequired: classifyConfirmation(operation).required,
      });
      expect(help.arguments).toEqual([]);
      expect(help.summary).toContain('JSON arguments, not file content');
    }
    for (const shell of ['bash', 'zsh', 'fish']) {
      const completion = runCli(['completion', shell]).stdout ?? '';
      expect(completion).toContain('entity-files');
      expect(completion).toContain('create-session');
    }
  });
  it('rejects invalid argument documents before constructing a runtime', async () => {
    let runtimeCalls = 0;
    const runtimeFactory = () => {
      runtimeCalls++;
      throw Error('unexpected runtime');
    };
    for (const readFile of [
      () => Promise.resolve('{'),
      () => Promise.reject(Error('unreadable')),
    ]) {
      expect(
        (await runCli(['files', 'delete', '--input', 'args.json'], { runtimeFactory, readFile }))
          .exitCode,
      ).toBe(2);
    }
    expect(runtimeCalls).toBe(0);
  });
  it('passes dry-run and confirmation to the shared policy boundary without dispatch', async () => {
    let dispatches = 0;
    const executor = {
      execute: (value: unknown) => {
        const request = value as {
          operationId: string;
          dryRun: boolean;
          confirmationProvided?: boolean;
        };
        const id = OperationIdSchema.parse(request.operationId);
        if (!request.dryRun && !request.confirmationProvided)
          return Promise.resolve(
            errorResult(id, executorError(ERROR_CODES.POLICY_DENIED, 'never')),
          );
        if (!request.dryRun) dispatches++;
        return Promise.resolve({
          version: 1 as const,
          operationId: id,
          outcome: 'success' as const,
          value: {},
        });
      },
    };
    const registry = composeOperationRegistry(generatedRegistry);
    for (const [group, action, , , , input] of fileCases.filter(
      (item) =>
        classifyConfirmation(
          registry.operations[JSON.stringify(['amocrm', item[2], item[3], item[4]])]!,
        ).required,
    )) {
      const readFile = () => Promise.resolve(JSON.stringify(input));
      const args = [group, action, '--input', 'args.json'];
      expect((await runCli(args, { executor, readFile })).exitCode).toBe(1);
      expect((await runCli([...args, '--dry-run'], { executor, readFile })).exitCode).toBe(0);
    }
    expect(dispatches).toBe(0);
  });
});
