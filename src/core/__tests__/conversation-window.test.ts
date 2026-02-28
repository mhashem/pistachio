import { describe, it, expect, vi } from 'vitest';
import type { LanguageModel, ModelMessage } from 'ai';
import { MockLanguageModelV3 } from 'ai/test';
import { ConversationWindow } from '../conversation-window.js';

vi.mock('../logger.js', () => ({
  logger: {
    debug: vi.fn(),
    info: vi.fn(),
    error: vi.fn(),
    warn: vi.fn(),
  },
}));

function createSummaryModel(
  summaryText: string = 'Summary of previous conversation.',
): LanguageModel {
  return new MockLanguageModelV3({
    doGenerate: async () =>
      ({
        content: [{ type: 'text', text: summaryText }],
        finishReason: { unified: 'stop', raw: undefined },
        usage: { inputTokens: 100, outputTokens: 50 },
        warnings: [],
      }) as any,
    doStream: async () => ({ stream: null, warnings: [] }) as any,
  }) as LanguageModel;
}

function makeMessages(count: number): ModelMessage[] {
  const msgs: ModelMessage[] = [];
  for (let i = 0; i < count; i++) {
    msgs.push({ role: 'user', content: `User message ${i + 1}` });
    msgs.push({ role: 'assistant', content: `Assistant response ${i + 1}` });
  }
  return msgs;
}

describe('ConversationWindow', () => {
  it('returns empty summary initially', () => {
    const window = new ConversationWindow();
    expect(window.getSummary()).toBe('');
  });

  it('does not summarize when messages fit in window', async () => {
    const window = new ConversationWindow();
    const messages = makeMessages(5); // 10 messages = 10 groups

    const summary = await window.summarizeOldTurns(
      messages,
      { recentWindowSize: 10 },
      createSummaryModel(),
    );
    expect(summary).toBe('');
  });

  it('summarizes old turns when messages exceed window', async () => {
    const window = new ConversationWindow();
    const messages = makeMessages(15); // 30 messages = 30 groups
    const model = createSummaryModel('Summarized 20 old messages.');

    const summary = await window.summarizeOldTurns(messages, { recentWindowSize: 10 }, model);
    expect(summary).toBe('Summarized 20 old messages.');
  });

  it('incremental summarization merges with existing summary', async () => {
    const window = new ConversationWindow();

    // First compaction
    const messages1 = makeMessages(15);
    await window.summarizeOldTurns(
      messages1,
      { recentWindowSize: 10 },
      createSummaryModel('First summary.'),
    );
    expect(window.getSummary()).toBe('First summary.');

    // Second compaction — should merge with existing
    const messages2 = makeMessages(20);
    await window.summarizeOldTurns(
      messages2,
      { recentWindowSize: 10 },
      createSummaryModel('Merged incremental summary.'),
    );
    expect(window.getSummary()).toBe('Merged incremental summary.');
  });

  it('toMessages returns all messages when no summary exists', () => {
    const window = new ConversationWindow();
    const messages = makeMessages(5);

    const result = window.toMessages(messages, { recentWindowSize: 10 });
    expect(result.length).toBe(10); // all messages kept
  });

  it('toMessages prepends summary stub when summary exists', async () => {
    const window = new ConversationWindow();
    const messages = makeMessages(15);

    await window.summarizeOldTurns(
      messages,
      { recentWindowSize: 10 },
      createSummaryModel('Test summary.'),
    );
    const result = window.toMessages(messages, { recentWindowSize: 10 });

    // Should have: 2 summary stub messages + 10 recent messages = 12
    expect(result.length).toBe(12);
    expect((result[0] as any).role).toBe('user');
    expect((result[0] as any).content).toContain('compacted');
    expect((result[1] as any).role).toBe('assistant');
    expect((result[1] as any).content).toContain('context');
  });

  it('empty messages produce no-op', async () => {
    const window = new ConversationWindow();

    const summary = await window.summarizeOldTurns(
      [],
      { recentWindowSize: 10 },
      createSummaryModel(),
    );
    expect(summary).toBe('');
  });

  it('respects custom recentWindowSize', () => {
    const window = new ConversationWindow();
    const messages = makeMessages(10); // 20 groups

    // Window of 5 = keep last 5
    const result = window.toMessages(messages, { recentWindowSize: 5 });
    expect(result.length).toBe(5); // no summary, just last 5 groups
  });

  it('handles tool-call groups as atomic units', () => {
    const window = new ConversationWindow();
    const messages: ModelMessage[] = [
      { role: 'user', content: 'Do something' },
      {
        role: 'assistant',
        content: [
          { type: 'text', text: 'Let me help.' },
          { type: 'tool-call', toolCallId: 'tc1', toolName: 'read_file', input: {} },
        ],
      } as any,
      {
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolCallId: 'tc1',
            toolName: 'read_file',
            output: { type: 'text', value: 'file content' },
          },
        ],
      } as any,
      { role: 'user', content: 'Thanks' },
      { role: 'assistant', content: 'You are welcome.' },
    ];

    // Groups: [user], [assistant+tool] (2 msgs), [user], [assistant] = 4 groups
    // With recentWindowSize: 3, keep last 3 groups = [assistant+tool](2 msgs), [user], [assistant]
    const result = window.toMessages(messages, { recentWindowSize: 3 });
    // 3 groups, but tool group has 2 messages: 2 + 1 + 1 = 4 messages
    expect(result.length).toBe(4);
  });
});
