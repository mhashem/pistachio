import { describe, expect, it } from 'vitest';
import { generateText, jsonSchema, streamText, tool, wrapLanguageModel } from 'ai';
import { MockLanguageModelV3, simulateReadableStream } from 'ai/test';
import { ProviderTransform, toolCallsInText } from '../transform.js';

// ── ProviderTransform.options ─────────────────────────────────────────────────

describe('ProviderTransform.options', () => {
  it('leaves anthropic on its model defaults', () => {
    expect(ProviderTransform.options('anthropic')).toEqual({});
  });

  it('returns temperature=0.8 for gemini', () => {
    expect(ProviderTransform.options('gemini')).toEqual({ temperature: 0.8 });
  });

  it('leaves ollama on its model defaults', () => {
    expect(ProviderTransform.options('ollama')).toEqual({});
  });

  it('returns empty object for openai', () => {
    expect(ProviderTransform.options('openai')).toEqual({});
  });

  it('returns empty object for unknown provider', () => {
    expect(ProviderTransform.options('unknown')).toEqual({});
  });
});

// ── ProviderTransform.createMiddleware ────────────────────────────────────────

describe('ProviderTransform.createMiddleware', () => {
  it('returns a middleware object for anthropic', () => {
    const mw = ProviderTransform.createMiddleware('anthropic');
    expect(mw).not.toBeNull();
    expect(mw).toHaveProperty('specificationVersion', 'v3');
    expect(mw).toHaveProperty('transformParams');
  });

  it('returns null for openai', () => {
    expect(ProviderTransform.createMiddleware('openai')).toBeNull();
  });

  it('returns null for gemini', () => {
    expect(ProviderTransform.createMiddleware('gemini')).toBeNull();
  });

  it('returns null for unknown provider', () => {
    expect(ProviderTransform.createMiddleware('unknown')).toBeNull();
  });
});

// ── Ollama middleware ──────────────────────────────────────────────────────────

describe('Ollama middleware', () => {
  const ollama = ProviderTransform.createMiddleware('ollama')!;
  const usage = {
    inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
    outputTokens: { total: 2, text: 2, reasoning: 0 },
  };
  const finish = { type: 'finish', finishReason: { unified: 'stop', raw: 'stop' }, usage };
  const streaming = (parts: unknown[], wrap = true) => {
    const model = new MockLanguageModelV3({
      doStream: async () => ({ stream: simulateReadableStream({ chunks: parts as any }) }),
    });
    return wrap ? wrapLanguageModel({ model, middleware: ollama }) : model;
  };
  const errorsAndText = async (result: ReturnType<typeof streamText>) => {
    const errors: unknown[] = [];
    for await (const part of result.fullStream) if (part.type === 'error') errors.push(part.error);
    return { text: await result.text, errors };
  };

  // What ollama-ai-provider-v2 emits when Ollama's final chunk carries text: the text part is
  // closed first, then the late delta arrives.
  const lateText = [
    { type: 'text-start', id: 't' },
    { type: 'text-delta', id: 't', delta: 'The tests ' },
    { type: 'text-end', id: 't' },
    { type: 'text-delta', id: 't', delta: 'pass.' },
    finish,
  ];

  it('reproduces the provider bug without it', async () => {
    const result = streamText({
      model: streaming(lateText, false),
      prompt: 'hi',
      onError: () => {},
    });
    expect((await errorsAndText(result)).errors).toEqual(['text part t not found']);
  });

  it('keeps the text part open for the late delta', async () => {
    const result = streamText({ model: streaming(lateText), prompt: 'hi', onError: () => {} });
    expect(await errorsAndText(result)).toEqual({ text: 'The tests pass.', errors: [] });
  });

  // qwen3-coder output that Ollama's parser left as text (eval run, 2026-10-01).
  const writtenCall =
    'I need to examine the pricing.ts file.\n\n<function=read_file>\n<parameter=path>\nsrc/pricing.ts\n</parameter>\n</function>\n</tool_call>';
  const readFile = (calls: unknown[]) =>
    tool({
      inputSchema: jsonSchema({ type: 'object', properties: { path: { type: 'string' } } }),
      execute: async (input) => {
        calls.push(input);
        return 'file body';
      },
    });

  it('runs a tool call the model wrote as text (streaming)', async () => {
    const calls: unknown[] = [];
    const model = streaming([
      { type: 'text-start', id: 't' },
      { type: 'text-delta', id: 't', delta: writtenCall },
      { type: 'text-end', id: 't' },
      finish,
    ]);
    const result = streamText({ model, prompt: 'hi', tools: { read_file: readFile(calls) } });
    expect(await result.finishReason).toBe('tool-calls');
    expect(calls).toEqual([{ path: 'src/pricing.ts' }]);
  });

  it('runs a tool call the model wrote as text (blocking)', async () => {
    const calls: unknown[] = [];
    const model = wrapLanguageModel({
      model: new MockLanguageModelV3({
        doGenerate: async () => ({
          content: [{ type: 'text', text: writtenCall }],
          finishReason: { unified: 'stop', raw: 'stop' },
          usage,
          warnings: [],
        }),
      }),
      middleware: ollama,
    });
    await generateText({ model, prompt: 'hi', tools: { read_file: readFile(calls) } });
    expect(calls).toEqual([{ path: 'src/pricing.ts' }]);
  });

  it('only recovers calls to tools that exist', () => {
    expect(toolCallsInText(writtenCall, ['write_file'])).toEqual([]);
    expect(toolCallsInText(writtenCall, ['read_file'])).toEqual([
      { toolName: 'read_file', input: '{"path":"src/pricing.ts"}' },
    ]);
  });
});

