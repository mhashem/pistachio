import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { HookRunner } from '../hook-runner.js';
import type { HooksConfig } from '../types.js';

// Mock logger
vi.mock('../../core/logger.js', () => ({
  logger: {
    debug: vi.fn(),
    info: vi.fn(),
    error: vi.fn(),
    warn: vi.fn(),
  },
}));

// Mock fs
vi.mock('fs', () => ({
  readFileSync: vi.fn(),
  existsSync: vi.fn(),
}));

// Mock child_process
vi.mock('child_process', () => ({
  spawn: vi.fn(),
}));

import { readFileSync, existsSync } from 'fs';
import { spawn } from 'child_process';
import type { ChildProcess } from 'child_process';

const mockReadFileSync = vi.mocked(readFileSync);
const mockExistsSync = vi.mocked(existsSync);
const mockSpawn = vi.mocked(spawn);

/**
 * Helper: create a fake ChildProcess that resolves with given exit code, stdout, stderr.
 */
function createMockProcess(exitCode: number, stdout = '', stderr = ''): ChildProcess {
  const handlers: Record<string, ((...args: any[]) => void)[]> = {};
  const stdinHandlers: Record<string, ((...args: any[]) => void)[]> = {};
  const stdoutHandlers: Record<string, ((...args: any[]) => void)[]> = {};
  const stderrHandlers: Record<string, ((...args: any[]) => void)[]> = {};

  const proc = {
    stdin: {
      write: vi.fn(),
      end: vi.fn(),
      on: vi.fn((event: string, cb: (...args: any[]) => void) => {
        stdinHandlers[event] = stdinHandlers[event] || [];
        stdinHandlers[event].push(cb);
      }),
    },
    stdout: {
      on: vi.fn((event: string, cb: (...args: any[]) => void) => {
        stdoutHandlers[event] = stdoutHandlers[event] || [];
        stdoutHandlers[event].push(cb);
        if (event === 'data' && stdout) {
          cb(Buffer.from(stdout));
        }
      }),
    },
    stderr: {
      on: vi.fn((event: string, cb: (...args: any[]) => void) => {
        stderrHandlers[event] = stderrHandlers[event] || [];
        stderrHandlers[event].push(cb);
        if (event === 'data' && stderr) {
          cb(Buffer.from(stderr));
        }
      }),
    },
    on: vi.fn((event: string, cb: (...args: any[]) => void) => {
      handlers[event] = handlers[event] || [];
      handlers[event].push(cb);
      if (event === 'close') {
        // Resolve on next tick so stdin.write happens first
        process.nextTick(() => cb(exitCode));
      }
    }),
    kill: vi.fn(),
    pid: 12345,
  } as unknown as ChildProcess;

  return proc;
}

/**
 * Helper: create a mock process that never closes (for timeout tests).
 */
function createHangingProcess(): ChildProcess {
  const proc = {
    stdin: { write: vi.fn(), end: vi.fn(), on: vi.fn() },
    stdout: { on: vi.fn() },
    stderr: { on: vi.fn() },
    on: vi.fn(), // never fires 'close'
    kill: vi.fn(),
    pid: 99999,
  } as unknown as ChildProcess;
  return proc;
}

function makeConfig(config: HooksConfig): string {
  return JSON.stringify(config);
}

