import { describe, it, expect } from 'vitest';
import { ThinkTool } from '../think.js';

describe('ThinkTool', () => {
  const tool = new ThinkTool();

  it('has correct metadata', () => {
    expect(tool.name).toBe('think');
    expect(tool.isSafe).toBe(true);
    expect(tool.parameters.required).toContain('thought');
  });

  it('returns acknowledgment with character count', async () => {
    const result = await tool.execute({ thought: 'I need to analyze the code structure' });
    expect(result).toContain('Thought acknowledged');
    expect(result).toContain('36 chars');
  });

  it('handles empty thought', async () => {
    const result = await tool.execute({ thought: '' });
    expect(result).toContain('0 chars');
  });

  it('handles long thought', async () => {
    const longThought = 'x'.repeat(10000);
    const result = await tool.execute({ thought: longThought });
    expect(result).toContain('10000 chars');
  });
});
