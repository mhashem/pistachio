import { describe, expect, it, vi } from 'vitest';
import { adaptTool, adaptTools } from '../ai-sdk-adapter.js';
import type { Tool } from '../../types/tools.js';

vi.mock('../../core/logger.js', () => ({
  logger: {
    debug: vi.fn(),
    info: vi.fn(),
    error: vi.fn(),
    warn: vi.fn(),
  },
}));

function createMockTool(overrides: Partial<Tool> = {}): Tool {
  return {
    name: 'test_tool',
    description: 'A test tool',
    isSafe: true,
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'File path' },
      },
      required: ['path'],
    },
    execute: vi.fn().mockResolvedValue('tool result'),
    ...overrides,
  };
}

describe('adaptTool', () => {
  it('should create an AI SDK tool with description and execute', async () => {
    const mockTool = createMockTool();
    const adapted = adaptTool(mockTool);

    expect(adapted).toBeDefined();
    expect(adapted.description).toBe('A test tool');
  });

  it('should execute the underlying tool', async () => {
    const mockTool = createMockTool();
    const adapted = adaptTool(mockTool);

    const result = await (adapted as any).execute({ path: '/test/file.ts' });
    expect(mockTool.execute).toHaveBeenCalledWith({ path: '/test/file.ts' });
    expect(result).toBe('tool result');
  });

  it('should truncate large tool output with head+tail strategy', async () => {
    const bigOutput = 'The quick brown fox jumped over the lazy dog.\n'.repeat(460);
    const mockTool = createMockTool({
      execute: vi.fn().mockResolvedValue(bigOutput),
    });
    const adapted = adaptTool(mockTool);

    const result = await (adapted as any).execute({ path: '/test' });
    expect(result.length).toBeLessThan(bigOutput.length);
    expect(result).toContain('truncated');
    // Head+tail: should contain both start and end of output
    expect(result).toContain('The quick brown fox');
    expect(result).toContain('lazy dog');
  });

  it('should catch tool execution errors', async () => {
    const mockTool = createMockTool({
      execute: vi.fn().mockRejectedValue(new Error('file not found')),
    });
    const adapted = adaptTool(mockTool);

    const result = await (adapted as any).execute({ path: '/bad' });
    expect(result).toBe('Error: file not found');
  });

  it('should call HITL for unsafe tools and block on rejection', async () => {
    const mockTool = createMockTool({ isSafe: false });
    const hitlFn = vi.fn().mockResolvedValue(false);

    const adapted = adaptTool(mockTool, hitlFn);
    const result = await (adapted as any).execute({ path: '/test' });

    expect(hitlFn).toHaveBeenCalledWith('test_tool', { path: '/test' }, undefined, undefined);
    expect(mockTool.execute).not.toHaveBeenCalled();
    expect(result).toBe('Error: Execution cancelled by user.');
  });

  it('should call HITL for unsafe tools and proceed on approval', async () => {
    const mockTool = createMockTool({ isSafe: false });
    const hitlFn = vi.fn().mockResolvedValue(true);

    const adapted = adaptTool(mockTool, hitlFn);
    const result = await (adapted as any).execute({ path: '/test' });

    expect(hitlFn).toHaveBeenCalled();
    expect(mockTool.execute).toHaveBeenCalled();
    expect(result).toBe('tool result');
  });

  it('should not call HITL for safe tools', async () => {
    const mockTool = createMockTool({ isSafe: true });
    const hitlFn = vi.fn().mockResolvedValue(false);

    const adapted = adaptTool(mockTool, hitlFn);
    await (adapted as any).execute({ path: '/test' });

    expect(hitlFn).not.toHaveBeenCalled();
    expect(mockTool.execute).toHaveBeenCalled();
  });

  it('should manage spinner lifecycle', async () => {
    const mockTool = createMockTool();
    const spinnerFns = {
      stop: vi.fn(),
      start: vi.fn(),
    };

    const adapted = adaptTool(mockTool, undefined, spinnerFns);
    await (adapted as any).execute({ path: '/test' });

    expect(spinnerFns.stop).toHaveBeenCalled();
    expect(spinnerFns.start).toHaveBeenCalledWith('Thinking...');
  });

  it('should use confirmMessage for HITL message', async () => {
    const mockTool = createMockTool({
      isSafe: false,
      confirmMessage: (args: any) => `Write to ${args.path}?`,
    });
    const hitlFn = vi.fn().mockResolvedValue(true);

    const adapted = adaptTool(mockTool, hitlFn);
    await (adapted as any).execute({ path: '/test/out.txt' });

    expect(hitlFn).toHaveBeenCalledWith(
      'test_tool',
      { path: '/test/out.txt' },
      'Write to /test/out.txt?',
      undefined,
    );
  });
});

