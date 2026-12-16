import { describe, expect, it } from 'vitest';
import { runCli } from '../../src/cli/command.js';
import { ACTIVITY_LINK_ROUTES } from '../../src/cli/route-families/activity-links.js';
import { errorResult, ERROR_CODES, OperationIdSchema } from '../../src/contracts/index.js';
import { executorError } from '../../src/executor/index.js';
import { composeOperationRegistry } from '../../src/operations/index.js';
import { generatedRegistry } from '../../src/registry/index.js';
import { validateJsonValue } from '../../src/registry/validator.js';
import { routeCoverage } from '../../src/cli/route-coverage.js';

const registry = composeOperationRegistry(generatedRegistry);

function inputFor(group: string, action: string): Record<string, unknown> {
  if (group === 'events') return action === 'get' ? { id: 'event-123' } : {};
  if (group === 'contact-chats')
    return action === 'link'
      ? { body: [{ contact_id: 123, chat_id: '12345678-1234-1234-1234-123456789abc' }] }
      : {};
  const input: Record<string, unknown> = { entity_type: 'leads' };
  if (action.endsWith('-for-entity')) input['entity_id'] = 123;
  if (group === 'notes') {
    if (['get', 'update', 'pin', 'unpin'].includes(action)) input['id'] = 456;
    if (['get-for-entity', 'update-for-entity'].includes(action)) input['note_id'] = 456;
    if (action.startsWith('create'))
      input['body'] = [
        {
          ...(action === 'create' ? { entity_id: 123 } : {}),
          note_type: 'common',
          params: { text: 'Synthetic note' },
        },
      ];
    if (action.startsWith('update-batch')) input['body'] = [{ id: 456 }];
    if (action === 'update' || action === 'update-for-entity')
      input['body'] = { note_type: 'common', params: { text: 'Synthetic note' } };
  } else {
    if (action === 'list') input['filter'] = { entity_id: [123] };
    if (action.startsWith('link') || action.startsWith('unlink'))
      input['body'] = [
        {
          ...(action.endsWith('-for-entity') ? {} : { entity_id: 123 }),
          to_entity_id: 456,
          to_entity_type: 'contacts',
        },
      ];
  }
  return input;
}

describe('notes, events and links routes', () => {
  it('discovers notes operations alongside the existing add shortcut', () => {
    const help = JSON.parse(runCli(['notes', '--help', '--json']).stdout ?? '') as {
      commands: { name: string }[];
    };
    expect(help.commands.map(({ name }) => name)).toEqual(expect.arrayContaining(['add', 'list']));
  });

  it('covers and invokes each operation with complete synthetic arguments exactly like canonical calls', async () => {
    const coverage = routeCoverage(registry);
    expect(ACTIVITY_LINK_ROUTES).toHaveLength(23);
    for (const [group, action, id] of ACTIVITY_LINK_ROUTES) {
      const input = inputFor(group, action);
      expect(
        validateJsonValue(input, registry.operations[id]!.request.inputSchema),
        `${group} ${action}`,
      ).toMatchObject({ success: true });
      expect(coverage.covered, id).toContain(id);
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
      const preferred = await runCli([group, action, '--input', 'synthetic.json', '--confirm'], {
        executor,
        readFile,
      });
      expect(preferred, `${group} ${action}`).toEqual(canonical);
      expect(preferred.exitCode, `${group} ${action}`).toBe(0);
      expect(calls[1], `${group} ${action}`).toEqual(calls[0]);
      expect(calls[1]).toMatchObject({
        operationId: id,
        arguments: input,
        confirmationProvided: true,
      });
      const help = JSON.parse(runCli([group, action, '--help', '--json']).stdout ?? '') as {
        inputSources: string[];
        effects: { type: string; confirmationRequired: boolean }[];
      };
      expect(help.inputSources).toContain('--input');
      const isWrite = registry.operations[id]!.metadata.method !== 'GET';
      expect(help.effects[0]).toMatchObject({
        type: isWrite ? 'write' : 'read',
        confirmationRequired: isWrite,
      });
    }
  });

  it('passes validation, dry-run and confirmation policy through without a write', async () => {
    const id = ACTIVITY_LINK_ROUTES.find(
      ([group, action]) => group === 'notes' && action === 'create-for-entity',
    )![2];
    let writes = 0;
    const executor = {
      execute: (value: unknown) => {
        const request = value as {
          arguments: unknown;
          dryRun: boolean;
          confirmationProvided: boolean;
        };
        if (
          !validateJsonValue(request.arguments, registry.operations[id]!.request.inputSchema)
            .success ||
          (!request.dryRun && !request.confirmationProvided)
        )
          return Promise.resolve(
            errorResult(id, executorError(ERROR_CODES.POLICY_DENIED, 'never')),
          );
        if (!request.dryRun) writes++;
        return Promise.resolve({
          version: 1 as const,
          operationId: OperationIdSchema.parse(id),
          outcome: 'success' as const,
        });
      },
    };
    const readFile = () => Promise.resolve(JSON.stringify(inputFor('notes', 'create-for-entity')));
    const base = ['notes', 'create-for-entity', '--input', 'synthetic.json'];
    expect((await runCli([...base, '--dry-run'], { executor, readFile })).exitCode).toBe(0);
    expect((await runCli(base, { executor, readFile })).exitCode).toBe(1);
    const missingParent = () =>
      Promise.resolve(
        JSON.stringify({
          entity_type: 'leads',
          body: [{ note_type: 'common', params: { text: 'Example' } }],
        }),
      );
    expect(
      (await runCli([...base, '--confirm'], { executor, readFile: missingParent })).exitCode,
    ).toBe(1);
    expect(writes).toBe(0);
    expect((await runCli([...base, '--confirm'], { executor, readFile })).exitCode).toBe(0);
    expect(writes).toBe(1);
  });

  it('exposes distinct route descriptions and completion actions', () => {
    for (const [group, action] of ACTIVITY_LINK_ROUTES) {
      expect(runCli([group, '--help']).stdout).toContain(action);
      const help = runCli([group, action, '--help']).stdout ?? '';
      expect(help).toContain('--input');
      for (const shell of ['bash', 'zsh', 'fish'])
        expect(runCli(['completion', shell]).stdout).toContain(action);
    }
    expect(runCli(['notes', 'list-for-entity', '--help']).stdout).toContain('one entity');
    expect(runCli(['notes', 'list', '--help']).stdout).toContain('entity type');
  });
});
