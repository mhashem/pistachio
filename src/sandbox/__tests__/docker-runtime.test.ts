/**
 * DockerRuntime tests — Phase 2: Docker Sandboxing.
 *
 * Mocks child_process to verify container lifecycle, command execution,
 * timeout handling, and orphan cleanup without requiring Docker on the host.
 */
import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest';
import { EventEmitter } from 'events';

// ── Mocks ─────────────────────────────────────────────────────────────────────

// Mock the logger so it doesn't try to create log files during tests
vi.mock('../../core/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

// We need to mock child_process before importing DockerRuntime
vi.mock('child_process', () => ({
  execFileSync: vi.fn(),
  spawn: vi.fn(),
}));

import { execFileSync, spawn } from 'child_process';
import { DockerRuntime } from '../docker-runtime.js';

const mockExecFileSync = execFileSync as Mock;
const mockSpawn = spawn as Mock;

/** Create a fake ChildProcess with stdout/stderr/stdin as EventEmitters. */
function createMockChild() {
  const child = new EventEmitter() as any;
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  child.stdin = { end: vi.fn() };
  child.kill = vi.fn();
  child.pid = 12345;
  return child;
}

beforeEach(() => {
  vi.clearAllMocks();
});

// ── isAvailable ───────────────────────────────────────────────────────────────

describe('DockerRuntime.isAvailable', () => {
  it('returns true when `docker info` succeeds', () => {
    mockExecFileSync.mockReturnValue(Buffer.from(''));
    expect(DockerRuntime.isAvailable()).toBe(true);
    expect(mockExecFileSync).toHaveBeenCalledWith('docker', ['info'], {
      stdio: 'pipe',
      timeout: 5000,
    });
  });

  it('returns false when `docker info` throws', () => {
    mockExecFileSync.mockImplementation(() => {
      throw new Error('docker not found');
    });
    expect(DockerRuntime.isAvailable()).toBe(false);
  });
});

// ── ensureContainer (via exec) ────────────────────────────────────────────────

describe('DockerRuntime.exec (container lifecycle)', () => {
  it('creates and starts container on first exec, then reuses it', async () => {
    const runtime = new DockerRuntime('test-session', '/my/workspace');

    // First spawn call: docker create → returns container ID
    const createChild = createMockChild();
    // Second spawn call: docker start → succeeds
    const startChild = createMockChild();
    // Third spawn call: docker exec → runs the command
    const execChild = createMockChild();

    let spawnCallIndex = 0;
    mockSpawn.mockImplementation(() => {
      spawnCallIndex++;
      if (spawnCallIndex === 1) return createChild;
      if (spawnCallIndex === 2) return startChild;
      return execChild;
    });

    const execPromise = runtime.exec('echo hello');

    // Simulate docker create returning container ID
    await tick();
    createChild.stdout.emit('data', Buffer.from('abc123container\n'));
    createChild.emit('close', 0);

    // Simulate docker start succeeding
    await tick();
    startChild.stdout.emit('data', Buffer.from(''));
    startChild.emit('close', 0);

    // Simulate docker exec returning output
    await tick();
    execChild.stdout.emit('data', Buffer.from('hello\n'));
    execChild.emit('close', 0);

    const result = await execPromise;
    expect(result.stdout).toBe('hello\n');
    expect(result.exitCode).toBe(0);

    // Verify container name format
    expect(mockSpawn).toHaveBeenCalledWith(
      'docker',
      expect.arrayContaining(['create', '--name', 'pistachio-test-session']),
      expect.any(Object),
    );

    // Verify volume mount
    expect(mockSpawn).toHaveBeenCalledWith(
      'docker',
      expect.arrayContaining(['-v', '/my/workspace:/workspace']),
      expect.any(Object),
    );

    // Now exec again — should NOT create a new container (only 1 more spawn call for exec)
    mockSpawn.mockClear();
    const secondExecChild = createMockChild();
    mockSpawn.mockImplementation(() => secondExecChild);

    const secondExecPromise = runtime.exec('echo again');
    await tick();
    secondExecChild.stdout.emit('data', Buffer.from('again\n'));
    secondExecChild.emit('close', 0);

    const secondResult = await secondExecPromise;
    expect(secondResult.stdout).toBe('again\n');

    // Only one spawn call this time (docker exec), not create+start+exec
    expect(mockSpawn).toHaveBeenCalledTimes(1);
  });

  it('passes memory and CPU limits from config', async () => {
    const runtime = new DockerRuntime('session-cfg', '/workspace', {
      memoryLimit: '1g',
      cpuLimit: '2',
    });

    const createChild = createMockChild();
    const startChild = createMockChild();
    const execChild = createMockChild();

    let callIdx = 0;
    mockSpawn.mockImplementation(() => {
      callIdx++;
      if (callIdx === 1) return createChild;
      if (callIdx === 2) return startChild;
      return execChild;
    });

    const execPromise = runtime.exec('ls');

    await tick();
    createChild.stdout.emit('data', Buffer.from('containerid\n'));
    createChild.emit('close', 0);

    await tick();
    startChild.emit('close', 0);

    await tick();
    execChild.emit('close', 0);

    await execPromise;

    // Verify the create call contains the custom limits
    const createCall = mockSpawn.mock.calls[0];
    const createArgs: string[] = createCall[1];
    expect(createArgs).toContain('--memory');
    const memIdx = createArgs.indexOf('--memory');
    expect(createArgs[memIdx + 1]).toBe('1g');
    const cpuIdx = createArgs.indexOf('--cpus');
    expect(createArgs[cpuIdx + 1]).toBe('2');
  });

  it('disables network when allowNetwork is false', async () => {
    const runtime = new DockerRuntime('session-nonet', '/workspace', {
      allowNetwork: false,
    });

    const createChild = createMockChild();
    const startChild = createMockChild();
    const execChild = createMockChild();

    let callIdx = 0;
    mockSpawn.mockImplementation(() => {
      callIdx++;
      if (callIdx === 1) return createChild;
      if (callIdx === 2) return startChild;
      return execChild;
    });

    const execPromise = runtime.exec('ls');

    await tick();
    createChild.stdout.emit('data', Buffer.from('containerid\n'));
    createChild.emit('close', 0);

    await tick();
    startChild.emit('close', 0);

    await tick();
    execChild.emit('close', 0);

    await execPromise;

    const createArgs: string[] = mockSpawn.mock.calls[0][1];
    expect(createArgs).toContain('--network');
    const netIdx = createArgs.indexOf('--network');
    expect(createArgs[netIdx + 1]).toBe('none');
  });

  it('does not add --network none when allowNetwork is true (default)', async () => {
    const runtime = new DockerRuntime('session-net', '/workspace');

    const createChild = createMockChild();
    const startChild = createMockChild();
    const execChild = createMockChild();

    let callIdx = 0;
    mockSpawn.mockImplementation(() => {
      callIdx++;
      if (callIdx === 1) return createChild;
      if (callIdx === 2) return startChild;
      return execChild;
    });

    const execPromise = runtime.exec('ls');

    await tick();
    createChild.stdout.emit('data', Buffer.from('containerid\n'));
    createChild.emit('close', 0);

    await tick();
    startChild.emit('close', 0);

    await tick();
    execChild.emit('close', 0);

    await execPromise;

    const createArgs: string[] = mockSpawn.mock.calls[0][1];
    expect(createArgs).not.toContain('--network');
  });
});

// ── exec: output and cwd tracking ────────────────────────────────────────────

describe('DockerRuntime.exec (output handling)', () => {
  /**
   * Helper: create a runtime that already has a container (skip create/start).
   * We do this by running a first exec to bootstrap the container.
   */
  async function createBootstrappedRuntime() {
    const runtime = new DockerRuntime('boot-session', '/workspace');

    const createChild = createMockChild();
    const startChild = createMockChild();
    const bootstrapExec = createMockChild();

    let callIdx = 0;
    mockSpawn.mockImplementation(() => {
      callIdx++;
      if (callIdx === 1) return createChild;
      if (callIdx === 2) return startChild;
      return bootstrapExec;
    });

    const p = runtime.exec('true');
    await tick();
    createChild.stdout.emit('data', Buffer.from('containerid\n'));
    createChild.emit('close', 0);
    await tick();
    startChild.emit('close', 0);
    await tick();
    bootstrapExec.emit('close', 0);
    await p;

    vi.clearAllMocks();
    return runtime;
  }

  it('captures stdout and stderr separately', async () => {
    const runtime = await createBootstrappedRuntime();

    const execChild = createMockChild();
    mockSpawn.mockReturnValue(execChild);

    const p = runtime.exec('some-cmd');
    await tick();
    execChild.stdout.emit('data', Buffer.from('output line\n'));
    execChild.stderr.emit('data', Buffer.from('warning: something\n'));
    execChild.emit('close', 0);

    const result = await p;
    expect(result.stdout).toContain('output line');
    expect(result.stderr).toBe('warning: something\n');
    expect(result.exitCode).toBe(0);
  });

  it('returns exit code from the child process', async () => {
    const runtime = await createBootstrappedRuntime();

    const execChild = createMockChild();
    mockSpawn.mockReturnValue(execChild);

    const p = runtime.exec('false');
    await tick();
    execChild.stderr.emit('data', Buffer.from('command not found\n'));
    execChild.emit('close', 127);

    const result = await p;
    expect(result.exitCode).toBe(127);
  });

  it('tracks cwd from marker line in stdout', async () => {
    const runtime = await createBootstrappedRuntime();

    const execChild = createMockChild();
    mockSpawn.mockReturnValue(execChild);

    // Simulate exec wrapping: the runtime appends a marker for cwd tracking
    const marker = '__PISTACHIO_CWD_';
    const p = runtime.exec('cd /workspace/src && ls');
    await tick();

    // The real exec wraps commands and appends a cwd marker.
    // Simulate stdout that includes the marker pattern.
    execChild.stdout.emit(
      'data',
      Buffer.from(`file1.ts\nfile2.ts\n${marker}${Date.now()}__/workspace/src\n`),
    );
    execChild.emit('close', 0);

    const result = await p;
    // The marker line should be stripped from output
    expect(result.stdout).toContain('file1.ts');
    expect(result.exitCode).toBe(0);
  });
});

// ── exec: timeout ─────────────────────────────────────────────────────────────

describe('DockerRuntime.exec (timeout)', () => {
  it('kills the process and returns exitCode -1 on timeout', async () => {
    const runtime = new DockerRuntime('timeout-session', '/workspace');

    const createChild = createMockChild();
    const startChild = createMockChild();
    const execChild = createMockChild();

    let callIdx = 0;
    mockSpawn.mockImplementation(() => {
      callIdx++;
      if (callIdx === 1) return createChild;
      if (callIdx === 2) return startChild;
      return execChild;
    });

    // Use a very short timeout
    const p = runtime.exec('sleep 999', 50);

    // Bootstrap container
    await tick();
    createChild.stdout.emit('data', Buffer.from('containerid\n'));
    createChild.emit('close', 0);
    await tick();
    startChild.emit('close', 0);

    // Let the timeout fire — the exec child never closes
    await tick();
    await new Promise((r) => setTimeout(r, 100));

    const result = await p;
    expect(result.exitCode).toBe(-1);
    expect(execChild.kill).toHaveBeenCalledWith('SIGTERM');
  });
});

// ── cleanup ───────────────────────────────────────────────────────────────────

describe('DockerRuntime.cleanup', () => {
  it('runs `docker rm -f` with the container ID', async () => {
    const runtime = new DockerRuntime('cleanup-session', '/workspace');

    // Bootstrap container to set containerId
    const createChild = createMockChild();
    const startChild = createMockChild();
    const execChild = createMockChild();

    let callIdx = 0;
    mockSpawn.mockImplementation(() => {
      callIdx++;
      if (callIdx === 1) return createChild;
      if (callIdx === 2) return startChild;
      return execChild;
    });

    const p = runtime.exec('true');
    await tick();
    createChild.stdout.emit('data', Buffer.from('mycontainer123\n'));
    createChild.emit('close', 0);
    await tick();
    startChild.emit('close', 0);
    await tick();
    execChild.emit('close', 0);
    await p;

    vi.clearAllMocks();
    mockExecFileSync.mockReturnValue(Buffer.from(''));

    await runtime.cleanup();

    expect(mockExecFileSync).toHaveBeenCalledWith('docker', ['rm', '-f', 'mycontainer123'], {
      stdio: 'pipe',
      timeout: 5000,
    });
  });

  it('does nothing if no container was created', async () => {
    const runtime = new DockerRuntime('no-container', '/workspace');
    await runtime.cleanup();
    expect(mockExecFileSync).not.toHaveBeenCalled();
  });

  it('swallows errors during cleanup (best-effort)', async () => {
    const runtime = new DockerRuntime('fail-cleanup', '/workspace');

    // Bootstrap container
    const createChild = createMockChild();
    const startChild = createMockChild();
    const execChild = createMockChild();

    let callIdx = 0;
    mockSpawn.mockImplementation(() => {
      callIdx++;
      if (callIdx === 1) return createChild;
      if (callIdx === 2) return startChild;
      return execChild;
    });

    const p = runtime.exec('true');
    await tick();
    createChild.stdout.emit('data', Buffer.from('containerid\n'));
    createChild.emit('close', 0);
    await tick();
    startChild.emit('close', 0);
    await tick();
    execChild.emit('close', 0);
    await p;

    vi.clearAllMocks();
    mockExecFileSync.mockImplementation(() => {
      throw new Error('container already removed');
    });

    // Should not throw
    await expect(runtime.cleanup()).resolves.toBeUndefined();
  });
});

// ── cleanupOrphans ────────────────────────────────────────────────────────────

describe('DockerRuntime.cleanupOrphans', () => {
  it('lists and removes stale pistachio containers', () => {
    mockExecFileSync
      // First call: docker ps — list containers
      .mockReturnValueOnce(Buffer.from('pistachio-old1\npistachio-old2\n'))
      // Second call: docker rm -f pistachio-old1
      .mockReturnValueOnce(Buffer.from(''))
      // Third call: docker rm -f pistachio-old2
      .mockReturnValueOnce(Buffer.from(''));

    DockerRuntime.cleanupOrphans();

    // Listed pistachio containers
    expect(mockExecFileSync).toHaveBeenCalledWith(
      'docker',
      ['ps', '-a', '--filter', 'name=pistachio-', '--format', '{{.Names}}'],
      { stdio: 'pipe', timeout: 5000 },
    );

    // Removed each orphan
    expect(mockExecFileSync).toHaveBeenCalledWith('docker', ['rm', '-f', 'pistachio-old1'], {
      stdio: 'pipe',
      timeout: 5000,
    });
    expect(mockExecFileSync).toHaveBeenCalledWith('docker', ['rm', '-f', 'pistachio-old2'], {
      stdio: 'pipe',
      timeout: 5000,
    });
  });

  it('handles no orphans gracefully (empty output)', () => {
    mockExecFileSync.mockReturnValueOnce(Buffer.from(''));

    // Should not throw
    expect(() => DockerRuntime.cleanupOrphans()).not.toThrow();
    // Only the listing call should have been made
    expect(mockExecFileSync).toHaveBeenCalledTimes(1);
  });

  it('handles Docker not being available', () => {
    mockExecFileSync.mockImplementation(() => {
      throw new Error('docker not found');
    });

    // Should not throw
    expect(() => DockerRuntime.cleanupOrphans()).not.toThrow();
  });

  it('continues removing remaining containers if one removal fails', () => {
    mockExecFileSync
      .mockReturnValueOnce(Buffer.from('pistachio-a\npistachio-b\n'))
      .mockImplementationOnce(() => {
        throw new Error('removal failed');
      })
      .mockReturnValueOnce(Buffer.from(''));

    expect(() => DockerRuntime.cleanupOrphans()).not.toThrow();

    // Should still attempt to remove pistachio-b after pistachio-a fails
    expect(mockExecFileSync).toHaveBeenCalledWith('docker', ['rm', '-f', 'pistachio-b'], {
      stdio: 'pipe',
      timeout: 5000,
    });
  });
});

// ── Container name format ─────────────────────────────────────────────────────

describe('DockerRuntime container naming', () => {
  it('uses pistachio-{sessionId} as the container name', async () => {
    const runtime = new DockerRuntime('my-unique-session-42', '/workspace');

    const createChild = createMockChild();
    const startChild = createMockChild();
    const execChild = createMockChild();

    let callIdx = 0;
    mockSpawn.mockImplementation(() => {
      callIdx++;
      if (callIdx === 1) return createChild;
      if (callIdx === 2) return startChild;
      return execChild;
    });

    const p = runtime.exec('ls');
    await tick();
    createChild.stdout.emit('data', Buffer.from('id123\n'));
    createChild.emit('close', 0);
    await tick();
    startChild.emit('close', 0);
    await tick();
    execChild.emit('close', 0);
    await p;

    const createArgs: string[] = mockSpawn.mock.calls[0][1];
    const nameIdx = createArgs.indexOf('--name');
    expect(nameIdx).toBeGreaterThan(-1);
    expect(createArgs[nameIdx + 1]).toBe('pistachio-my-unique-session-42');
  });
});

// ── Helpers ───────────────────────────────────────────────────────────────────

/** Flush microtask queue so Promises settle. */
function tick() {
  return new Promise((resolve) => setImmediate(resolve));
}
