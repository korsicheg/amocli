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
  const preferred = await runCli([...path, '--input', 'synthetic.json', ...flags], options);
  expect(preferred.exitCode, path.join(' ')).toBe(0);
  expect(calls, path.join(' ')).toHaveLength(1);
  expect(calls[0], path.join(' ')).toMatchObject({ operationId: id, arguments: input });
  return { calls, executor, readFile, preferred };
}
