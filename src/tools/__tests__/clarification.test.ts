import { describe, expect, it, vi } from 'vitest';
import { AskUserClarificationTool } from '../clarification.js';

describe('AskUserClarificationTool', () => {
  it('has the correct tool name', () => {
    const tool = new AskUserClarificationTool(() => Promise.resolve(''));
    expect(tool.name).toBe('ask_user_clarification');
  });

  it('is marked as safe', () => {
    const tool = new AskUserClarificationTool(() => Promise.resolve(''));
    expect(tool.isSafe).toBe(true);
  });

  it('calls the requestFn with the question', async () => {
    const requestFn = vi.fn().mockResolvedValue('TypeScript');
    const tool = new AskUserClarificationTool(requestFn);

    const result = await tool.execute({ question: 'Which language?' });

    expect(requestFn).toHaveBeenCalledWith('Which language?');
    expect(result).toBe('TypeScript');
  });

  it('returns the answer verbatim', async () => {
    const answer = 'Use the existing ESM module pattern, not CJS.';
    const tool = new AskUserClarificationTool(() => Promise.resolve(answer));

    const result = await tool.execute({ question: 'Module format?' });
    expect(result).toBe(answer);
  });

  it('falls back gracefully when the user provides no answer', async () => {
    const tool = new AskUserClarificationTool(() => Promise.resolve(''));

    const result = await tool.execute({ question: 'What do you want?' });
    expect(result).toContain('User did not provide an answer');
  });

  it('falls back gracefully when the user presses Escape (whitespace answer)', async () => {
    const tool = new AskUserClarificationTool(() => Promise.resolve('   '));

    const result = await tool.execute({ question: 'What do you want?' });
    expect(result).toContain('User did not provide an answer');
  });

  it('has "question" as a required parameter', () => {
    const tool = new AskUserClarificationTool(() => Promise.resolve(''));
    expect(tool.parameters.required).toContain('question');
  });
});
