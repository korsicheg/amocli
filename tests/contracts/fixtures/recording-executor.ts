import { OperationIdSchema } from '../../../src/contracts/index.js';
import { runCli } from '../../../src/cli/command.js';
import { expect } from 'vitest';

export function recordingExecutor() {
  const calls: unknown[] = [];
  return {
    calls,
    executor: {
      execute: (request: unknown) => {
        calls.push(request);
        return Promise.resolve({
          version: 1 as const,
          operationId: OperationIdSchema.parse((request as { operationId: string }).operationId),
          outcome: 'success' as const,
          value: {},
        });
      },
    },
  };
}

export async function compareCanonicalInput(
  path: readonly string[],
  id: string,
  input: unknown,
  flags: readonly string[] = ['--confirm'],
) {
  const { calls, executor } = recordingExecutor();
  const readFile = () => Promise.resolve(JSON.stringify(input));
  const options = { executor, readFile };
  const canonical = await runCli(['call', id, '--input', 'synthetic.json', ...flags], options);
  const preferred = await runCli([...path, '--input', 'synthetic.json', ...flags], options);
  expect(preferred, path.join(' ')).toEqual(canonical);
  expect(preferred.exitCode, path.join(' ')).toBe(0);
  expect(calls, path.join(' ')).toHaveLength(2);
  expect(calls[1], path.join(' ')).toEqual(calls[0]);
  return { calls, executor, readFile, canonical, preferred };
}
