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

  it('makes status and version equivalent to the offline flags', async () => {
    const runtimeFactory = vi.fn(() => {
      throw new Error('must remain offline');
    });
    for (const name of ['status', 'version']) {
      expect(await runCli([name], { runtimeFactory })).toEqual(
        await runCli([`--${name}`], { runtimeFactory }),
      );
    }
    expect(runtimeFactory).not.toHaveBeenCalled();
  });
});
