import { describe, expect, it } from 'vitest';
import { runCli } from '../../../src/cli/index.js';
import { readOperationId } from '../../contracts/fixtures/contracts.fixture.js';

function parseJson(text: string | undefined): unknown {
  return JSON.parse(text ?? '') as unknown;
}

function record(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('expected JSON object');
  }
  return value as Record<string, unknown>;
}

describe('CLI offline contract', () => {
  it('supports help and version without runtime configuration', () => {
    expect(runCli(['--help'])).toMatchObject({ exitCode: 0 });
    expect(runCli(['--help']).stdout).toContain('operations list');
    expect(runCli(['--version'])).toEqual({ exitCode: 0, stdout: 'amocli 0.1.0\n' });
  });

  it('discovers operations without credentials', () => {
    const list = runCli(['operations', 'list']);
    const search = runCli(['operations', 'search', 'leads']);
    const describe = runCli(['operations', 'describe', readOperationId]);

    expect(list.exitCode).toBe(0);
    const listDocument = record(parseJson(list.stdout));
    expect(listDocument['command']).toBe('operations.list');
    expect(typeof listDocument['count']).toBe('number');
    expect(Array.isArray(listDocument['operations'])).toBe(true);
    expect(
      (listDocument['operations'] as unknown[]).some(
        (item) => record(item)['id'] === readOperationId,
      ),
    ).toBe(true);
    expect(search.exitCode).toBe(0);
    const searchDocument = record(parseJson(search.stdout));
    expect(searchDocument['command']).toBe('operations.search');
    expect(
      (searchDocument['operations'] as unknown[]).some(
        (item) => record(item)['id'] === readOperationId,
      ),
    ).toBe(true);
    expect(describe.exitCode).toBe(0);
    const describeDocument = record(parseJson(describe.stdout));
    const describedOperation = record(describeDocument['operation']);
    expect(describeDocument['command']).toBe('operations.describe');
    expect(describedOperation['id']).toBe(readOperationId);
    expect(describedOperation['inputSchema']).toBeDefined();
    expect(describedOperation['request']).toBeDefined();
  });

  it('produces deterministic discovery output', () => {
    expect(runCli(['operations', 'list'])).toEqual(runCli(['operations', 'list']));
    expect(runCli(['operations', 'search', '--query', 'lead'])).toEqual(
      runCli(['operations', 'search', 'lead']),
    );
  });

  it('rejects unknown options, duplicates, and extra positionals', () => {
    const tokenResult = runCli(['call', readOperationId, '--token', 'secret']);
    expect(tokenResult.exitCode).toBe(2);
    expect(tokenResult.stderr).toContain('Unknown option: --token');
    expect(runCli(['call', readOperationId, '--dry-run', '--dry-run']).stderr).toContain(
      'Duplicate option: --dry-run',
    );
    expect(runCli(['operations', 'list', 'extra']).stderr).toContain('Unexpected arguments: extra');
    expect(runCli(['call', readOperationId, '--host', 'evil.test']).exitCode).toBe(2);
  });

  it('reports missing live composition without reading credentials', () => {
    const result = runCli(['call', readOperationId]);

    expect(result).toEqual({
      exitCode: 3,
      stderr: 'Live execution is unavailable: no runtime executor is configured.\n',
    });
  });
});
