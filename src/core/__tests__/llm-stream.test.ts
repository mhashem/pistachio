import { describe, expect, it, vi } from 'vitest';
import type { LanguageModel } from 'ai';
import { jsonSchema, tool } from 'ai';
import { MockLanguageModelV3, simulateReadableStream } from 'ai/test';
import { LLMStream } from '../llm-stream.js';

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

// AI SDK requires at least one user message
const baseInput = {
  system: 'You are a test agent.',
  messages: [{ role: 'user' as const, content: 'Hello' }],
  tools: {} as any,
  maxSteps: 5,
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

  it('increments stepCount for each step taken', async () => {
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
    expect(result.stepCount).toBeGreaterThan(0);
    expect(executeFn).toHaveBeenCalled();
    expect(result.text).toBe('Final answer');
  });

  it('does not fire onReasoning when model returns no reasoning', async () => {
    // MockLanguageModelV3 does not pipe reasoning through generateText result,
    // so onReasoning should not be called for standard (non-thinking) models.
    const model = makeTextModel(['answer']);
    const onReasoning = vi.fn();
    await LLMStream.generate({ ...baseInput, model, onReasoning });
    expect(onReasoning).not.toHaveBeenCalled();
  });

  it('fires onMaxStepsReached with StepLimitSummary when finishReason is "length"', async () => {
    const model = new MockLanguageModelV3({
      doGenerate: async () =>
        ({
          content: [{ type: 'text', text: 'partial' }],
          finishReason: { unified: 'length', raw: undefined },
          usage: { inputTokens: 10, outputTokens: 5 },
          warnings: [],
        }) as any,
    }) as LanguageModel;

    const onMaxStepsReached = vi.fn();
    await LLMStream.generate({ ...baseInput, model, onMaxStepsReached });
    expect(onMaxStepsReached).toHaveBeenCalledOnce();

    const summary = onMaxStepsReached.mock.calls[0][0];
    expect(summary).toHaveProperty('stepCount');
    expect(summary).toHaveProperty('maxSteps', baseInput.maxSteps);
    expect(summary).toHaveProperty('loopDetected', false);
    expect(summary).toHaveProperty('finishReason', 'length');
    expect(summary).toHaveProperty('stepLog');
    expect(Array.isArray(summary.stepLog)).toBe(true);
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

  it('fires onMaxStepsReached with StepLimitSummary when finishReason is "length"', async () => {
    const model = new MockLanguageModelV3({
      doStream: async () =>
        ({
          stream: simulateReadableStream({
            chunks: [
              // Must include at least one text-delta or AI SDK throws AI_NoOutputGeneratedError
              { type: 'text-delta' as const, delta: '' },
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

    const onMaxStepsReached = vi.fn();
    for await (const chunk of LLMStream.stream({ ...baseInput, model, onMaxStepsReached })) {
      void chunk;
    }
    expect(onMaxStepsReached).toHaveBeenCalledOnce();

    const summary = onMaxStepsReached.mock.calls[0][0];
    expect(summary).toHaveProperty('stepCount');
    expect(summary).toHaveProperty('maxSteps', baseInput.maxSteps);
    expect(summary).toHaveProperty('loopDetected', false);
    expect(summary).toHaveProperty('finishReason', 'length');
    expect(summary).toHaveProperty('stepLog');
    expect(Array.isArray(summary.stepLog)).toBe(true);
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
