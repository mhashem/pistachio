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

  it('should truncate large tool output', async () => {
    const bigOutput = 'The quick brown fox jumped over the lazy dog.\n'.repeat(460);
    const mockTool = createMockTool({
      execute: vi.fn().mockResolvedValue(bigOutput),
    });
    const adapted = adaptTool(mockTool);

    const result = await (adapted as any).execute({ path: '/test' });
    expect(result.length).toBeLessThan(bigOutput.length);
    expect(result).toContain('[Output truncated');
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

    expect(hitlFn).toHaveBeenCalledWith('test_tool', { path: '/test' }, undefined);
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
    );
  });
});

describe('adaptTools', () => {
  it('should convert an array of tools to a record', () => {
    const tools = [createMockTool({ name: 'read_file' }), createMockTool({ name: 'write_file' })];

    const result = adaptTools(tools);
    expect(Object.keys(result)).toEqual(['read_file', 'write_file']);
    expect(result['read_file']).toBeDefined();
    expect(result['write_file']).toBeDefined();
  });
});
