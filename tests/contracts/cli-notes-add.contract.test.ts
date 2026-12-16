import { describe, expect, it } from 'vitest';
import { runCli } from '../../src/cli/command.js';
import { errorResult, ERROR_CODES, OperationIdSchema } from '../../src/contracts/index.js';
import { executorError } from '../../src/executor/index.js';
import { entityNotesByParentCreateId } from '../../src/operations/activity/notes/by-parent/index.js';

describe('notes add', () => {
  it('matches a canonical call and preserves Unicode and multiline text', async () => {
    const calls: unknown[] = [];
    const executor = {
      execute: (request: unknown) => {
        calls.push(request);
        return Promise.resolve({
          version: 1 as const,
          operationId: OperationIdSchema.parse(entityNotesByParentCreateId),
          outcome: 'success' as const,
          value: {},
        });
      },
    };
    const text = 'Встреча\nПривет 🌍';
    const input = JSON.stringify({
      entity_type: 'leads',
      entity_id: 42,
      body: [{ note_type: 'common', params: { text } }],
    });
    const stdin = async function* () {
      yield await Promise.resolve(input);
    };
    const canonical = await runCli(['call', entityNotesByParentCreateId, '--stdin', '--confirm'], {
      executor,
      stdin: stdin(),
    });
    const actual = await runCli(['notes', 'add', '--lead', '42', '--text', text, '--confirm'], {
      executor,
    });
    expect(actual).toEqual(canonical);
    expect(calls[1]).toEqual(calls[0]);
    expect(calls[0]).toMatchObject({
      arguments: {
        entity_type: 'leads',
        entity_id: 42,
        body: [{ note_type: 'common', params: { text } }],
      },
      confirmationProvided: true,
    });
  });

  it('leaves confirmation and dry-run enforcement to the executor', async () => {
    let writes = 0;
    const executor = {
      execute: (value: unknown) => {
        const request = value as { dryRun: boolean; confirmationProvided?: boolean };
        if (!request.dryRun && !request.confirmationProvided)
          return Promise.resolve(
            errorResult(
              entityNotesByParentCreateId,
              executorError(ERROR_CODES.POLICY_DENIED, 'never'),
            ),
          );
        if (!request.dryRun) writes++;
        return Promise.resolve({
          version: 1 as const,
          operationId: OperationIdSchema.parse(entityNotesByParentCreateId),
          outcome: 'success' as const,
          value: {},
        });
      },
    };
    const base = ['notes', 'add', '--lead', '1', '--text', 'hello'];
    expect((await runCli([...base, '--dry-run'], { executor })).exitCode).toBe(0);
    expect((await runCli(base, { executor })).exitCode).toBe(1);
    expect(writes).toBe(0);
    expect((await runCli([...base, '--confirm'], { executor })).exitCode).toBe(0);
    expect(writes).toBe(1);
  });

  it.each([
    ['--lead', '0', '--text', 'secret'],
    ['--lead', '9007199254740992', '--text', 'secret'],
    ['--text', 'secret'],
    ['--lead', '1'],
    ['--lead', '1', '--text', ''],
    ['--lead', '1', '--text', 'secret', '--text', 'secret'],
  ])('rejects invalid arguments without dispatch or revealing note text', async (...args) => {
    let called = false;
    const result = await runCli(['notes', 'add', ...args], {
      runtimeFactory: () => {
        called = true;
        throw Error();
      },
    });
    expect(result.exitCode).toBe(2);
    expect(result.stderr).not.toContain('secret');
    expect(called).toBe(false);
  });

  it('documents and completes the workflow offline', () => {
    const help = runCli(['notes', 'add', '--lead', '1', '--text', 'hello', '--help']);
    expect(help.exitCode).toBe(0);
    for (const word of ['--lead', '--text', '--dry-run', '--confirm'])
      expect(help.stdout).toContain(word);
    expect(runCli(['notes', '--help']).stdout).toContain('add');
    for (const shell of ['bash', 'zsh', 'fish']) {
      const completion = runCli(['completion', shell]).stdout!;
      for (const word of ['notes', 'add', '--lead', '--text']) expect(completion).toContain(word);
    }
  });
});
