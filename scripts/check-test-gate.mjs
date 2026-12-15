import { readdir } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join, relative, resolve } from 'node:path';
import {
  guardedTestArgs,
  guardedTestDirectories,
  processHarnessTestFiles,
  processTestArgs,
  protectedTestArgs,
  protectedTestDirectories,
  requiredTestDirectories,
} from './test-gate.mjs';

const repositoryRoot = resolve(import.meta.dirname, '..');
const vitestPath = join(repositoryRoot, 'node_modules', 'vitest', 'vitest.mjs');

async function collectTestFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];

  for (const entry of entries) {
    const absolutePath = join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await collectTestFiles(absolutePath)));
      continue;
    }
    if (entry.isFile() && entry.name.endsWith('.test.ts')) {
      files.push(relative(repositoryRoot, absolutePath).split('\\').join('/'));
    }
  }

  return files;
}

async function collectDirectories(directories) {
  return (
    await Promise.all(
      directories.map((directory) => collectTestFiles(join(repositoryRoot, directory))),
    )
  )
    .flat()
    .sort();
}

function listedFiles(args) {
  const result = spawnSync(
    process.execPath,
    [vitestPath, 'list', '--filesOnly', '--no-color', ...args],
    {
      cwd: repositoryRoot,
      encoding: 'utf8',
      env: process.env,
    },
  );
  if (result.status !== 0) {
    process.stderr.write(result.stderr);
    throw new Error(`Vitest test-file discovery failed with code ${result.status ?? 1}`);
  }

  return result.stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.startsWith('tests/') && line.endsWith('.test.ts'))
    .sort();
}

function assertSame(label, expected, actual) {
  const expectedSet = new Set(expected);
  const actualSet = new Set(actual);
  const missing = expected.filter((file) => !actualSet.has(file));
  const unexpected = actual.filter((file) => !expectedSet.has(file));
  if (missing.length > 0 || unexpected.length > 0) {
    const details = [
      missing.length > 0 ? `missing: ${missing.join(', ')}` : '',
      unexpected.length > 0 ? `unexpected: ${unexpected.join(', ')}` : '',
    ]
      .filter(Boolean)
      .join('; ');
    throw new Error(`${label} test-file set mismatch (${details})`);
  }
}

export async function inspectTestGate() {
  const allFiles = (await collectTestFiles(join(repositoryRoot, 'tests'))).sort();
  const protectedExpected = await collectDirectories(protectedTestDirectories);
  const guardedExpected = (await collectDirectories(guardedTestDirectories))
    .filter((file) => !processHarnessTestFiles.includes(file))
    .sort();
  const processExpected = [...processHarnessTestFiles].sort();
  const protectedDiscovery = listedFiles(protectedTestArgs);
  const guardedDiscovery = listedFiles(guardedTestArgs);
  const processDiscovery = listedFiles(processTestArgs);
  const coveredFiles = [...protectedExpected, ...guardedExpected, ...processExpected].sort();

  for (const directory of requiredTestDirectories) {
    if (!allFiles.some((file) => file.startsWith(`${directory}/`))) {
      throw new Error(`Required test directory has no matching tests: ${directory}`);
    }
  }
  if (new Set(coveredFiles).size !== coveredFiles.length) {
    throw new Error('Test gate contains duplicate test-file assignments');
  }

  assertSame('protected manifest discovery', protectedExpected, protectedDiscovery);
  assertSame('guarded manifest discovery', guardedExpected, guardedDiscovery);
  assertSame('process manifest discovery', processExpected, processDiscovery);
  assertSame('complete gate partition', allFiles, coveredFiles);

  const assignedByPhase = {
    protected: protectedExpected,
    guarded: guardedExpected,
    process: processExpected,
  };
  const assignedCount = Object.values(assignedByPhase).reduce(
    (total, files) => total + files.length,
    0,
  );
  const assignmentCounts = Object.entries(assignedByPhase)
    .map(([phase, files]) => `${phase}=${files.length}`)
    .join(', ');

  return { allFiles, assignedByPhase, assignedCount, assignmentCounts };
}

export function markExecutedFile(assignment, executedFiles, phase, file) {
  const assignedFiles = assignment.assignedByPhase[phase];
  if (assignedFiles === undefined) throw new Error(`Unknown test gate phase: ${phase}`);
  if (!assignedFiles.includes(file)) {
    throw new Error(`${file} is not assigned to the ${phase} test phase`);
  }
  if (executedFiles.has(file)) {
    throw new Error(`Test gate attempted to execute ${file} more than once`);
  }
  executedFiles.add(file);
}

export function validateCompleteExecution(assignment, executedFiles) {
  const invokedFiles = [...executedFiles].sort();
  if (invokedFiles.length !== executedFiles.size) {
    throw new Error('Test gate execution set is not unique');
  }
  assertSame('complete gate execution', assignment.allFiles, invokedFiles);
  return invokedFiles;
}

const isMain =
  process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const assignment = await inspectTestGate();
  process.stdout.write(
    `test gate assignment: ${assignment.assignedCount}/${assignment.allFiles.length} files (${assignment.assignmentCounts})\n`,
  );
}
