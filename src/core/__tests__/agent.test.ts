import { describe, expect, it, vi } from 'vitest';
import { AgentCoreV2 } from '../agent.js';
import { ContextOverflowError } from '../errors.js';
import { LLMStream } from '../llm-stream.js';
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
            { type: 'text-start' as const, id: 't' },
            { type: 'text-delta' as const, id: 't', delta: text },
            { type: 'text-end' as const, id: 't' },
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
            { type: 'text-start' as const, id: 't' },
            { type: 'text-delta' as const, id: 't', delta: finalText },
            { type: 'text-end' as const, id: 't' },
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

  it('streamChat surfaces an API error after saving the steps that already ran', async () => {
    let calls = 0;
    const usage = { inputTokens: 10, outputTokens: 5 };
    const model = new MockLanguageModelV3({
      doStream: async () => {
        const chunks =
          ++calls === 1
            ? [
                {
                  type: 'tool-call',
                  toolCallId: 'c1',
                  toolName: 'test_tool',
                  input: '{"arg":"x"}',
                },
                { type: 'finish', finishReason: { unified: 'tool-calls', raw: undefined }, usage },
              ]
            : [{ type: 'error', error: new Error('Overloaded') }];
        return { stream: simulateReadableStream({ chunks: chunks as any[] }) } as any;
      },
    }) as LanguageModel;
    const tools = {
      test_tool: tool({
        description: 'A test tool',
        inputSchema: jsonSchema({ type: 'object', properties: { arg: { type: 'string' } } }) as any,
        execute: async () => 'done',
      }),
    };
    const agent = new AgentCoreV2(model, { name: 'Test' }, [], tools, { streaming: true });

    await expect(
      (async () => {
        for await (const chunk of agent.streamChat('go')) void chunk;
      })(),
    ).rejects.toThrow('Overloaded');
    expect(agent.getMessages().map((m) => m.role)).toEqual(['user', 'assistant', 'tool']);
  });

  it('abort() ends the running turn without an error', async () => {
    const model = new MockLanguageModelV3({
      doGenerate: ({ abortSignal }: any) =>
        new Promise((_, reject) =>
          abortSignal?.addEventListener('abort', () =>
            reject(Object.assign(new Error('aborted'), { name: 'AbortError' })),
          ),
        ),
    }) as LanguageModel;
    const agent = new AgentCoreV2(model, { name: 'Test' }, [], {});

    const pending = agent.chat('long task');
    setTimeout(() => agent.abort(), 20);

    await expect(pending).resolves.toBe('');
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

  it('compact() replaces history with summary stub + recent window', async () => {
    // Build enough turns to exceed the 10-group recent window
    const responses: string[] = [];
    for (let i = 0; i < 12; i++) responses.push(`Answer ${i + 1}`);
    responses.push('Summary of conversation'); // 13th call = compact summary
    const model = createTextModel(responses);
    const agent = new AgentCoreV2(model, { name: 'Test' }, [], {});

    // Generate 12 turns (= 24 message groups) to exceed the 10-group window
    for (let i = 0; i < 12; i++) {
      await agent.chat(`Question ${i + 1}`);
    }
    const beforeCount = agent.getMessages().length;
    expect(beforeCount).toBeGreaterThan(20);

    const summary = await agent.compact();
    expect(summary).toBe('Summary of conversation');

    // After compaction: 2 summary stub msgs + 10 recent groups (20 msgs) = 22
    const messages = agent.getMessages();
    expect(messages.length).toBeLessThan(beforeCount);
    expect(messages[0].role).toBe('user');
    expect(messages[0].content).toContain('[Context');
  });

  it('compact() reduces token usage after a long conversation', async () => {
    // Build enough turns to exceed window, with long answers
    const responses: string[] = [];
    for (let i = 0; i < 12; i++) responses.push('Long answer '.repeat(200));
    responses.push('Compact summary');
    const model = createTextModel(responses);
    const agent = new AgentCoreV2(model, { name: 'Test' }, [], {});

    for (let i = 0; i < 12; i++) {
      await agent.chat(`Question ${i + 1}`);
    }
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

// ── The agent loop (runTurn) ──────────────────────────────────────────────────

describe('AgentCoreV2 agent loop', () => {
  const usage = { inputTokens: 10, outputTokens: 5 };
  const toolCall = (id: string) =>
    ({
      content: [{ type: 'tool-call', toolCallId: id, toolName: 'work', input: '{}' }],
      finishReason: { unified: 'tool-calls', raw: undefined },
      usage,
      warnings: [],
    }) as any;
  const answer = (text: string) =>
    ({
      content: [{ type: 'text', text }],
      finishReason: { unified: 'stop', raw: undefined },
      usage,
      warnings: [],
    }) as any;
  const workTool = (execute: () => Promise<string>) => ({
    work: tool({
      description: 'does work',
      inputSchema: jsonSchema({ type: 'object', properties: {} }) as any,
      execute,
    }),
  });

  it('does not replay earlier tool calls when a later step fails', async () => {
    // A retry around the whole multi-step call used to re-run step 1's tool 3×.
    let calls = 0;
    const execute = vi.fn().mockResolvedValue('written');
    const model = new MockLanguageModelV3({
      doGenerate: async () => {
        if (++calls === 1) return toolCall('c1');
        throw Object.assign(new Error('Headers Timeout Error'), { status: 503 });
      },
    }) as LanguageModel;
    const agent = new AgentCoreV2(model, { name: 'Test' }, [], workTool(execute));

    await expect(agent.chat('go')).rejects.toThrow('Headers Timeout Error');
    expect(execute).toHaveBeenCalledTimes(1);
    expect(calls).toBe(2);
    // The finished step is kept even though the turn failed.
    expect(agent.getMessages().map((m) => m.role)).toEqual(['user', 'assistant', 'tool']);
  });

  it("keeps going after a tool step even when the provider reports 'stop' (Ollama)", async () => {
    let calls = 0;
    const model = new MockLanguageModelV3({
      doGenerate: async () =>
        ++calls === 1
          ? { ...toolCall('c1'), finishReason: { unified: 'stop', raw: 'stop' } }
          : answer('15'),
    }) as LanguageModel;
    const agent = new AgentCoreV2(
      model,
      { name: 'Test' },
      [],
      workTool(async () => 'file body'),
    );

    expect(await agent.chat('what does shippingCost(7.5) return?')).toBe('15');
    expect(calls).toBe(2);
  });

  it('pauses at the step cap, reports it, and says why', async () => {
    let calls = 0;
    const model = new MockLanguageModelV3({
      doGenerate: async () => toolCall(`c${++calls}`),
    }) as LanguageModel;
    const execute = vi.fn(async () => `result ${Math.random()}`); // differing output: not a loop
    const agent = new AgentCoreV2(model, { name: 'Test' }, [], workTool(execute), { maxSteps: 3 });
    const onMaxStepsReached = vi.fn();
    agent.onMaxStepsReached = onMaxStepsReached;

    const result = await agent.chat('keep working');

    expect(calls).toBe(3);
    expect(onMaxStepsReached).toHaveBeenCalledOnce();
    expect(onMaxStepsReached.mock.calls[0][0]).toMatchObject({ stepCount: 3, maxSteps: 3 });
    expect(result).toMatch(/Stopped after 3 steps: the step limit was reached/);
    expect(agent.wasLastTurnInterrupted()).toBe(true);
  });

  it('hands text typed mid-turn to the model before its next step', async () => {
    const prompts: any[] = [];
    let agent!: AgentCoreV2;
    const model = new MockLanguageModelV3({
      doGenerate: async ({ prompt }: any) => {
        prompts.push(prompt);
        return prompts.length === 1 ? toolCall('c1') : answer('done');
      },
    }) as LanguageModel;
    agent = new AgentCoreV2(
      model,
      { name: 'Test' },
      [],
      workTool(async () => {
        agent.enqueue('also update the README');
        return 'ok';
      }),
    );

    const result = await agent.chat('fix the bug');

    expect(result).toBe('done');
    const lastMessage = prompts[1].at(-1);
    expect(lastMessage.role).toBe('user');
    expect(JSON.stringify(lastMessage.content)).toContain('also update the README');
  });

  it('stops quietly when aborted mid-turn and keeps the finished step', async () => {
    let calls = 0;
    let agent!: AgentCoreV2;
    const model = new MockLanguageModelV3({
      doStream: async () => {
        if (++calls === 1) {
          return {
            stream: simulateReadableStream({
              chunks: [
                { type: 'tool-call', toolCallId: 'c1', toolName: 'work', input: '{}' },
                { type: 'finish', finishReason: { unified: 'tool-calls', raw: undefined }, usage },
              ] as any[],
            }),
          } as any;
        }
        agent.abort(); // user presses Esc while step 2 is in flight
        return {
          stream: simulateReadableStream({
            chunks: [
              { type: 'text-start', id: 't' },
              { type: 'text-delta', id: 't', delta: 'never shown' },
              { type: 'finish', finishReason: { unified: 'stop', raw: undefined }, usage },
            ] as any[],
            chunkDelayInMs: 20,
          }),
        } as any;
      },
    }) as LanguageModel;
    agent = new AgentCoreV2(
      model,
      { name: 'Test' },
      [],
      workTool(async () => 'ok'),
      {
        streaming: true,
      },
    );

    let text = '';
    for await (const chunk of agent.streamChat('go')) text += chunk;

    expect(text).toBe('');
    expect(agent.wasLastTurnInterrupted()).toBe(true);
    expect(agent.getMessages().map((m) => m.role)).toEqual(['user', 'assistant', 'tool']);
  });

  it('checks the context between steps, not only when the turn starts', async () => {
    let calls = 0;
    const model = new MockLanguageModelV3({
      doGenerate: async () => (++calls === 1 ? toolCall('c1') : answer('done')),
    }) as LanguageModel;
    let agent!: AgentCoreV2;
    const usagePct = vi.fn(() => 0.1);
    agent = new AgentCoreV2(
      model,
      { name: 'Test' },
      [],
      workTool(async () => {
        usagePct.mockReturnValue(0.95); // a big tool result fills the window mid-turn
        return 'big result';
      }),
    );
    vi.spyOn(agent, 'getTokenUsagePct').mockImplementation(usagePct);
    const compact = vi.spyOn(agent, 'compact').mockResolvedValue('');

    await agent.chat('go');

    expect(compact).toHaveBeenCalledTimes(1);
  });

  it('sends the history as stored, reasoning parts included', async () => {
    // A per-request round trip through the legacy message format used to drop these.
    const prompts: any[] = [];
    const model = new MockLanguageModelV3({
      doGenerate: async ({ prompt }: any) => {
        prompts.push(prompt);
        if (prompts.length > 1) return answer('done');
        const step = toolCall('c1');
        return { ...step, content: [{ type: 'reasoning', text: 'check the file' }, ...step.content] };
      },
    }) as LanguageModel;
    const agent = new AgentCoreV2(model, { name: 'Test' }, [], workTool(async () => 'ok'));

    await agent.chat('go');

    const assistant = prompts[1].find((m: any) => m.role === 'assistant');
    expect(assistant.content.map((p: any) => p.type)).toEqual(['reasoning', 'tool-call']);
  });

  it('compacts and retries a step that would overflow, keeping less history the second time', async () => {
    const agent = new AgentCoreV2(
      new MockLanguageModelV3({ doGenerate: async () => answer('unused') }) as LanguageModel,
      { name: 'Test' },
      [],
      {},
    );
    const compact = vi.spyOn(agent, 'compact').mockResolvedValue('');
    const generate = vi
      .spyOn(LLMStream, 'generate')
      .mockRejectedValueOnce(new ContextOverflowError(200, 100, 'm'))
      .mockRejectedValueOnce(new ContextOverflowError(150, 100, 'm'))
      .mockResolvedValueOnce({
        text: 'fits now',
        responseMessages: [{ role: 'assistant', content: 'fits now' }],
        finishReason: 'stop',
        loopDetected: false,
        stepCount: 1,
      } as any);

    expect(await agent.chat('go')).toBe('fits now');
    expect(compact.mock.calls).toEqual([
      [undefined, 10],
      [undefined, 2],
    ]);
    generate.mockRestore();
  });
});
