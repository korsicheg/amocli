import { createServer } from 'node:net';
import { mkdir, mkdtemp, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { describe, expect, it } from 'vitest';
import { readOperationId } from '../../contracts/fixtures/contracts.fixture.js';
import { CLI_EXIT_CODES, runCli, type SharedOperationExecutor } from '../../../src/cli/index.js';

function unusedExecutor(): SharedOperationExecutor {
  return {
    execute: () => Promise.reject(new Error('executor must not run')),
  };
}

describe('CLI structured input file safety', () => {
  it('rejects final and parent symlinks before opening them', async () => {
    const outputRoot = join(process.cwd(), 'test-output');
    await mkdir(outputRoot, { recursive: true });
    const directory = await mkdtemp(join(outputRoot, 'amocli-file-safety-'));
    const regularPath = join(directory, 'input.json');
    const finalLink = join(directory, 'final-link');
    const targetDirectory = join(directory, 'target');
    const parentLink = join(directory, 'parent-link');
    await writeFile(regularPath, '{}', 'utf8');
    await mkdir(targetDirectory);
    await symlink(regularPath, finalLink);
    await symlink(targetDirectory, parentLink);

    try {
      const finalResult = await runCli(['call', readOperationId, '--input', finalLink], {
        executor: unusedExecutor(),
      });
      const parentResult = await runCli(
        ['call', readOperationId, '--input', join(parentLink, 'input.json')],
        { executor: unusedExecutor() },
      );

      expect(finalResult.exitCode).toBe(CLI_EXIT_CODES.USAGE);
      expect(finalResult.stderr).toContain('symlinks');
      expect(parentResult.exitCode).toBe(CLI_EXIT_CODES.USAGE);
      expect(parentResult.stderr).toContain('symlinks');
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it('rejects a parent replacement after precheck and before postcheck', async () => {
    const outputRoot = join(process.cwd(), 'test-output');
    await mkdir(outputRoot, { recursive: true });
    const directory = await mkdtemp(join(outputRoot, 'amocli-parent-race-'));
    const parentPath = join(directory, 'parent');
    const oldParentPath = join(directory, 'old-parent');
    const inputPath = join(parentPath, 'input.json');
    await mkdir(parentPath);
    await writeFile(inputPath, '{}', 'utf8');

    try {
      const result = await runCli(['call', readOperationId, '--input', inputPath], {
        executor: unusedExecutor(),
        inputPathHook: async (phase) => {
          if (phase !== 'before-open') return;
          await rename(parentPath, oldParentPath);
          await mkdir(parentPath);
          await writeFile(inputPath, '{}', 'utf8');
        },
      });

      expect(result.exitCode).toBe(CLI_EXIT_CODES.USAGE);
      expect(result.stderr).toContain('identity changed');
      expect(result.stderr).toContain('same-user replacement');
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it('rejects final pathname replacement after opening the handle', async () => {
    const outputRoot = join(process.cwd(), 'test-output');
    await mkdir(outputRoot, { recursive: true });
    const directory = await mkdtemp(join(outputRoot, 'amocli-final-race-'));
    const inputPath = join(directory, 'input.json');
    const oldInputPath = join(directory, 'old-input.json');
    await writeFile(inputPath, '{}', 'utf8');

    try {
      const result = await runCli(['call', readOperationId, '--input', inputPath], {
        executor: unusedExecutor(),
        inputPathHook: async (phase) => {
          if (phase !== 'after-open') return;
          await rename(inputPath, oldInputPath);
          await writeFile(inputPath, '{}', 'utf8');
        },
      });

      expect(result.exitCode).toBe(CLI_EXIT_CODES.USAGE);
      expect(result.stderr).toContain('identity changed');
      expect(result.stderr).toContain('same-user replacement');
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it('rejects device and socket paths without dispatching', async () => {
    const socketParent =
      process.platform === 'win32'
        ? tmpdir()
        : process.platform === 'darwin'
          ? '/private/tmp'
          : '/tmp';
    await mkdir(socketParent, { recursive: true });
    const directory = await mkdtemp(join(socketParent, 'amocli-s-'));
    const socketPath = join(directory, 'input.sock');
    const server = createServer();

    try {
      await new Promise<void>((resolve, reject) => {
        server.once('error', reject);
        server.listen(socketPath, () => resolve());
      });

      const socketResult = await runCli(['call', readOperationId, '--input', socketPath], {
        executor: unusedExecutor(),
      });
      expect(socketResult.exitCode).toBe(CLI_EXIT_CODES.USAGE);
      expect(socketResult.stderr).toContain('regular file');

      if (process.platform !== 'win32') {
        const deviceResult = await runCli(['call', readOperationId, '--input', '/dev/null'], {
          executor: unusedExecutor(),
        });
        expect(deviceResult.exitCode).toBe(CLI_EXIT_CODES.USAGE);
        expect(deviceResult.stderr).toContain('regular file');
      }
    } finally {
      if (server.listening) {
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
      await rm(directory, { recursive: true, force: true });
    }
  });
});
