#!/usr/bin/env node

import { createRuntimeFactory } from '../runtime/index.js';
import { CLI_EXIT_CODES, runCli } from './command.js';

const controller = new AbortController();
const onSigint = (): void => {
  if (!controller.signal.aborted) {
    controller.abort(new DOMException('interrupted', 'AbortError'));
  }
};

process.once('SIGINT', onSigint);
try {
  const result = await runCli(process.argv.slice(2), {
    signal: controller.signal,
    stdin: process.stdin,
    runtimeFactory: createRuntimeFactory(),
    validateDefaultRuntime: true,
  });

  if (result.stdout !== undefined) process.stdout.write(result.stdout);
  if (result.stderr !== undefined) process.stderr.write(result.stderr);
  process.exitCode = result.exitCode;
} catch {
  process.stderr.write('CLI execution failed.\n');
  process.exitCode = CLI_EXIT_CODES.INTERNAL;
} finally {
  process.off('SIGINT', onSigint);
}
