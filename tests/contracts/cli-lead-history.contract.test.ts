import { describe, expect, it } from 'vitest';
import { runCli } from '../../src/cli/command.js';
import { OperationIdSchema, errorResult, ERROR_CODES } from '../../src/contracts/index.js';
import { executorError } from '../../src/executor/index.js';

describe('lead history', () => {
  it.each([
    { _embedded: { events: [{ id: 'a', entity_id: '12', entity_type: 'lead' }] } },
    { _embedded: { events: [{ id: 'a', entity_id: 12, entity_type: null }] } },
    { _embedded: { events: [] }, _links: null },
    {
      _embedded: {
        events: [{ id: 'a', entity_id: 12, entity_type: 'lead', created_at: 'yesterday' }],
      },
    },
  ])('reports malformed consumed event fields or links', async (value) => {
    const executor = {
      execute: (request: unknown) => {
        const id = OperationIdSchema.parse((request as { operationId: string }).operationId);
        return Promise.resolve({
          version: 1 as const,
          operationId: id,
          outcome: 'success' as const,
          value: id.includes('/events')
            ? value
            : id.includes('/notes')
              ? { _embedded: { notes: [] } }
              : { id: 12 },
        });
      },
    };
    const result = await runCli(['leads', 'timeline', '12'], { executor });
    expect(result.exitCode).toBe(1);
    expect(JSON.parse(result.stdout!)).toMatchObject({
      sections: { events: { outcome: 'error' } },
    });
  });
  it('reads an empty bounded notes page for the selected lead', async () => {
    const calls: { operationId: string; arguments: unknown }[] = [];
    const runtimeFactory = () => ({
      execute: (request: unknown) => {
        const call = request as { operationId: string; arguments: unknown };
        calls.push(call);
        return Promise.resolve({
          version: 1 as const,
          operationId: OperationIdSchema.parse(call.operationId),
          outcome: 'success' as const,
          value: call.operationId.includes('/notes') ? { _embedded: { notes: [] } } : { id: 12 },
        });
      },
    });
    const result = await runCli(['leads', 'notes', '12'], { runtimeFactory });
    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout!)).toMatchObject({
      outcome: 'success',
      sections: { notes: { outcome: 'success', value: [] } },
    });
    expect(calls.some((call) => call.operationId.includes('/notes'))).toBe(true);
  });

  it('orders scoped events and notes and bounds both sources', async () => {
    const calls: { operationId: string; arguments: unknown }[] = [];
    const runtimeFactory = () => ({
      execute: (request: unknown) => {
        const call = request as { operationId: string; arguments: unknown };
        calls.push(call);
        const value = call.operationId.includes('/notes')
          ? {
              _embedded: {
                notes: [
                  { id: 2, entity_id: 12, created_at: 20 },
                  { id: 3, entity_id: 99, created_at: 99 },
                  { id: 4, entity_id: 12 },
                ],
              },
            }
          : call.operationId.includes('/events')
            ? {
                _embedded: {
                  events: [
                    { id: 'a', entity_id: 12, entity_type: 'lead', created_at: 30 },
                    { id: 'b', entity_id: 13, entity_type: 'lead', created_at: 40 },
                  ],
                },
              }
            : { id: 12 };
        return Promise.resolve({
          version: 1 as const,
          operationId: OperationIdSchema.parse(call.operationId),
          outcome: 'success' as const,
          value,
        });
      },
    });
    const result = await runCli(['leads', 'timeline', '12'], { runtimeFactory });
    expect(result.exitCode).toBe(0);
    const output = JSON.parse(result.stdout!) as {
      sections: { timeline: { value: { value: { id: unknown } }[] } };
    };
    expect(
      output.sections.timeline.value.map((entry: { value: { id: unknown } }) => entry.value.id),
    ).toEqual(['a', 2, 4]);
    expect(calls[1]!.arguments).toEqual({
      entity_type: 'leads',
      entity_id: 12,
      page: 1,
      limit: 32,
    });
    expect(calls[2]!.arguments).toEqual({
      filter: { entity: 'lead', entity_id: 12 },
      page: 1,
      limit: 32,
    });
  });

  it('retains successful notes when events fail', async () => {
    const runtimeFactory = () => ({
      execute: (request: unknown) => {
        const id = OperationIdSchema.parse((request as { operationId: string }).operationId);
        return Promise.resolve(
          id.includes('/events')
            ? errorResult(id, executorError(ERROR_CODES.UPSTREAM_FAILURE, 'never'))
            : {
                version: 1 as const,
                operationId: id,
                outcome: 'success' as const,
                value: id.includes('/notes')
                  ? { _embedded: { notes: [{ id: 1, entity_id: 12 }] } }
                  : { id: 12 },
              },
        );
      },
    });
    const result = await runCli(['leads', 'timeline', '12'], { runtimeFactory });
    expect(result.exitCode).toBe(1);
    expect(JSON.parse(result.stdout!)).toMatchObject({
      outcome: 'partial',
      sections: {
        events: { outcome: 'error' },
        notes: { outcome: 'success', value: [{ id: 1 }] },
        timeline: { value: [{ value: { id: 1 } }] },
      },
    });
  });

  it('documents and completes history commands offline', () => {
    for (const action of ['notes', 'timeline']) {
      expect(runCli(['leads', action, '--help']).stdout).toContain('32');
      for (const shell of ['bash', 'zsh', 'fish'])
        expect(runCli(['completion', shell]).stdout).toContain(action);
    }
  });

  it('marks a full notes page incomplete in show and preserves other sections on notes failure', async () => {
    let fail = false;
    const runtimeFactory = () => ({
      execute: (request: unknown) => {
        const id = OperationIdSchema.parse((request as { operationId: string }).operationId);
        if (id.includes('/notes') && fail)
          return Promise.resolve(
            errorResult(id, executorError(ERROR_CODES.UPSTREAM_FAILURE, 'never')),
          );
        return Promise.resolve({
          version: 1 as const,
          operationId: id,
          outcome: 'success' as const,
          value: id.includes('/notes')
            ? {
                _embedded: {
                  notes: Array.from({ length: 32 }, (_, i) => ({ id: i + 1, entity_id: 12 })),
                },
              }
            : id.includes('/tasks')
              ? { _embedded: { tasks: [] } }
              : { id: 12, _embedded: { contacts: [] } },
        });
      },
    });
    const full = await runCli(['leads', 'show', '12'], { runtimeFactory });
    expect(
      (JSON.parse(full.stdout!) as { sections: { notes: { incomplete: boolean } } }).sections.notes
        .incomplete,
    ).toBe(true);
    fail = true;
    const partial = await runCli(['leads', 'show', '12'], { runtimeFactory });
    expect(partial.exitCode).toBe(1);
    expect(JSON.parse(partial.stdout!)).toMatchObject({
      outcome: 'partial',
      sections: {
        notes: { outcome: 'error' },
        tasks: { outcome: 'success' },
        contacts: { outcome: 'success' },
      },
    });
  });
});
