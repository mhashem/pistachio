import { describe, expect, it, vi } from 'vitest';
import { AgentCoreV2 } from '../agent.js';
import type { LanguageModel } from 'ai';
import { jsonSchema, tool } from 'ai';
import { MockLanguageModelV3, simulateReadableStream } from 'ai/test';

vi.mock('../logger.js', () => ({
  logger: {
    debug: vi.fn(),
    info: vi.fn(),
    error: vi.fn(),
    warn: vi.fn(),
  },
}));

function createTextModel(responses: string[]): LanguageModel {
  let callIndex = 0;
  return new MockLanguageModelV3({
    doGenerate: async () => {
      const text = responses[callIndex++] || 'default response';
      return {
        content: [{ type: 'text', text }],
        finishReason: { unified: 'stop', raw: undefined },
        usage: { inputTokens: 10, outputTokens: 5 },
        warnings: [],
      } as any;
    },
    doStream: async () => {
      const text = responses[callIndex++] || 'default response';
      return {
        stream: simulateReadableStream({
          chunks: [
            { type: 'text-delta' as const, delta: text },
            {
              type: 'finish' as const,
              finishReason: { unified: 'stop' as const, raw: undefined },
              usage: { inputTokens: 10, outputTokens: 5 },
            },
          ] as any[],
          chunkDelayInMs: 5,
        }),
        warnings: [],
      } as any;
    },
  }) as LanguageModel;
}

function createToolCallingModel(
  toolCallName: string,
  toolCallArgs: Record<string, any>,
  finalText: string,
): LanguageModel {
  let callIndex = 0;
  return new MockLanguageModelV3({
    doGenerate: async () => {
      callIndex++;
      if (callIndex === 1) {
        return {
          content: [
            {
              type: 'tool-call',
              toolCallId: `call-${callIndex}`,
              toolName: toolCallName,
              input: JSON.stringify(toolCallArgs),
            },
          ],
          finishReason: { unified: 'tool-calls', raw: undefined },
          usage: { inputTokens: 10, outputTokens: 5 },
          warnings: [],
        } as any;
      }
      return {
        content: [{ type: 'text', text: finalText }],
        finishReason: { unified: 'stop', raw: undefined },
        usage: { inputTokens: 10, outputTokens: 5 },
        warnings: [],
      } as any;
    },
    doStream: async () => {
      callIndex++;
      return {
        stream: simulateReadableStream({
          chunks: [
            { type: 'text-delta' as const, delta: finalText },
            {
              type: 'finish' as const,
              finishReason: { unified: 'stop' as const, raw: undefined },
              usage: { inputTokens: 10, outputTokens: 5 },
            },
          ] as any[],
          chunkDelayInMs: 5,
        }),
        warnings: [],
      } as any;
    },
  }) as LanguageModel;
}

