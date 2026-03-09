import { describe, it, expect, afterEach } from 'vitest';
import { NotebookTool } from '../notebook.js';

describe('NotebookTool', () => {
  let tool: NotebookTool;

  afterEach(() => {
    tool?.dispose();
  });

  it('has correct metadata', () => {
    tool = new NotebookTool();
    expect(tool.name).toBe('notebook');
    expect(tool.isSafe).toBe(false);
  });

  it('executes simple expressions', async () => {
    tool = new NotebookTool();
    const result = await tool.execute({ code: 'return 2 + 3;' });
    expect(result).toContain('5');
  }, 10_000);

  it('preserves state across calls', async () => {
    tool = new NotebookTool();
    await tool.execute({ code: 'globalThis.__testVar = 42;' });
    const result = await tool.execute({ code: 'return globalThis.__testVar;' });
    expect(result).toContain('42');
  }, 15_000);

  it('captures console.log output', async () => {
    tool = new NotebookTool();
    const result = await tool.execute({ code: 'console.log("hello notebook");' });
    expect(result).toContain('hello notebook');
  }, 10_000);

  it('reports errors gracefully', async () => {
    tool = new NotebookTool();
    const result = await tool.execute({ code: 'throw new Error("test error");' });
    expect(result).toContain('test error');
  }, 10_000);

  it('generates confirm message', () => {
    tool = new NotebookTool();
    const msg = tool.confirmMessage!({ code: 'console.log("test")' });
    expect(msg).toContain('console.log');
  });

  it('dispose kills the process', () => {
    tool = new NotebookTool();
    tool.dispose();
    // Should not throw
    tool.dispose();
  });
});