describe('HookRunner', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockExistsSync.mockReturnValue(false);
  });

  // ---------------------------------------------------------------
  // Config Loading
  // ---------------------------------------------------------------
  describe('config loading', () => {
    it('returns empty entries when no hooks files exist', () => {
      mockExistsSync.mockReturnValue(false);
      const runner = new HookRunner('sess-1');
      expect(runner.hasHooks('PreToolUse')).toBe(false);
      expect(runner.hasHooks('PostToolUse')).toBe(false);
    });

    it('loads global hooks.json correctly', () => {
      const config: HooksConfig = {
        hooks: {
          PreToolUse: [
            { matcher: 'write_file', hooks: [{ type: 'command', command: 'echo global' }] },
          ],
        },
      };
      mockExistsSync.mockImplementation((p: any) => String(p).includes('.config'));
      mockReadFileSync.mockReturnValue(makeConfig(config));

      const runner = new HookRunner('sess-1');
      expect(runner.hasHooks('PreToolUse')).toBe(true);
    });

    it('loads project hooks.json correctly', () => {
      const config: HooksConfig = {
        hooks: {
          PostToolUse: [{ hooks: [{ type: 'command', command: 'echo project' }] }],
        },
      };
      mockExistsSync.mockImplementation((p: any) => String(p).includes('.agent'));
      mockReadFileSync.mockReturnValue(makeConfig(config));

      const runner = new HookRunner('sess-1');
      expect(runner.hasHooks('PostToolUse')).toBe(true);
    });

    it('concatenates global + project entries (global first)', async () => {
      const globalConfig: HooksConfig = {
        hooks: {
          PreToolUse: [
            { matcher: 'write_file', hooks: [{ type: 'command', command: 'echo global' }] },
          ],
        },
      };
      const projectConfig: HooksConfig = {
        hooks: {
          PreToolUse: [
            { matcher: 'write_file', hooks: [{ type: 'command', command: 'echo project' }] },
          ],
        },
      };

      mockExistsSync.mockReturnValue(true);
      mockReadFileSync.mockImplementation((p: any) => {
        if (String(p).includes('.config')) return makeConfig(globalConfig);
        return makeConfig(projectConfig);
      });

      const proc1 = createMockProcess(0, 'global-out');
      const proc2 = createMockProcess(0, 'project-out');
      let spawnCount = 0;
      mockSpawn.mockImplementation(() => {
        spawnCount++;
        return spawnCount === 1 ? proc1 : proc2;
      });

      const runner = new HookRunner('sess-1');
      const result = await runner.runHooks('PreToolUse', { toolName: 'write_file' });

      expect(result.results).toHaveLength(2);
      expect(mockSpawn).toHaveBeenCalledTimes(2);
    });

    it('handles malformed JSON gracefully', () => {
      mockExistsSync.mockReturnValue(true);
      mockReadFileSync.mockReturnValue('not valid json {{{');

      const runner = new HookRunner('sess-1');
      expect(runner.hasHooks('PreToolUse')).toBe(false);
    });
  });

  // ---------------------------------------------------------------
  // Matcher Logic
  // ---------------------------------------------------------------
  describe('matcher logic', () => {
    beforeEach(() => {
      mockExistsSync.mockImplementation((p: any) => String(p).includes('.agent'));
    });

    it('undefined matcher matches all tool names', async () => {
      const config: HooksConfig = {
        hooks: {
          PreToolUse: [{ hooks: [{ type: 'command', command: 'echo hi' }] }],
        },
      };
      mockReadFileSync.mockReturnValue(makeConfig(config));
      mockSpawn.mockReturnValue(createMockProcess(0));

      const runner = new HookRunner('sess-1');
      const result = await runner.runHooks('PreToolUse', { toolName: 'any_tool' });
      expect(result.results).toHaveLength(1);
    });

    it('pipe-separated matcher matches correctly', async () => {
      const config: HooksConfig = {
        hooks: {
          PreToolUse: [
            { matcher: 'write_file|patch_file', hooks: [{ type: 'command', command: 'echo hi' }] },
          ],
        },
      };
      mockReadFileSync.mockReturnValue(makeConfig(config));
      mockSpawn.mockReturnValue(createMockProcess(0));

      const runner = new HookRunner('sess-1');

      const r1 = await runner.runHooks('PreToolUse', { toolName: 'write_file' });
      expect(r1.results).toHaveLength(1);

      mockSpawn.mockClear();
      const r2 = await runner.runHooks('PreToolUse', { toolName: 'read_file' });
      expect(r2.results).toHaveLength(0);
    });

    it('regex matcher works', async () => {
      const config: HooksConfig = {
        hooks: {
          PreToolUse: [{ matcher: '.*_file', hooks: [{ type: 'command', command: 'echo hi' }] }],
        },
      };
      mockReadFileSync.mockReturnValue(makeConfig(config));
      mockSpawn.mockReturnValue(createMockProcess(0));

      const runner = new HookRunner('sess-1');
      const r = await runner.runHooks('PreToolUse', { toolName: 'delete_file' });
      expect(r.results).toHaveLength(1);
    });

    it('invalid regex does not match', async () => {
      const config: HooksConfig = {
        hooks: {
          PreToolUse: [{ matcher: '[invalid', hooks: [{ type: 'command', command: 'echo hi' }] }],
        },
      };
      mockReadFileSync.mockReturnValue(makeConfig(config));

      const runner = new HookRunner('sess-1');
      const r = await runner.runHooks('PreToolUse', { toolName: 'write_file' });
      expect(r.results).toHaveLength(0);
    });
  });

  // ---------------------------------------------------------------
  // PreToolUse Hooks
  // ---------------------------------------------------------------
  describe('PreToolUse', () => {
    beforeEach(() => {
      mockExistsSync.mockImplementation((p: any) => String(p).includes('.agent'));
    });

    it('exit code 0 allows execution', async () => {
      const config: HooksConfig = {
        hooks: {
          PreToolUse: [{ hooks: [{ type: 'command', command: 'echo ok' }] }],
        },
      };
      mockReadFileSync.mockReturnValue(makeConfig(config));
      mockSpawn.mockReturnValue(createMockProcess(0));

      const runner = new HookRunner('sess-1');
      const result = await runner.runHooks('PreToolUse', { toolName: 'write_file' });
      expect(result.blocked).toBe(false);
    });

    it('exit code 2 blocks execution with reason from stderr', async () => {
      const config: HooksConfig = {
        hooks: {
          PreToolUse: [{ hooks: [{ type: 'command', command: 'block.sh' }] }],
        },
      };
      mockReadFileSync.mockReturnValue(makeConfig(config));
      mockSpawn.mockReturnValue(createMockProcess(2, '', 'Dangerous operation blocked'));

      const runner = new HookRunner('sess-1');
      const result = await runner.runHooks('PreToolUse', { toolName: 'write_file' });
      expect(result.blocked).toBe(true);
      expect(result.blockReason).toBe('Dangerous operation blocked');
    });

    it('exit code 1 allows execution (hook bug, not a block)', async () => {
      const config: HooksConfig = {
        hooks: {
          PreToolUse: [{ hooks: [{ type: 'command', command: 'buggy.sh' }] }],
        },
      };
      mockReadFileSync.mockReturnValue(makeConfig(config));
      mockSpawn.mockReturnValue(createMockProcess(1, '', 'syntax error'));

      const runner = new HookRunner('sess-1');
      const result = await runner.runHooks('PreToolUse', { toolName: 'write_file' });
      expect(result.blocked).toBe(false);
    });

    it('first exit-2 stops chain for Pre events', async () => {
      const config: HooksConfig = {
        hooks: {
          PreToolUse: [
            { hooks: [{ type: 'command', command: 'block.sh' }] },
            { hooks: [{ type: 'command', command: 'should-not-run.sh' }] },
          ],
        },
      };
      mockReadFileSync.mockReturnValue(makeConfig(config));
      mockSpawn.mockReturnValue(createMockProcess(2, '', 'blocked'));

      const runner = new HookRunner('sess-1');
      const result = await runner.runHooks('PreToolUse', { toolName: 'write_file' });
      expect(result.blocked).toBe(true);
      expect(mockSpawn).toHaveBeenCalledTimes(1); // second hook not called
    });

    it('no matching hooks returns allowed', async () => {
      const config: HooksConfig = {
        hooks: {
          PreToolUse: [{ matcher: 'write_file', hooks: [{ type: 'command', command: 'echo hi' }] }],
        },
      };
      mockReadFileSync.mockReturnValue(makeConfig(config));

      const runner = new HookRunner('sess-1');
      const result = await runner.runHooks('PreToolUse', { toolName: 'read_file' });
      expect(result.blocked).toBe(false);
      expect(result.results).toHaveLength(0);
    });
  });

  // ---------------------------------------------------------------
  // PostToolUse Hooks
  // ---------------------------------------------------------------
  describe('PostToolUse', () => {
    beforeEach(() => {
      mockExistsSync.mockImplementation((p: any) => String(p).includes('.agent'));
    });

    it('exit code 0 runs successfully', async () => {
      const config: HooksConfig = {
        hooks: {
          PostToolUse: [{ hooks: [{ type: 'command', command: 'echo done' }] }],
        },
      };
      mockReadFileSync.mockReturnValue(makeConfig(config));
      mockSpawn.mockReturnValue(createMockProcess(0, 'formatted'));

      const runner = new HookRunner('sess-1');
      const result = await runner.runHooks('PostToolUse', { toolName: 'write_file' });
      expect(result.blocked).toBe(false);
      expect(result.results).toHaveLength(1);
      expect(result.results[0].exitCode).toBe(0);
    });

    it('exit code 2 does NOT block for Post events', async () => {
      const config: HooksConfig = {
        hooks: {
          PostToolUse: [
            { hooks: [{ type: 'command', command: 'hook1.sh' }] },
            { hooks: [{ type: 'command', command: 'hook2.sh' }] },
          ],
        },
      };
      mockReadFileSync.mockReturnValue(makeConfig(config));
      mockSpawn.mockReturnValue(createMockProcess(2, '', 'error'));

      const runner = new HookRunner('sess-1');
      const result = await runner.runHooks('PostToolUse', { toolName: 'write_file' });
      expect(result.blocked).toBe(false);
      // Both hooks should run (Post events don't short-circuit)
      expect(mockSpawn).toHaveBeenCalledTimes(2);
    });

    it('hook errors are caught and do not propagate', async () => {
      const config: HooksConfig = {
        hooks: {
          PostToolUse: [{ hooks: [{ type: 'command', command: 'broken.sh' }] }],
        },
      };
      mockReadFileSync.mockReturnValue(makeConfig(config));
      mockSpawn.mockImplementation(() => {
        throw new Error('spawn failed');
      });

      const runner = new HookRunner('sess-1');
      // Should not throw
      const result = await runner.runHooks('PostToolUse', { toolName: 'write_file' });
      expect(result.blocked).toBe(false);
    });
  });

  // ---------------------------------------------------------------
  // PreBash / PostBash
  // ---------------------------------------------------------------
  describe('PreBash / PostBash', () => {
    beforeEach(() => {
      mockExistsSync.mockImplementation((p: any) => String(p).includes('.agent'));
    });

    it('PreBash matcher tests shell command string', async () => {
      const config: HooksConfig = {
        hooks: {
          PreBash: [{ matcher: 'rm\\s+-rf', hooks: [{ type: 'command', command: 'audit.sh' }] }],
        },
      };
      mockReadFileSync.mockReturnValue(makeConfig(config));
      mockSpawn.mockReturnValue(createMockProcess(0));

      const runner = new HookRunner('sess-1');
      const r1 = await runner.runHooks('PreBash', {
        toolName: 'run_shell_command',
        shellCommand: 'rm -rf node_modules',
      });
      expect(r1.results).toHaveLength(1);

      mockSpawn.mockClear();
      const r2 = await runner.runHooks('PreBash', {
        toolName: 'run_shell_command',
        shellCommand: 'ls -la',
      });
      expect(r2.results).toHaveLength(0);
    });

    it('PreBash exit code 2 blocks shell command', async () => {
      const config: HooksConfig = {
        hooks: {
          PreBash: [{ hooks: [{ type: 'command', command: 'block-dangerous.sh' }] }],
        },
      };
      mockReadFileSync.mockReturnValue(makeConfig(config));
      mockSpawn.mockReturnValue(createMockProcess(2, '', 'Command blocked by policy'));

      const runner = new HookRunner('sess-1');
      const result = await runner.runHooks('PreBash', {
        toolName: 'run_shell_command',
        shellCommand: 'rm -rf /',
      });
      expect(result.blocked).toBe(true);
      expect(result.blockReason).toBe('Command blocked by policy');
    });

    it('PostBash is fire-and-forget like PostToolUse', async () => {
      const config: HooksConfig = {
        hooks: {
          PostBash: [{ hooks: [{ type: 'command', command: 'log-command.sh' }] }],
        },
      };
      mockReadFileSync.mockReturnValue(makeConfig(config));
      mockSpawn.mockReturnValue(createMockProcess(2, '', 'irrelevant'));

      const runner = new HookRunner('sess-1');
      const result = await runner.runHooks('PostBash', {
        toolName: 'run_shell_command',
        shellCommand: 'npm test',
      });
      expect(result.blocked).toBe(false); // Post events never block
    });
  });

  // ---------------------------------------------------------------
  // Timeout
  // ---------------------------------------------------------------
  describe('timeout', () => {
    beforeEach(() => {
      vi.useFakeTimers();
      mockExistsSync.mockImplementation((p: any) => String(p).includes('.agent'));
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it('hook that exceeds timeout returns timedOut and does not block', async () => {
      const config: HooksConfig = {
        hooks: {
          PreToolUse: [{ hooks: [{ type: 'command', command: 'slow.sh', timeout: 100 }] }],
        },
      };
      mockReadFileSync.mockReturnValue(makeConfig(config));

      const hangingProc = createHangingProcess();
      mockSpawn.mockReturnValue(hangingProc);

      const runner = new HookRunner('sess-1');
      const promise = runner.runHooks('PreToolUse', { toolName: 'write_file' });

      // Advance past timeout
      await vi.advanceTimersByTimeAsync(200);

      const result = await promise;
      expect(result.blocked).toBe(false);
      expect(result.results[0].timedOut).toBe(true);
      expect(hangingProc.kill).toHaveBeenCalled();
    });
  });

  // ---------------------------------------------------------------
  // Stdin Payload
  // ---------------------------------------------------------------
  describe('stdin payload', () => {
    beforeEach(() => {
      mockExistsSync.mockImplementation((p: any) => String(p).includes('.agent'));
    });

    it('sends correct JSON payload for PreToolUse', async () => {
      const config: HooksConfig = {
        hooks: {
          PreToolUse: [{ hooks: [{ type: 'command', command: 'hook.sh' }] }],
        },
      };
      mockReadFileSync.mockReturnValue(makeConfig(config));
      const proc = createMockProcess(0);
      mockSpawn.mockReturnValue(proc);

      const runner = new HookRunner('sess-1');
      await runner.runHooks('PreToolUse', {
        toolName: 'write_file',
        toolInput: { path: 'src/main.ts', content: 'hello' },
      });

      const written = (proc.stdin as any).write.mock.calls[0][0];
      const payload = JSON.parse(written);
      expect(payload).toEqual({
        session_id: 'sess-1',
        event: 'PreToolUse',
        tool_name: 'write_file',
        tool_input: { path: 'src/main.ts', content: 'hello' },
      });
    });

    it('sends correct JSON payload for SessionStart', async () => {
      const config: HooksConfig = {
        hooks: {
          SessionStart: [{ hooks: [{ type: 'command', command: 'init.sh' }] }],
        },
      };
      mockReadFileSync.mockReturnValue(makeConfig(config));
      const proc = createMockProcess(0);
      mockSpawn.mockReturnValue(proc);

      const runner = new HookRunner('sess-1');
      await runner.runHooks('SessionStart');

      const written = (proc.stdin as any).write.mock.calls[0][0];
      const payload = JSON.parse(written);
      expect(payload).toEqual({
        session_id: 'sess-1',
        event: 'SessionStart',
      });
    });
  });
});