describe('adaptTools', () => {
  it('should convert an array of tools to a record', () => {
    const tools = [createMockTool({ name: 'read_file' }), createMockTool({ name: 'write_file' })];

    const result = adaptTools(tools);
    expect(result['read_file']).toBeDefined();
    expect(result['write_file']).toBeDefined();
  });

  it('always injects the invalid fallback tool', () => {
    const result = adaptTools([createMockTool({ name: 'read_file' })]);
    expect(result['invalid']).toBeDefined();
  });

  it('invalid tool returns helpful error listing available tools', async () => {
    const result = adaptTools([createMockTool({ name: 'read_file' })]);
    const output = await (result['invalid'] as any).execute({
      tool: 'ghost_tool',
      error: 'No such tool',
    });
    expect(output).toContain('ghost_tool');
    expect(output).toContain('read_file');
    expect(output).toContain('No such tool');
  });
});

// ---------------------------------------------------------------
// Hook integration tests
// ---------------------------------------------------------------
describe('adaptTool with hookRunner', () => {
  function createMockHookRunner(overrides: Record<string, any> = {}) {
    return {
      runHooks: vi.fn().mockResolvedValue({ blocked: false, results: [] }),
      hasHooks: vi.fn().mockReturnValue(true),
      ...overrides,
    } as any;
  }

  it('fires PreToolUse before execute', async () => {
    const mockTool = createMockTool();
    const hookRunner = createMockHookRunner();
    const adapted = adaptTool(mockTool, undefined, undefined, hookRunner);

    await (adapted as any).execute({ path: '/test' });

    expect(hookRunner.runHooks).toHaveBeenCalledWith('PreToolUse', {
      toolName: 'test_tool',
      toolInput: { path: '/test' },
      shellCommand: undefined,
    });
    expect(mockTool.execute).toHaveBeenCalled();
  });

  it('blocks tool when PreToolUse returns blocked', async () => {
    const mockTool = createMockTool();
    const hookRunner = createMockHookRunner({
      runHooks: vi.fn().mockResolvedValue({
        blocked: true,
        blockReason: 'Forbidden by policy',
        results: [],
      }),
    });
    const adapted = adaptTool(mockTool, undefined, undefined, hookRunner);

    const result = await (adapted as any).execute({ path: '/test' });

    expect(result).toContain('Blocked by PreToolUse hook');
    expect(result).toContain('Forbidden by policy');
    expect(mockTool.execute).not.toHaveBeenCalled();
  });

  it('fires PostToolUse after successful execute', async () => {
    const mockTool = createMockTool();
    const hookRunner = createMockHookRunner();
    const adapted = adaptTool(mockTool, undefined, undefined, hookRunner);

    await (adapted as any).execute({ path: '/test' });

    // PostToolUse is fire-and-forget, but should be called
    expect(hookRunner.runHooks).toHaveBeenCalledWith('PostToolUse', {
      toolName: 'test_tool',
      toolInput: { path: '/test' },
      shellCommand: undefined,
    });
  });

  it('works unchanged without hookRunner (backward compat)', async () => {
    const mockTool = createMockTool();
    const adapted = adaptTool(mockTool);

    const result = await (adapted as any).execute({ path: '/test' });
    expect(result).toBe('tool result');
    expect(mockTool.execute).toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------
// Snapshot integration tests
// ---------------------------------------------------------------
describe('adaptTool with snapshotManager', () => {
  function createMockSnapshotManager() {
    return {
      capture: vi.fn().mockResolvedValue(undefined),
      startTurn: vi.fn(),
      undo: vi.fn(),
      redo: vi.fn(),
      canUndo: vi.fn().mockReturnValue(false),
      canRedo: vi.fn().mockReturnValue(false),
    } as any;
  }

  it('captures snapshot before write_file', async () => {
    const mockTool = createMockTool({ name: 'write_file' });
    const snapMgr = createMockSnapshotManager();
    const adapted = adaptTool(mockTool, undefined, undefined, undefined, snapMgr);

    await (adapted as any).execute({ path: 'src/main.ts', content: 'hello' });

    expect(snapMgr.capture).toHaveBeenCalledWith('src/main.ts');
    expect(mockTool.execute).toHaveBeenCalled();
  });

  it('captures snapshot before edit_file', async () => {
    const mockTool = createMockTool({ name: 'edit_file' });
    const snapMgr = createMockSnapshotManager();
    const adapted = adaptTool(mockTool, undefined, undefined, undefined, snapMgr);

    await (adapted as any).execute({
      path: 'src/main.ts',
      edits: [{ old_string: 'a', new_string: 'b' }],
    });

    expect(snapMgr.capture).toHaveBeenCalledWith('src/main.ts');
  });

  it('captures snapshot before delete_file', async () => {
    const mockTool = createMockTool({ name: 'delete_file' });
    const snapMgr = createMockSnapshotManager();
    const adapted = adaptTool(mockTool, undefined, undefined, undefined, snapMgr);

    await (adapted as any).execute({ path: 'old-file.ts' });

    expect(snapMgr.capture).toHaveBeenCalledWith('old-file.ts');
  });

  it('does not capture for safe tools (read_file)', async () => {
    const mockTool = createMockTool({ name: 'read_file', isSafe: true });
    const snapMgr = createMockSnapshotManager();
    const adapted = adaptTool(mockTool, undefined, undefined, undefined, snapMgr);

    await (adapted as any).execute({ path: 'src/main.ts' });

    expect(snapMgr.capture).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------
// Plan mode enforcement tests
// ---------------------------------------------------------------
describe('adaptTool with planModeRef', () => {
  it('blocks unsafe tools when plan mode is active', async () => {
    const mockTool = createMockTool({ isSafe: false });
    const planModeRef = { current: true };
    const adapted = adaptTool(mockTool, undefined, undefined, undefined, undefined, planModeRef);

    const result = await (adapted as any).execute({ path: '/test' });

    expect(result).toContain('blocked in plan mode');
    expect(mockTool.execute).not.toHaveBeenCalled();
  });

  it('allows safe tools when plan mode is active', async () => {
    const mockTool = createMockTool({ isSafe: true });
    const planModeRef = { current: true };
    const adapted = adaptTool(mockTool, undefined, undefined, undefined, undefined, planModeRef);

    const result = await (adapted as any).execute({ path: '/test' });

    expect(result).toBe('tool result');
    expect(mockTool.execute).toHaveBeenCalled();
  });

  it('allows unsafe tools when plan mode is inactive', async () => {
    const mockTool = createMockTool({ isSafe: false });
    const planModeRef = { current: false };
    const adapted = adaptTool(mockTool, undefined, undefined, undefined, undefined, planModeRef);

    const result = await (adapted as any).execute({ path: '/test' });

    expect(result).toBe('tool result');
    expect(mockTool.execute).toHaveBeenCalled();
  });
});
