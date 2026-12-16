import { describe, expect, it } from 'vitest';
import { runCli } from '../../src/cli/command.js';
import { LEAD_ALIASES } from '../../src/cli/catalog.js';
import { validateJsonValue } from '../../src/registry/validator.js';
import { OperationIdSchema } from '../../src/contracts/index.js';

describe('compact schema views', () => {
  it('shows required inputs for a lead update without the full description', () => {
    const result = runCli(['schema', 'leads.update', '--required']);
    expect(result.exitCode).toBe(0);
    expect(JSON.stringify(JSON.parse(result.stdout ?? ''))).toContain('id');
  });

  it('selects the input-only view and rejects conflicting views', () => {
    const result = runCli(['schema', 'leads.get', '--input-only']);
    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout ?? '')).toMatchObject({ type: 'object', required: ['id'] });
    expect(runCli(['schema', 'leads.get', '--required', '--example']).exitCode).toBe(2);
  });

  it('publishes a compact, schema-valid update example while the full view is oversized', async () => {
    const full = runCli(['schema', 'leads.update']);
    expect(full.exitCode).toBe(4);
    expect(full.stdout).toBeUndefined();
    const example = runCli(['schema', 'leads.update', '--example']);
    expect(example.exitCode).toBe(0);
    expect(JSON.parse(example.stdout ?? '')).toEqual({ id: 12345, body: { name: 'Example lead' } });
    let request: unknown;
    let dispatches = 0;
    const result = await runCli(['call', 'leads.update', '--stdin', '--dry-run'], {
      stdin: (async function* () {
        await Promise.resolve();
        yield example.stdout!;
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
    expect(request).toMatchObject({
      arguments: { id: 12345, body: { name: 'Example lead' } },
      dryRun: true,
    });
    expect(dispatches).toBe(0);
  });

  it.each(LEAD_ALIASES)(
    'publishes a validated example for %s through every schema route',
    (alias) => {
      const example = runCli(['schema', alias, '--example']);
      expect(example.exitCode).toBe(0);
      for (const prefix of [
        ['operations', 'schema'],
        ['operations', 'describe'],
      ]) {
        expect(runCli([...prefix, alias, '--example'])).toEqual(example);
      }
    },
  );

  it('explains when no reviewed example is available', () => {
    const id = '["amocrm","crm","POST","/api/v4/tasks"]';
    const result = runCli(['schema', id, '--example']);
    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain('No validated example');
  });

  it.each(['contacts.get', 'users.get', 'statuses.get', 'fields.get'])(
    'provides a validated simple read example for %s',
    (alias) => {
      const result = runCli(['schema', alias, '--example']);
      expect(result.exitCode).toBe(0);
      expect(JSON.parse(result.stdout!)).toHaveProperty('id');
    },
  );
});
