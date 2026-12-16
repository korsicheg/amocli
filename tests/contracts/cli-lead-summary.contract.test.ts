import { describe, expect, it } from 'vitest';
import { runCli } from '../../src/cli/command.js';
import { OperationIdSchema, errorResult, ERROR_CODES } from '../../src/contracts/index.js';
import { executorError } from '../../src/executor/index.js';

describe('lead related reads', () => {
  it('requests contacts and reports a missing contacts collection as an error', async () => {
    let args: unknown;
    const executor = {
      execute: (request: unknown) => {
        const call = request as { operationId: string; arguments: unknown };
        args = call.arguments;
        return Promise.resolve({
          version: 1 as const,
          operationId: OperationIdSchema.parse(call.operationId),
          outcome: 'success' as const,
          value: { id: 12 },
        });
      },
    };
    const result = await runCli(['leads', 'contacts', '12'], { executor });
    expect(args).toMatchObject({ id: 12, with: 'contacts' });
    expect(result.exitCode).toBe(1);
    expect(
      (JSON.parse(result.stdout!) as { sections: { contacts: { outcome: string } } }).sections
        .contacts.outcome,
    ).toBe('error');
  });
  it('selects the lead, its embedded contacts and a bounded task page', async () => {
    const calls: { operationId: string; arguments: unknown }[] = [];
    const runtimeFactory = () => ({
      execute: (request: unknown) => {
        const call = request as { operationId: string; arguments: unknown };
        calls.push(call);
        const value = call.operationId.includes('/notes')
          ? { _embedded: { notes: [] } }
          : call.operationId.includes('/tasks')
            ? { _embedded: { tasks: [{ id: 8 }] } }
            : { id: 12, _embedded: { contacts: [{ id: 7 }] } };
        return Promise.resolve({
          version: 1 as const,
          operationId: OperationIdSchema.parse(call.operationId),
          outcome: 'success' as const,
          value,
        });
      },
    });
    const result = await runCli(['leads', 'show', '12'], { runtimeFactory });
    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout!)).toMatchObject({
      outcome: 'success',
      sections: {
        contacts: { outcome: 'success', value: [{ id: 7 }] },
        tasks: { outcome: 'success', value: [{ id: 8 }] },
      },
    });
    expect(calls).toHaveLength(3);
    expect(calls[0]).toMatchObject({ arguments: { id: 12, with: 'contacts' } });
    expect(calls[1]).toMatchObject({
      arguments: { filter: { entity_type: 'leads', entity_id: 12 }, page: 1, limit: 32 },
    });
    expect(calls[2]).toMatchObject({
      arguments: { entity_type: 'leads', entity_id: 12, page: 1, limit: 32 },
    });
  });

  it('retains the lead and contacts when the task read fails', async () => {
    const runtimeFactory = () => ({
      execute: (request: unknown) => {
        const id = OperationIdSchema.parse((request as { operationId: string }).operationId);
        return Promise.resolve(
          id.includes('/tasks')
            ? errorResult(id, executorError(ERROR_CODES.UPSTREAM_FAILURE, 'never'))
            : {
                version: 1 as const,
                operationId: id,
                outcome: 'success' as const,
                value: { id: 12, _embedded: { contacts: [] } },
              },
        );
      },
    });
    const result = await runCli(['leads', 'show', '12'], { runtimeFactory });
    expect(result.exitCode).toBe(1);
    expect(JSON.parse(result.stdout!)).toMatchObject({
      outcome: 'partial',
      sections: { contacts: { outcome: 'success', value: [] }, tasks: { outcome: 'error' } },
    });
  });

  it('stops after a failed lead read and rejects invalid IDs without dispatch', async () => {
    let count = 0;
    const runtimeFactory = () => ({
      execute: (request: unknown) => {
        count++;
        return Promise.resolve(
          errorResult(
            OperationIdSchema.parse((request as { operationId: string }).operationId),
            executorError(ERROR_CODES.UPSTREAM_FAILURE, 'never'),
          ),
        );
      },
    });
    expect((await runCli(['leads', 'show', '12'], { runtimeFactory })).exitCode).toBe(1);
    expect(count).toBe(1);
    expect((await runCli(['leads', 'contacts', '0'], { runtimeFactory })).exitCode).toBe(2);
    expect(count).toBe(1);
  });

  it('selects only the requested sections and flags a full task page', async () => {
    const calls: string[] = [];
    const runtimeFactory = () => ({
      execute: (request: unknown) => {
        const id = OperationIdSchema.parse((request as { operationId: string }).operationId);
        calls.push(id);
        return Promise.resolve({
          version: 1 as const,
          operationId: id,
          outcome: 'success' as const,
          value: id.includes('/tasks')
            ? { _embedded: { tasks: Array.from({ length: 32 }, (_, i) => ({ id: i + 1 })) } }
            : { id: 12, _embedded: { contacts: [] } },
        });
      },
    });
    const contacts = await runCli(['leads', 'contacts', '12'], { runtimeFactory });
    expect(calls).toHaveLength(1);
    expect((JSON.parse(contacts.stdout!) as { sections: unknown }).sections).toEqual({
      contacts: { outcome: 'success', value: [], incomplete: false },
    });
    calls.length = 0;
    const tasks = await runCli(['leads', 'tasks', '12'], { runtimeFactory });
    expect(calls).toHaveLength(2);
    expect(
      (JSON.parse(tasks.stdout!) as { sections: { tasks: { incomplete: boolean } } }).sections.tasks
        .incomplete,
    ).toBe(true);
  });

  it('documents and completes related reads offline', () => {
    for (const action of ['show', 'contacts', 'tasks']) {
      expect(runCli(['leads', action, '--help']).stdout).toContain('32');
      for (const shell of ['bash', 'zsh', 'fish'])
        expect(runCli(['completion', shell]).stdout).toContain(action);
    }
  });
});
