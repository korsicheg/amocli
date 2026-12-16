import { describe, expect, it } from 'vitest';
import { runCli } from '../../src/cli/command.js';
import { errorResult } from '../../src/contracts/index.js';
import { executorError } from '../../src/executor/index.js';

describe('JSON parse diagnostics', () => {
  it('suggests a unique command typo without dispatch', async () => {
    let calls = 0;
    const result = await runCli(['leadss', '--json'], {
      runtimeFactory: () => {
        calls += 1;
        throw new Error('unexpected');
      },
    });
    expect(result.exitCode).toBe(2);
    expect(result.stdout).toBeUndefined();
    expect(JSON.parse(result.stderr!)).toMatchObject({
      code: 'UNKNOWN_COMMAND',
      suggestion: 'leads',
    });
    expect(calls).toBe(0);
    const legacy = runCli(['operatons', '--json']);
    expect(JSON.parse(legacy.stderr!)).not.toHaveProperty('suggestion', 'operations');
  });

  it('identifies an invalid option value without revealing it', async () => {
    const result = await runCli(['call', 'leads.get', '--confirm=token-secret', '--json'], {});
    expect(result.exitCode).toBe(2);
    expect(result.stdout).toBeUndefined();
    expect(result.stderr).not.toContain('token-secret');
    expect(JSON.parse(result.stderr!)).toMatchObject({
      code: 'INVALID_OPTION_VALUE',
      field: '--confirm',
    });
  });

  it('omits ambiguous suggestions and never echoes untrusted input', async () => {
    const ambiguous = await runCli(['operations', 's', '--json'], {});
    expect(JSON.parse(ambiguous.stderr!)).not.toHaveProperty('suggestion');
    const secret = 'password=synthetic-secret';
    const result = await runCli(['call', secret, '--json'], {});
    expect(result.exitCode).toBe(2);
    expect(result.stderr).not.toContain(secret);
    expect(JSON.parse(result.stderr!)).toHaveProperty('code');
  });

  it('keeps executor failures in the existing stdout envelope', async () => {
    const id = '["amocrm","crm","GET","/api/v4/leads/{id}"]';
    let calls = 0;
    const runtimeFactory = () => ({
      execute: () => {
        calls += 1;
        return Promise.resolve(errorResult(id, executorError('UPSTREAM_FAILURE', 'never')));
      },
    });
    const args = ['call', 'leads.get', '--id', '123'];
    const plain = await runCli(args, { runtimeFactory });
    const json = await runCli([...args, '--json'], { runtimeFactory });
    expect(json).toEqual(plain);
    expect(json.exitCode).toBe(1);
    expect(JSON.parse(json.stdout!) as unknown).toMatchObject({ outcome: 'error' });
    expect(json.stderr).toBeUndefined();
    expect(calls).toBe(2);
  });
});