describe('AgentCoreV2', () => {
  it('should handle simple chat response', async () => {
    const model = createTextModel(['Hello there!']);
    const agent = new AgentCoreV2(model, { name: 'Test' }, [], {});

    const response = await agent.chat('Hi');
    expect(response).toBe('Hello there!');
  });

  it('should accumulate messages across turns', async () => {
    const model = createTextModel(['Response 1', 'Response 2']);
    const agent = new AgentCoreV2(model, { name: 'Test' }, [], {});

    await agent.chat('Turn 1');
    await agent.chat('Turn 2');

    const messages = agent.getMessages();
    expect(messages).toContainEqual({ role: 'user', content: 'Turn 1' });
    expect(messages).toContainEqual({ role: 'user', content: 'Turn 2' });
  });

  it('should handle streaming response', async () => {
    const model = createTextModel(['Streamed text']);
    const agent = new AgentCoreV2(model, { name: 'Test' }, [], {});

    let collected = '';
    for await (const chunk of agent.streamChat('Hello')) {
      collected += chunk;
    }

    expect(collected).toBe('Streamed text');
  });

  it('should handle tool calls via maxSteps', async () => {
    const executeFn = vi.fn().mockResolvedValue('Tool result data');
    const model = createToolCallingModel('test_tool', { arg: 'val' }, 'Final answer');

    const tools = {
      test_tool: tool({
        description: 'A test tool',
        inputSchema: jsonSchema({
          type: 'object',
          properties: { arg: { type: 'string' } },
          required: ['arg'],
        }) as any,
        execute: executeFn,
      }),
    };

    const agent = new AgentCoreV2(model, { name: 'Test' }, [], tools);
    const response = await agent.chat('Use the tool');

    expect(executeFn).toHaveBeenCalled();
    expect(response).toBe('Final answer');
  });

  it('should return legacy Message format from getMessages()', async () => {
    const model = createTextModel(['Test response']);
    const agent = new AgentCoreV2(model, { name: 'Test' }, [], {});

    await agent.chat('Hello');

    const messages = agent.getMessages();
    // Should be in legacy format with string content, not content parts
    expect(messages[0]).toEqual({ role: 'user', content: 'Hello' });
    expect(messages[1]).toHaveProperty('role', 'assistant');
    expect(typeof messages[1].content).toBe('string');
  });

  it('loadHistory restores conversation from legacy format', () => {
    const model = createTextModel([]);
    const agent = new AgentCoreV2(model, { name: 'Test' }, [], {});

    agent.loadHistory([
      { role: 'user', content: 'restored question' },
      { role: 'assistant', content: 'restored answer' },
    ]);

    const messages = agent.getMessages();
    expect(messages[0]).toMatchObject({ role: 'user', content: 'restored question' });
    expect(messages[1]).toMatchObject({ role: 'assistant', content: 'restored answer' });
    expect(messages.length).toBe(2);
  });

  it('getTokenUsagePct returns a value between 0 and 1', async () => {
    const model = createTextModel(['Hello there!']);
    const agent = new AgentCoreV2(model, { name: 'Test' }, [], {});

    // Before any messages, usage should be > 0 (system prompt alone uses tokens)
    const emptyPct = agent.getTokenUsagePct();
    expect(emptyPct).toBeGreaterThanOrEqual(0);
    expect(emptyPct).toBeLessThan(1);

    await agent.chat('Hi');
    const afterChatPct = agent.getTokenUsagePct();
    // Should increase after a conversation turn
    expect(afterChatPct).toBeGreaterThan(emptyPct);
    expect(afterChatPct).toBeLessThan(1);
  });

  it('compact() replaces history with a 2-message summary stub', async () => {
    // First model call → chat response, second → compact summary
    const model = createTextModel(['First answer', 'Summary of conversation']);
    const agent = new AgentCoreV2(model, { name: 'Test' }, [], {});

    await agent.chat('What is the capital of France?');
    expect(agent.getMessages().length).toBeGreaterThan(1);

    const summary = await agent.compact();
    expect(summary).toBe('Summary of conversation');

    // After compaction, history is exactly 2 messages (stub user + assistant)
    const messages = agent.getMessages();
    expect(messages.length).toBe(2);
    expect(messages[0].role).toBe('user');
    expect(messages[0].content).toContain('[Context');
    expect(messages[1].role).toBe('assistant');
  });

  it('compact() reduces token usage after a long conversation', async () => {
    const model = createTextModel(['Long answer '.repeat(200), 'Compact summary']);
    const agent = new AgentCoreV2(model, { name: 'Test' }, [], {});

    await agent.chat('Tell me a very long story');
    const beforePct = agent.getTokenUsagePct();

    await agent.compact();
    const afterPct = agent.getTokenUsagePct();

    expect(afterPct).toBeLessThan(beforePct);
  });

  it('should return fallback when no content generated', async () => {
    const model = new MockLanguageModelV3({
      doGenerate: async () =>
        ({
          content: [],
          finishReason: { unified: 'stop', raw: undefined },
          usage: { inputTokens: 5, outputTokens: 0 },
          warnings: [],
        }) as any,
    }) as LanguageModel;

    const agent = new AgentCoreV2(model, { name: 'Test' }, [], {});
    const response = await agent.chat('Empty response trigger');

    expect(response).toBe("I'm not sure how to respond to that.");
  });

  it('injectSyntheticContext adds a user message to history', async () => {
    const model = createTextModel(['Response']);
    const agent = new AgentCoreV2(model, { name: 'Test' }, [], {});

    await agent.chat('Initial message');
    agent.injectSyntheticContext('SYSTEM NOTICE: You are stuck.');

    const messages = agent.getMessages();
    const syntheticMsg = messages.find((m) => m.content.includes('SYSTEM NOTICE'));
    expect(syntheticMsg).toBeDefined();
    expect(syntheticMsg!.role).toBe('user');
  });
});
