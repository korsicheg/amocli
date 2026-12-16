import { OperationIdSchema } from '../../../src/contracts/index.js';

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
