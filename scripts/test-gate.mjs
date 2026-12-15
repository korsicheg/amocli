export const protectedTestDirectories = Object.freeze([
  'tests/unit',
  'tests/contracts',
  'tests/smoke',
  'tests/package',
  'tests/live',
  'tests/docs',
]);

export const guardedTestDirectories = Object.freeze(['tests/contract', 'tests/integration']);

export const protectedTestArgs = Object.freeze([...protectedTestDirectories]);

export const guardedTestArgs = Object.freeze([
  ...guardedTestDirectories.map((directory) =>
    directory === 'tests/contract' ? `${directory}/` : directory,
  ),
  '--exclude',
  'tests/integration/cli/fifo.test.ts',
  '--exclude',
  'tests/integration/mcp/stdio.test.ts',
  '--exclude',
  'tests/integration/live/verification-process.test.ts',
]);

export const processHarnessTestFiles = Object.freeze([
  'tests/integration/cli/fifo.test.ts',
  'tests/integration/mcp/stdio.test.ts',
  'tests/integration/live/verification-process.test.ts',
]);

export const processTestArgs = Object.freeze([...processHarnessTestFiles, '--no-file-parallelism']);

export const requiredTestDirectories = Object.freeze([
  'tests/contracts',
  'tests/contract/core-read',
  'tests/contract/leads',
  'tests/contract/contacts-companies/associations',
  'tests/contract/activity/tasks',
  'tests/integration',
  'tests/package',
]);

export const testPhaseArgs = Object.freeze({
  protected: protectedTestArgs,
  guarded: guardedTestArgs,
  process: processTestArgs,
});
