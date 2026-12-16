import { describe, expect, it } from 'vitest';
import { runCli } from '../../src/cli/command.js';
import { errorResult, ERROR_CODES, OperationIdSchema } from '../../src/contracts/index.js';
import { executorError } from '../../src/executor/index.js';
import { composeOperationRegistry } from '../../src/operations/index.js';
import { generatedRegistry } from '../../src/registry/index.js';
import { validateJsonValue } from '../../src/registry/validator.js';

const uuid = '550e8400-e29b-41d4-a716-446655440000';
const cases = [
  ['files', 'list', 'files', 'GET', '/v1.0/files', { page: 2, filter: { uuid } }],
  ['files', 'get', 'files', 'GET', '/v1.0/files/{uuid}', { uuid }],
  [
    'files',
    'create-session',
    'files',
    'POST',
    '/v1.0/sessions',
    { source_path: '/synthetic/example.txt' },
  ],
  [
    'files',
    'update',
    'files',
    'PATCH',
    '/v1.0/files/{uuid}',
    { uuid, body: { name: 'example.txt' } },
  ],
  ['files', 'delete', 'files', 'DELETE', '/v1.0/files', { body: [{ uuid }] }],
  [
    'entity-files',
    'list',
    'crm',
    'GET',
    '/api/v4/{entity_type}/{entity_id}/files',
    { entity_type: 'leads', entity_id: 123 },
  ],
  [
    'entity-files',
    'link',
    'crm',
    'PUT',
    '/api/v4/{entity_type}/{entity_id}/files',
    { entity_type: 'contacts', entity_id: 456, body: [{ file_uuid: uuid }] },
  ],
  [
    'entity-files',
    'unlink',
    'crm',
    'DELETE',
    '/api/v4/{entity_type}/{entity_id}/files',
    { entity_type: 'companies', entity_id: 789, body: [{ file_uuid: uuid }] },
  ],
] as const;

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
    for (const [group, action, service, method, path, input] of cases) {
      const id = JSON.stringify(['amocrm', service, method, path]);
      expect(
        validateJsonValue(input, registry.operations[id]!.request.inputSchema).success,
        id,
      ).toBe(true);
      const stdin = async function* () {
        await Promise.resolve();
        yield JSON.stringify(input);
      };
      const policy = method === 'GET' ? [] : ['--confirm'];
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
        type: method === 'GET' ? 'read' : 'write',
        confirmationRequired: method !== 'GET',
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
    for (const [group, action, , , , input] of cases.filter((item) => item[3] !== 'GET')) {
      const readFile = () => Promise.resolve(JSON.stringify(input));
      const args = [group, action, '--input', 'args.json'];
      expect((await runCli(args, { executor, readFile })).exitCode).toBe(1);
      expect((await runCli([...args, '--dry-run'], { executor, readFile })).exitCode).toBe(0);
    }
    expect(dispatches).toBe(0);
  });
});
