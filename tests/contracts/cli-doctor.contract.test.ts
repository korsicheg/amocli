import { describe, expect, it, vi } from 'vitest';
import { runCli } from '../../src/cli/command.js';
import { successResult } from '../../src/contracts/index.js';

const environment = {
  AMOCRM_ACCOUNT_ID: '123',
  AMOCRM_SUBDOMAIN: 'example',
  AMOCRM_TOKEN: 'secret-token',
};
const operationId = '["amocrm","crm","GET","/api/v4/account"]';

describe('doctor', () => {
  it('checks locally by default without constructing a runtime', async () => {
    const runtimeFactory = vi.fn(() => {
      throw new Error('must not start');
    });
    const result = await runCli(['doctor'], { environment, runtimeFactory });
    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout!)).toMatchObject({
      mode: 'offline',
      checks: [
        { name: 'account_configuration', status: 'ok' },
        { name: 'mcp_http', status: 'skipped' },
        { name: 'account_live', status: 'skipped' },
      ],
    });
    expect(result.stdout).not.toContain('secret-token');
    expect(runtimeFactory).not.toHaveBeenCalled();
  });

  it('reports safe actionable failures including configured MCP settings', async () => {
    const result = await runCli(['doctor', '--json'], {
      environment: { AMOCRM_MCP_HTTP_HOST: 'bad-host-secret' },
    });
    expect(result.exitCode).not.toBe(0);
    expect((JSON.parse(result.stdout!) as { checks: unknown }).checks).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: 'account_configuration', status: 'failed' }),
        expect.objectContaining({ name: 'mcp_http', status: 'failed' }),
      ]),
    );
    expect(result.stdout).not.toContain('bad-host-secret');
  });

  it('validates MCP token file and does not expose its path or contents', async () => {
    const result = await runCli(['doctor'], {
      environment: { ...environment, AMOCRM_MCP_HTTP_TOKEN_FILE: '/missing/private-token-file' },
    });
    expect(result.exitCode).toBe(1);
    const data = JSON.parse(result.stdout!) as { checks: { name: string; status: string }[] };
    expect(data.checks.find((check) => check.name === 'mcp_http')?.status).toBe('failed');
    expect(result.stdout).not.toContain('/missing/private-token-file');
  });

  it('does not preflight injected executors even when default preflight is requested', async () => {
    const execute = vi.fn(() => Promise.resolve(successResult(operationId, { id: 123 })));
    const result = await runCli(['account', 'get'], {
      environment: {},
      validateDefaultRuntime: true,
      executor: { execute },
    });
    expect(result.exitCode).toBe(0);
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it.each([
    [123, 0],
    [456, 1],
    [null, 1],
  ])('live reads only the account and checks its ID (%s)', async (id, exitCode) => {
    const execute = vi.fn((request: unknown) => {
      void request;
      return Promise.resolve(successResult(operationId, { id, name: 'private-crm-details' }));
    });
    const result = await runCli(['doctor', '--live'], { environment, executor: { execute } });
    expect(result.exitCode).toBe(exitCode);
    expect(execute).toHaveBeenCalledTimes(1);
    expect(execute.mock.calls[0]?.[0]).toMatchObject({ operationId, arguments: {}, dryRun: false });
    expect(result.stdout).not.toContain('private-crm-details');
  });

  it('exposes help and completions', () => {
    expect(runCli(['--help']).stdout).toContain('doctor');
    expect(runCli(['doctor', '--help']).stdout).toContain('--live');
    const help = JSON.parse(runCli(['doctor', '--help', '--json']).stdout!) as {
      effects: unknown[];
    };
    expect(help.effects).toContainEqual({
      type: 'read',
      when: '--live',
      confirmationRequired: false,
    });
    for (const shell of ['bash', 'zsh', 'fish'])
      expect(runCli(['completion', shell]).stdout).toContain('--live');
  });

  it('checks default config before constructing the runtime, including dry runs', async () => {
    const runtimeFactory = vi.fn(() => ({
      execute: () => Promise.resolve(successResult(operationId, { id: 123 })),
    }));
    const options = { environment: {}, runtimeFactory, validateDefaultRuntime: true };
    const bad = await runCli(['account', 'get'], options);
    expect(bad.exitCode).toBe(3);
    expect(bad.stderr).toMatch(/account/i);
    expect(runtimeFactory).not.toHaveBeenCalled();
    const dry = await runCli(['account', 'get', '--dry-run', '--json'], options);
    expect(dry.exitCode).toBe(3);
    expect((JSON.parse(dry.stderr!) as { code: string }).code).toBe('CONFIGURATION_ERROR');
    expect(runtimeFactory).not.toHaveBeenCalled();
    await runCli(['account', 'get', '--dry-run'], {
      ...options,
      environment: {
        AMOCRM_ACCOUNT_ID: '123',
        AMOCRM_SUBDOMAIN: 'example',
        AMOCRM_TOKEN_FILE: '/missing/token',
      },
    });
    expect(runtimeFactory).toHaveBeenCalledTimes(1);
  });
  it.each([
    ['leads', 'show', '123'],
    ['leads', 'move', '123', '--status', '456', '--preview'],
  ])('preflights composite and preview reads', async (...args) => {
    const runtimeFactory = vi.fn(() => {
      throw new Error('must not start');
    });
    const result = await runCli([...args, '--json'], {
      environment: {},
      runtimeFactory,
      validateDefaultRuntime: true,
    });
    expect(result.exitCode).toBe(3);
    expect((JSON.parse(result.stderr!) as { code: string }).code).toBe('CONFIGURATION_ERROR');
    expect(runtimeFactory).not.toHaveBeenCalled();
  });
});