// ── Anthropic cache middleware transformParams ─────────────────────────────────

describe('Anthropic cache middleware', () => {
  const middleware = ProviderTransform.createMiddleware('anthropic')!;

  function makeParams(systemContent: string) {
    return {
      prompt: [{ role: 'system' as const, content: systemContent }],
      mode: { type: 'regular' as const },
      inputFormat: 'messages' as const,
    } as any;
  }

  it('adds providerOptions.anthropic.cacheControl when no boundary found', async () => {
    const result = await middleware.transformParams!({
      type: 'generate',
      params: makeParams('You are a helpful assistant.'),
      model: {} as any,
    });

    expect(result.prompt).toHaveLength(1);
    expect(result.prompt[0].providerOptions?.anthropic?.cacheControl).toEqual({
      type: 'ephemeral',
      ttl: '1h',
    });
  });

  it('splits system at ## Project Memory boundary into 2 messages', async () => {
    const system = 'You are a helpful assistant.\n## Project Memory\nProject: pistachio';
    const result = await middleware.transformParams!({
      type: 'generate',
      params: makeParams(system),
      model: {} as any,
    });

    expect(result.prompt).toHaveLength(2);
    const [first, second] = result.prompt;
    expect(first.content).toBe('You are a helpful assistant.');
    expect(first.providerOptions).toBeUndefined();
    expect(second.content).toBe('\n## Project Memory\nProject: pistachio');
    expect(second.providerOptions?.anthropic?.cacheControl).toEqual({
      type: 'ephemeral',
      ttl: '1h',
    });
  });

  it('passes non-system messages through unchanged', async () => {
    const params = {
      prompt: [
        { role: 'system' as const, content: 'System.' },
        { role: 'user' as const, content: [{ type: 'text' as const, text: 'Hello' }] },
      ],
      mode: { type: 'regular' as const },
      inputFormat: 'messages' as const,
    } as any;

    const result = await middleware.transformParams!({
      type: 'generate',
      params,
      model: {} as any,
    });

    const userMsg = result.prompt.find((m: any) => m.role === 'user');
    expect(userMsg).toBeDefined();
    expect(userMsg?.content).toEqual([{ type: 'text', text: 'Hello' }]);
  });

  it('handles stream type the same as generate', async () => {
    const result = await middleware.transformParams!({
      type: 'stream',
      params: makeParams('Short system prompt'),
      model: {} as any,
    });

    expect(result.prompt[0].providerOptions?.anthropic?.cacheControl).toEqual({
      type: 'ephemeral',
      ttl: '1h',
    });
  });
});
