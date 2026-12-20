import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  inspectTestGate,
  markExecutedFile,
  validateCompleteExecution,
} from './check-test-gate.mjs';

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const guardPath = join(repositoryRoot, 'scripts', 'network-guard.mjs');
const proxyKeys = [
  'ALL_PROXY',
  'HTTP_PROXY',
  'HTTPS_PROXY',
  'NO_PROXY',
  'all_proxy',
  'http_proxy',
  'https_proxy',
  'no_proxy',
  'npm_config_https_proxy',
  'npm_config_noproxy',
  'npm_config_proxy',
];

function guardedEnvironment(options) {
  const environment = { ...process.env, ...options };
  for (const key of proxyKeys) {
    delete environment[key];
  }
  environment.NO_PROXY = 'localhost,127.0.0.1,::1';
  environment.no_proxy = environment.NO_PROXY;
  environment.NODE_OPTIONS = `--import=${guardPath}`;
  return environment;
}

const harnessEnvironment = guardedEnvironment({});
const protectedEnvironment = {
  ...harnessEnvironment,
  NODE_OPTIONS: [
    '--permission',
    '--allow-addons',
    '--allow-worker',
    ...(Number(process.versions.node.split('.')[0]) >= 26 ? ['--allow-net'] : []),
    `--allow-fs-read=${repositoryRoot}`,
    `--allow-fs-write=${repositoryRoot}`,
    `--import=${guardPath}`,
  ].join(' '),
};
const fast = process.argv.includes('--fast');
const phaseTimeoutMs = 120_000;

function run(args, environment, timeout = phaseTimeoutMs) {
  const result = spawnSync(process.execPath, args, {
    cwd: repositoryRoot,
    env: environment,
    stdio: 'inherit',
    timeout,
    killSignal: 'SIGTERM',
  });
  if (result.error) {
    throw new Error(`${args.join(' ')} failed: ${result.error.message}`, {
      cause: result.error,
    });
  }
  if (result.status !== 0) {
    throw new Error(`${args.join(' ')} failed with code ${result.status ?? 1}`);
  }
}

function runTestFile(phase, file, environment, assignment, executedFiles) {
  if (executedFiles.has(file)) {
    throw new Error(`Test gate attempted to invoke ${file} more than once`);
  }
  const result = spawnSync(process.execPath, ['node_modules/vitest/vitest.mjs', 'run', file], {
    cwd: repositoryRoot,
    env: environment,
    stdio: 'inherit',
    timeout: phaseTimeoutMs,
    killSignal: 'SIGTERM',
  });
  if (result.error) {
    throw new Error(`${phase} test file ${file} failed: ${result.error.message}`, {
      cause: result.error,
    });
  }
  if (result.status !== 0) {
    throw new Error(`${phase} test file ${file} failed with code ${result.status ?? 1}`);
  }
  markExecutedFile(assignment, executedFiles, phase, file);
}

function runTestPhase(phase, files, environment, assignment, executedFiles) {
  for (const file of files) {
    runTestFile(phase, file, environment, assignment, executedFiles);
  }
  process.stdout.write(`test gate phase ${phase}: ${files.length} files invoked successfully\n`);
  return files.length;
}

run(['scripts/check-runtime.mjs'], harnessEnvironment);
run(['scripts/check-hygiene.mjs'], harnessEnvironment);
run(['scripts/check-network-guard.mjs'], harnessEnvironment);
run(['scripts/check-process-permission.mjs'], protectedEnvironment);
run(['node_modules/prettier/bin/prettier.cjs', '--check', '.'], protectedEnvironment);
run(['node_modules/eslint/bin/eslint.js', '.'], protectedEnvironment);
run(['node_modules/typescript/bin/tsc', '-p', 'tsconfig.json', '--noEmit'], protectedEnvironment);
run(['scripts/clean-build.mjs', '--clean-only'], protectedEnvironment);
run(['node_modules/typescript/bin/tsc', '-p', 'tsconfig.build.json'], protectedEnvironment);
run(['scripts/mark-bin-executable.mjs'], protectedEnvironment);
run(['scripts/clean-build.mjs', '--verify-only'], protectedEnvironment);
run(
  [
    '--test',
    'scripts/docs/examples.test.mjs',
    'scripts/live/readonly.test.mjs',
    'scripts/skill-evals/test.mjs',
    'scripts/release/verify.test.mjs',
  ],
  harnessEnvironment,
);
const gateAssignment = await inspectTestGate();
process.stdout.write(
  `test gate assignment: ${gateAssignment.assignedCount}/${gateAssignment.allFiles.length} files (${gateAssignment.assignmentCounts})\n`,
);
const executedFiles = new Set();
const executionCounts = {
  protected: runTestPhase(
    'protected',
    gateAssignment.assignedByPhase.protected,
    protectedEnvironment,
    gateAssignment,
    executedFiles,
  ),
  guarded: runTestPhase(
    'guarded',
    gateAssignment.assignedByPhase.guarded,
    harnessEnvironment,
    gateAssignment,
    executedFiles,
  ),
  process: runTestPhase(
    'process',
    gateAssignment.assignedByPhase.process,
    harnessEnvironment,
    gateAssignment,
    executedFiles,
  ),
};
const invokedFiles = validateCompleteExecution(gateAssignment, executedFiles);
const executionCountOutput = Object.entries(executionCounts)
  .map(([phase, count]) => `${phase}=${count}`)
  .join(', ');
process.stdout.write(
  `test gate execution: ${invokedFiles.length}/${gateAssignment.allFiles.length} files exactly once (${executionCountOutput})\n`,
);

if (!fast) {
  run(['scripts/cli-smoke.mjs'], harnessEnvironment);
  run(['scripts/mcp-smoke.mjs'], harnessEnvironment);
  run(['scripts/mcp-http-smoke.mjs'], harnessEnvironment);
}
