import { describe, expect, it, vi } from 'vitest';
import type { LanguageModel } from 'ai';
import { jsonSchema, tool } from 'ai';
import { MockLanguageModelV3, simulateReadableStream } from 'ai/test';
import { LLMStream, makeStepHandler } from '../llm-stream.js';

vi.mock('../logger.js', () => ({
  logger: {
    debug: vi.fn(),
    info: vi.fn(),
    error: vi.fn(),
    warn: vi.fn(),
  },
}));

// ── Model factories ───────────────────────────────────────────────────────────

function makeTextModel(responses: string[]): LanguageModel {
  let i = 0;
  return new MockLanguageModelV3({
    doGenerate: async () =>
      ({
        content: [{ type: 'text', text: responses[i++] ?? 'default' }],
        finishReason: { unified: 'stop', raw: undefined },
        usage: { inputTokens: 10, outputTokens: 5 },
        warnings: [],
      }) as any,
    doStream: async () => {
      const text = responses[i++] ?? 'default';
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

function makeToolCallingModel(
  toolName: string,
  toolArgs: Record<string, any>,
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
              toolName,
              input: JSON.stringify(toolArgs),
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

// AI SDK requires at least one user message
const baseInput = {
  system: 'You are a test agent.',
  messages: [{ role: 'user' as const, content: 'Hello' }],
  tools: {} as any,
  turn: 1,
};

// ── LLMStream.generate ────────────────────────────────────────────────────────

describe('LLMStream.generate', () => {
  it('returns text from the model', async () => {
    const model = makeTextModel(['Hello world']);
    const result = await LLMStream.generate({ ...baseInput, model });
    expect(result.text).toBe('Hello world');
  });

  it('returns responseMessages after generation', async () => {
    const model = makeTextModel(['reply']);
    const result = await LLMStream.generate({ ...baseInput, model });
    expect(Array.isArray(result.responseMessages)).toBe(true);
    expect(result.responseMessages.length).toBeGreaterThan(0);
  });

  it('sets finishReason to "stop" on normal completion', async () => {
    const model = makeTextModel(['done']);
    const result = await LLMStream.generate({ ...baseInput, model });
    expect(result.finishReason).toBe('stop');
  });

  it('runs exactly one step: the model request and the tools it calls', async () => {
    // The agent loop (AgentCoreV2.runTurn) decides whether to take another step.
    const executeFn = vi.fn().mockResolvedValue('tool result');
    const model = makeToolCallingModel('test_tool', { arg: 'val' }, 'Final answer');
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
    const result = await LLMStream.generate({ ...baseInput, model, tools });
    expect(result.stepCount).toBe(1);
    expect(result.finishReason).toBe('tool-calls');
    expect(executeFn).toHaveBeenCalledTimes(1);
    expect(result.responseMessages.map((m) => m.role)).toEqual(['assistant', 'tool']);
  });

  it('counts steps across calls that share a stepHandler', async () => {
    const steps = makeStepHandler(1, undefined, undefined, 10);
    await LLMStream.generate({ ...baseInput, model: makeTextModel(['a']), stepHandler: steps });
    await LLMStream.generate({ ...baseInput, model: makeTextModel(['b']), stepHandler: steps });
    expect(steps.getStepCount()).toBe(2);
  });

  it('does not fire onReasoning when model returns no reasoning', async () => {
    // MockLanguageModelV3 does not pipe reasoning through generateText result,
    // so onReasoning should not be called for standard (non-thinking) models.
    const model = makeTextModel(['answer']);
    const onReasoning = vi.fn();
    await LLMStream.generate({ ...baseInput, model, onReasoning });
    expect(onReasoning).not.toHaveBeenCalled();
  });

  it('reports finishReason "length" when the output was cut off', async () => {
    const model = new MockLanguageModelV3({
      doGenerate: async () =>
        ({
          content: [{ type: 'text', text: 'partial' }],
          finishReason: { unified: 'length', raw: undefined },
          usage: { inputTokens: 10, outputTokens: 5 },
          warnings: [],
        }) as any,
    }) as LanguageModel;

    const result = await LLMStream.generate({ ...baseInput, model });
    expect(result.finishReason).toBe('length');
    expect(result.text).toBe('partial');
  });

  it('loopDetected is false on normal completion', async () => {
    const model = makeTextModel(['ok']);
    const result = await LLMStream.generate({ ...baseInput, model });
    expect(result.loopDetected).toBe(false);
  });
});

// ── LLMStream.stream ──────────────────────────────────────────────────────────

describe('LLMStream.stream', () => {
  it('yields text chunks from the model', async () => {
    const model = makeTextModel(['streamed text']);
    const chunks: string[] = [];
    for await (const chunk of LLMStream.stream({ ...baseInput, model })) {
      chunks.push(chunk);
    }
    expect(chunks.join('')).toBe('streamed text');
  });

  it('fires onComplete after the stream ends', async () => {
    const model = makeTextModel(['done']);
    const onComplete = vi.fn();
    for await (const chunk of LLMStream.stream({ ...baseInput, model, onComplete })) {
      void chunk;
    }
    expect(onComplete).toHaveBeenCalledOnce();
    const meta = onComplete.mock.calls[0][0];
    expect(meta).toHaveProperty('responseMessages');
    expect(meta).toHaveProperty('finishReason');
    expect(meta).toHaveProperty('loopDetected');
    expect(meta).toHaveProperty('stepCount');
  });

  it('onComplete receives well-shaped StreamMeta', async () => {
    const model = makeTextModel(['hello']);
    let capturedMeta: any;
    for await (const chunk of LLMStream.stream({
      ...baseInput,
      model,
      onComplete: (m) => {
        capturedMeta = m;
      },
    })) {
      void chunk;
    }
    // Verify shape — MockLanguageModelV3 streaming may return empty responseMessages
    // but the object itself must have all required fields.
    expect(capturedMeta).toHaveProperty('responseMessages');
    expect(Array.isArray(capturedMeta.responseMessages)).toBe(true);
    expect(capturedMeta).toHaveProperty('finishReason', 'stop');
    expect(capturedMeta).toHaveProperty('loopDetected', false);
    expect(capturedMeta).toHaveProperty('stepCount');
  });

  it('reports finishReason "length" when the output was cut off', async () => {
    const model = new MockLanguageModelV3({
      doStream: async () =>
        ({
          stream: simulateReadableStream({
            chunks: [
              // Must include at least one text-delta or AI SDK throws AI_NoOutputGeneratedError
              { type: 'text-start' as const, id: 't' },
              { type: 'text-delta' as const, id: 't', delta: '' },
              { type: 'text-end' as const, id: 't' },
              {
                type: 'finish' as const,
                finishReason: { unified: 'length' as const, raw: undefined },
                usage: { inputTokens: 10, outputTokens: 0 },
              },
            ] as any[],
            chunkDelayInMs: 5,
          }),
          warnings: [],
        }) as any,
    }) as LanguageModel;

    let meta: any;
    for await (const chunk of LLMStream.stream({
      ...baseInput,
      model,
      onComplete: (m) => (meta = m),
    })) {
      void chunk;
    }
    expect(meta.finishReason).toBe('length');
  });

  it('parallel init resolves providerId and modelId without error', async () => {
    // Verifies resolveCallContext doesn't throw on a real MockLanguageModelV3
    const model = makeTextModel(['ok']);
    const chunks: string[] = [];
    // If parallel init throws, this would reject
    await expect(
      (async () => {
        for await (const chunk of LLMStream.stream({ ...baseInput, model })) {
          chunks.push(chunk);
        }
      })(),
    ).resolves.toBeUndefined();
  });
});

// ── Provider options ──────────────────────────────────────────────────────────

describe('LLMStream — Ollama context size', () => {
  async function sentProviderOptions(modelId: string) {
    let sent: any;
    const model = new MockLanguageModelV3({
      provider: 'ollama.responses',
      modelId,
      doGenerate: async (options: any) => {
        sent = options.providerOptions;
        return {
          content: [{ type: 'text', text: 'ok' }],
          finishReason: { unified: 'stop', raw: undefined },
          usage: { inputTokens: 10, outputTokens: 5 },
          warnings: [],
        } as any;
      },
    }) as LanguageModel;
    await LLMStream.generate({ ...baseInput, model });
    return sent;
  }

  it('asks a local Ollama model for its registry context instead of the 4K server default', async () => {
    expect((await sentProviderOptions('qwen3:8b'))?.ollama?.options?.num_ctx).toBe(32_768);
  });

  it('leaves Ollama cloud models alone', async () => {
    expect(await sentProviderOptions('qwen3-coder:480b-cloud')).toBeUndefined();
  });
});

// ── LLMStream.stream — errors and cancellation ────────────────────────────────

describe('LLMStream.stream — errors and cancellation', () => {
  const usage = { inputTokens: 10, outputTokens: 5 };

  const streamOf = (chunks: any[]) =>
    new MockLanguageModelV3({
      doStream: async () => ({ stream: simulateReadableStream({ chunks }) }) as any,
    }) as LanguageModel;

  async function run(input: Parameters<typeof LLMStream.stream>[0]) {
    let meta: any;
    for await (const chunk of LLMStream.stream({ ...input, onComplete: (m) => (meta = m) })) {
      void chunk;
    }
    return meta;
  }

  it('reports an API error part instead of swallowing it', async () => {
    const model = streamOf([
      { type: 'text-start', id: 't' },
      { type: 'text-delta', id: 't', delta: 'partial' },
      { type: 'error', error: new Error('Overloaded') },
    ]);

    const meta = await run({ ...baseInput, model });

    expect(meta.error?.message).toBe('Overloaded');
    // The SDK closes the step with the text produced before the error; it is kept.
    expect(meta.responseMessages.map((m: any) => m.role)).toEqual(['assistant']);
  });

  it('reports an error in the first request with no messages', async () => {
    const model = new MockLanguageModelV3({
      doStream: async () => {
        throw new Error('Unauthorized');
      },
    }) as LanguageModel;

    const meta = await run({ ...baseInput, model });

    expect(meta.error?.message).toBe('Unauthorized');
    expect(meta.responseMessages).toEqual([]);
  });

  it('ends quietly on abort and marks the step interrupted', async () => {
    const ac = new AbortController();
    const model = new MockLanguageModelV3({
      doStream: async () => {
        ac.abort(); // the user cancels while the request is in flight
        return {
          stream: simulateReadableStream({
            chunks: [
              { type: 'text-start', id: 't' },
              { type: 'text-delta', id: 't', delta: 'never shown' },
              { type: 'finish', finishReason: { unified: 'stop', raw: undefined }, usage },
            ],
            chunkDelayInMs: 20,
          }),
        } as any;
      },
    }) as LanguageModel;

    const meta = await run({ ...baseInput, model, abortSignal: ac.signal });

    expect(meta.interrupted).toBe(true);
    expect(meta.error).toBeUndefined();
    expect(meta.responseMessages).toEqual([]);
  });
});
