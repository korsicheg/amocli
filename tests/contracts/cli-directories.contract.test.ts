import { describe, expect, it } from 'vitest';
import { runCli } from '../../src/cli/command.js';
import { OperationIdSchema } from '../../src/contracts/index.js';

describe('account directories', () => {
  it('gets account details using the canonical operation', async () => {
    const calls: unknown[] = [];
    const id = '["amocrm","crm","GET","/api/v4/account"]';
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
    const result = await runCli(['account', 'get'], { executor });
    expect(result.exitCode).toBe(0);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ operationId: id, arguments: {} });
  });

  it.each([
    [['users', 'list'], '/api/v4/users', {}],
    [['users', 'get', '12'], '/api/v4/users/{id}', { id: 12 }],
    [['pipelines', 'list'], '/api/v4/leads/pipelines', {}],
    [['pipelines', 'get', '12'], '/api/v4/leads/pipelines/{id}', { id: 12 }],
    [
      ['statuses', 'list', '12'],
      '/api/v4/leads/pipelines/{pipeline_id}/statuses',
      { pipeline_id: 12 },
    ],
    [
      ['statuses', 'get', '12', '34'],
      '/api/v4/leads/pipelines/{pipeline_id}/statuses/{id}',
      { pipeline_id: 12, id: 34 },
    ],
    [['fields', 'list', 'leads'], '/api/v4/{entity_type}/custom_fields', { entity_type: 'leads' }],
    [
      ['fields', 'get', 'contacts', '34'],
      '/api/v4/{entity_type}/custom_fields/{id}',
      { entity_type: 'contacts', id: 34 },
    ],
  ])('routes %j with typed selectors', async (args, path, expected) => {
    const calls: unknown[] = [];
    const id = JSON.stringify(['amocrm', 'crm', 'GET', path]);
    const result = await runCli(args, {
      executor: {
        execute: (request: unknown) => {
          calls.push(request);
          return Promise.resolve({
            version: 1 as const,
            operationId: OperationIdSchema.parse(id),
            outcome: 'success' as const,
            value: { _embedded: {} },
          });
        },
      },
    });
    expect(result.exitCode).toBe(0);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ operationId: id, arguments: expected });
  });

  it.each([
    ['statuses', 'list'],
    ['statuses', 'list', '0'],
    ['statuses', 'get', '1'],
    ['fields', 'list'],
    ['fields', 'list', 'tasks'],
    ['fields', 'get', 'leads'],
    ['users', 'get', '9007199254740992'],
  ])('rejects invalid selectors before dispatch: %j', async (...args) => {
    let called = false;
    const result = await runCli(args, {
      runtimeFactory: () => {
        called = true;
        throw Error();
      },
    });
    expect(result.exitCode).toBe(2);
    expect(called).toBe(false);
  });

  it('documents selectors and offers directory completion offline', () => {
    expect(runCli(['users', 'list', '--help']).stdout).toContain('--limit');
    expect(runCli(['fields', 'list', '--help']).stdout).toContain('--page');
    expect(runCli(['statuses', 'list', '--help']).stdout).toContain('<pipeline_id>');
    expect(runCli(['fields', 'get', '--help']).stdout).toContain('<entity_type>');
    expect(runCli(['fields', 'get', '--help']).stdout).toContain('<id>');
    expect(runCli(['--help']).stdout).toContain('statuses');
    for (const shell of ['bash', 'zsh', 'fish']) {
      const completion = runCli(['completion', shell]).stdout!;
      expect(completion).toContain('statuses');
      expect(completion).toContain('fields.list');
      expect(completion).toContain('--pipeline-id');
    }
  });

  it('accepts supported pagination and shows help despite supplied selectors', async () => {
    const calls: unknown[] = [];
    const id = '["amocrm","crm","GET","/api/v4/{entity_type}/custom_fields"]';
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
    expect(
      (await runCli(['fields', 'list', 'leads', '--limit', '25', '--page', '2'], { executor }))
        .exitCode,
    ).toBe(0);
    expect(calls[0]).toMatchObject({ arguments: { entity_type: 'leads', limit: 25, page: 2 } });
    expect(runCli(['statuses', 'list', '--pipeline-id', '12', '--help']).exitCode).toBe(0);
    expect(
      (await runCli(['fields', 'list', 'leads', '--limit', '251'], { executor })).exitCode,
    ).toBe(2);
    expect(calls).toHaveLength(1);
  });
});
