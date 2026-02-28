/**
 * Sprint 5 — Relevance-weighted pruning tests.
 *
 * Covers scoredPruneMessages():
 *   - No pruning needed when messages fit
 *   - First user message survives pruning even when oldest
 *   - Large tool outputs dropped before short user messages
 *   - Error-containing results score higher than plain file reads
 *   - System message always preserved
 */
import { describe, expect, it, vi } from 'vitest';
import { TokenManager } from '../token-manager.js';
import type { Message } from '../../types/provider.js';

vi.mock('../logger.js', () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

function makeMessage(role: string, content: string, extra?: Partial<Message>): Message {
  return { role: role as any, content, ...extra } as Message;
}

function makeToolCallGroup(assistantContent: string, toolResult: string): Message[] {
  return [
    makeMessage('assistant', assistantContent, {
      tool_calls: [{ id: 'tc1', name: 'test', arguments: '{}' }],
    }),
    makeMessage('tool', toolResult),
  ];
}

describe('scoredPruneMessages', () => {
  const tm = new TokenManager();

  it('returns all messages when they fit within budget', () => {
    const messages: Message[] = [
      makeMessage('system', 'You are helpful.'),
      makeMessage('user', 'Hello'),
      makeMessage('assistant', 'Hi there!'),
    ];

    const result = tm.scoredPruneMessages(messages, 100_000);
    expect(result).toHaveLength(3);
    expect(result[0].role).toBe('system');
  });

  it('preserves system message always', () => {
    const system = makeMessage('system', 'System prompt '.repeat(100));
    const messages: Message[] = [
      system,
      makeMessage('user', 'Old message'),
      makeMessage('assistant', 'Old response'),
      makeMessage('user', 'New message'),
      makeMessage('assistant', 'New response'),
    ];

    // Very tight budget — system + maybe one group
    const tokens = tm.countMessagesTokens([system]) + 50;
    const result = tm.scoredPruneMessages(messages, tokens);
    expect(result[0].role).toBe('system');
    expect(result[0].content).toBe(system.content);
  });

  it('preserves first user message group even when oldest', () => {
    const messages: Message[] = [
      makeMessage('system', 'System'),
      makeMessage('user', 'Original task instruction'), // Must survive
      makeMessage('assistant', 'Understanding...'),
      makeMessage('user', 'Follow-up 1'),
      makeMessage('assistant', 'Response 1'),
      makeMessage('user', 'Follow-up 2'),
      makeMessage('assistant', 'Response 2'),
    ];

    // Budget fits system + ~2-3 groups only
    const systemTokens = tm.countMessagesTokens([messages[0]]);
    const firstGroupTokens = tm.countMessagesTokens([messages[1]]);
    const budget = systemTokens + firstGroupTokens + 30; // very tight

    const result = tm.scoredPruneMessages(messages, budget);
    const contents = result.map((m) => m.content);
    expect(contents).toContain('Original task instruction');
  });

  it('drops large tool output before short user messages', { timeout: 30_000 }, () => {
    const bigToolOutput = 'x'.repeat(5000); // Large tool result
    const messages: Message[] = [
      makeMessage('system', 'System'),
      makeMessage('user', 'Important user instruction'),
      ...makeToolCallGroup('Running large query', bigToolOutput),
      makeMessage('user', 'Short follow-up'),
      makeMessage('assistant', 'Short answer'),
    ];

    // Budget cannot fit everything
    const totalTokens = tm.countMessagesTokens(messages);
    const budget = Math.floor(totalTokens * 0.4); // 40% of total — must drop something

    const result = tm.scoredPruneMessages(messages, budget);

    // Large tool output should be dropped (length penalty) before user messages
    const hasLargeOutput = result.some((m) => m.content === bigToolOutput);
    const hasUserInstruction = result.some((m) => m.content === 'Important user instruction');

    expect(hasLargeOutput).toBe(false);
    expect(hasUserInstruction).toBe(true);
  });

  it('error-containing results score higher than plain reads', () => {
    const messages: Message[] = [
      makeMessage('system', 'System'),
      makeMessage('user', 'Fix the bug'),
      ...makeToolCallGroup('Read file', 'const x = 1;\nconst y = 2;\n'.repeat(200)),
      ...makeToolCallGroup('Run tests', 'Error: Test failed at line 42\nExpected true, got false'),
      makeMessage('user', 'Recent instruction'),
    ];

    // Budget allows system + 2 of the 4 non-system groups
    const totalTokens = tm.countMessagesTokens(messages);
    const budget = Math.floor(totalTokens * 0.55);

    const result = tm.scoredPruneMessages(messages, budget);
    const allContent = result.map((m) => m.content).join(' ');

    // Error-containing result should survive over plain file content
    expect(allContent).toContain('Error: Test failed');
  });

  it('maintains original message order after pruning', () => {
    const messages: Message[] = [
      makeMessage('system', 'System'),
      makeMessage('user', 'First'),
      makeMessage('assistant', 'A response'),
      makeMessage('user', 'Second'),
      makeMessage('assistant', 'Another response'),
      makeMessage('user', 'Third'),
      makeMessage('assistant', 'Last response'),
    ];

    // Drop some but keep order
    const totalTokens = tm.countMessagesTokens(messages);
    const budget = Math.floor(totalTokens * 0.7);

    const result = tm.scoredPruneMessages(messages, budget);

    // Check order is preserved
    const userMessages = result.filter((m) => m.role === 'user');
    for (let i = 1; i < userMessages.length; i++) {
      const prevIdx = result.indexOf(userMessages[i - 1]);
      const currIdx = result.indexOf(userMessages[i]);
      expect(currIdx).toBeGreaterThan(prevIdx);
    }
  });
});
