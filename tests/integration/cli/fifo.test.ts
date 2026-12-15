import { spawn, spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { readOperationId } from '../../contracts/fixtures/contracts.fixture.js';
import { CLI_EXIT_CODES, runCli, type SharedOperationExecutor } from '../../../src/cli/index.js';

const childMode = process.env['AMOCLI_FIFO_CHILD'] === '1';
const fifoTest = process.platform === 'win32' ? it.skip : it;

if (childMode) {
  describe('CLI FIFO safety child harness', () => {
    fifoTest('rejects a FIFO without opening or waiting for a writer', async () => {
      const outputRoot = join(process.cwd(), 'test-output');
      await mkdir(outputRoot, { recursive: true });
      const directory = await mkdtemp(join(outputRoot, 'amocli-fifo-'));
      const fifoPath = join(directory, 'input');
      const created = spawnSync('mkfifo', [fifoPath], { stdio: 'ignore' });
      expect(created.status).toBe(0);
      let executeCalls = 0;
      const executor: SharedOperationExecutor = {
        execute: () => {
          executeCalls += 1;
          return Promise.reject(new Error('executor must not run'));
        },
      };
      try {
        const result = await runCli(['call', readOperationId, '--input', fifoPath], { executor });
        expect(result.exitCode).toBe(CLI_EXIT_CODES.USAGE);
        expect(result.stderr).toContain('regular file');
        expect(executeCalls).toBe(0);
      } finally {
        await rm(directory, { recursive: true, force: true });
      }
    });
  });
} else {
  describe('CLI external file safety harness', () => {
    it('completes FIFO rejection in a separate process without hanging', async () => {
      const testFile = fileURLToPath(import.meta.url);
      const vitestPath = fileURLToPath(
        new URL('../../../node_modules/vitest/vitest.mjs', import.meta.url),
      );
      const outcome = await new Promise<{
        readonly code: number | null;
        readonly signal: NodeJS.Signals | null;
        readonly timedOut: boolean;
        readonly elapsedMs: number;
      }>((resolve) => {
        const startedAt = Date.now();
        const child = spawn(process.execPath, [vitestPath, 'run', testFile], {
          cwd: process.cwd(),
          env: { ...process.env, AMOCLI_FIFO_CHILD: '1' },
          stdio: 'ignore',
        });
        let timedOut = false;
        const timer = setTimeout(() => {
          timedOut = true;
          child.kill('SIGKILL');
        }, 10_000);
        child.once('error', () => {
          clearTimeout(timer);
          resolve({ code: null, signal: null, timedOut, elapsedMs: Date.now() - startedAt });
        });
        child.once('close', (code, signal) => {
          clearTimeout(timer);
          resolve({ code, signal, timedOut, elapsedMs: Date.now() - startedAt });
        });
      });

      expect(outcome.timedOut).toBe(false);
      expect(outcome.elapsedMs).toBeLessThan(10_000);
      expect(outcome.signal).toBeNull();
      expect(outcome.code).toBe(0);
    }, 15_000);
  });
}
