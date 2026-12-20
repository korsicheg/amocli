import { describe, expect, it } from 'vitest';
import { runCli } from '../../src/cli/command.js';
import { LEAD_ALIASES } from '../../src/cli/catalog.js';
import { validateJsonValue } from '../../src/registry/validator.js';
import { composeOperationRegistry } from '../../src/operations/index.js';
import { generatedRegistry } from '../../src/registry/index.js';
import { OperationIdSchema } from '../../src/contracts/index.js';

describe('resource help examples', () => {
  it.each(LEAD_ALIASES)('publishes schema-valid input for %s', (alias, id) => {
    const [group, action] = alias.split('.');
    const result = runCli([group!, action!, '--help', '--json']);
    expect(result.exitCode).toBe(0);
    const help = JSON.parse(result.stdout!) as {
      examples?: { input?: unknown }[];
      exampleUnavailable?: string;
    };
    const input = help.examples?.find((example) => example.input !== undefined)?.input;
    if (input === undefined) expect(help.exampleUnavailable).toBeTruthy();
    else
      expect(
        validateJsonValue(
          input,
          composeOperationRegistry(generatedRegistry).operations[id]!.request.inputSchema,
        ).success,
      ).toBe(true);
  });

  it('passes the update example through dry-run without dispatch', async () => {
    const help = JSON.parse(runCli(['leads', 'update', '--help', '--json']).stdout!) as {
      examples: { input?: unknown }[];
    };
    const input = help.examples.find((example) => example.input !== undefined)?.input;
    expect(input).toBeDefined();
    let request: unknown;
    let dispatches = 0;
    const result = await runCli(['leads', 'update', '--stdin', '--dry-run'], {
      stdin: (async function* () {
        yield await Promise.resolve(JSON.stringify(input));
      })(),
      runtimeFactory: ({ registry }) => ({
        execute: (value: unknown) => {
          request = value;
          const call = value as { operationId: string; arguments: unknown; dryRun: boolean };
          expect(
            validateJsonValue(
              call.arguments,
              registry.operations[call.operationId]!.request.inputSchema,
            ).success,
          ).toBe(true);
          if (!call.dryRun) dispatches += 1;
          return Promise.resolve({
            version: 1 as const,
            operationId: OperationIdSchema.parse(call.operationId),
            outcome: 'success' as const,
            value: {},
          });
        },
      }),
    });
    expect(result.exitCode).toBe(0);
    expect(request).toMatchObject({ arguments: input, dryRun: true });
    expect(dispatches).toBe(0);
  });
});
