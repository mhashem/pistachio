import { describe, expect, it, vi } from 'vitest';
import { ShellSession } from '../shell-session.js';

vi.mock('../../core/logger.js', () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

const isAlive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

describe('ShellSession', () => {
  it('kills processes started by a command that times out', async () => {
    const session = new ShellSession(process.cwd());

    const { stdout, exitCode } = await session.execute('sleep 30 & echo $!; wait', 500);
    const childPid = Number(stdout.trim());

    expect(exitCode).toBe(-1);
    expect(childPid).toBeGreaterThan(0);
    await vi.waitFor(() => expect(isAlive(childPid)).toBe(false), { timeout: 2000 });
  });

  it('stops the command when the abort signal fires', async () => {
    const session = new ShellSession(process.cwd());
    const ac = new AbortController();
    const started = Date.now();
    setTimeout(() => ac.abort(), 100);

    const { exitCode } = await session.execute('sleep 30', 10_000, ac.signal);

    expect(exitCode).toBe(-2);
    expect(Date.now() - started).toBeLessThan(2000);
  });
});
