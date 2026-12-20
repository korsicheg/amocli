import { describe, expect, it, vi } from 'vitest';
import { runCli } from '../../src/cli/command.js';

describe('offline terminal conveniences', () => {
  it('generates completions and reports invalid shells without creating an executor', async () => {
    const runtimeFactory = vi.fn(() => {
      throw new Error('must remain offline');
    });
    for (const shell of ['bash', 'zsh', 'fish']) {
      const result = await runCli(['completion', shell], { runtimeFactory });
      expect(result.exitCode).toBe(0);
      expect(result.stdout).toContain('leads');
      expect(result.stdout).toContain('--confirm');
      expect(result.stdout).not.toContain('operations');
      expect(result.stdout).not.toContain('--human');
      expect(result.stdout).not.toContain('access_token');
    }
    const invalid = await runCli(['completion', 'powershell'], { runtimeFactory });
    expect(invalid.exitCode).toBe(2);
    expect(invalid.stderr).toMatch(/bash.*zsh.*fish/i);
    expect(runtimeFactory).not.toHaveBeenCalled();
  });

  it('provides offline status and version without the removed status flag', async () => {
    const runtimeFactory = vi.fn(() => {
      throw new Error('must remain offline');
    });
    expect((await runCli(['status'], { runtimeFactory })).exitCode).toBe(0);
    expect((await runCli(['--status'], { runtimeFactory })).exitCode).toBe(2);
    expect(await runCli(['version'], { runtimeFactory })).toEqual(
      await runCli(['--version'], { runtimeFactory }),
    );
    expect(runtimeFactory).not.toHaveBeenCalled();
  });
});
