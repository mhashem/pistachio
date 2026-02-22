import { describe, expect, it } from 'vitest';
import { ProviderTransform } from '../transform.js';

// ── ProviderTransform.options ─────────────────────────────────────────────────

describe('ProviderTransform.options', () => {
  it('returns temperature=1 for anthropic', () => {
    expect(ProviderTransform.options('anthropic')).toEqual({ temperature: 1 });
  });

  it('returns temperature=0.8 for gemini', () => {
    expect(ProviderTransform.options('gemini')).toEqual({ temperature: 0.8 });
  });

  it('returns temperature=0.7 for ollama', () => {
    expect(ProviderTransform.options('ollama')).toEqual({ temperature: 0.7 });
  });

  it('returns empty object for openai', () => {
    expect(ProviderTransform.options('openai')).toEqual({});
  });

  it('returns empty object for unknown provider', () => {
    expect(ProviderTransform.options('unknown')).toEqual({});
  });
});

// ── ProviderTransform.maxOutputTokens ─────────────────────────────────────────

describe('ProviderTransform.maxOutputTokens', () => {
  it('returns 8192 for anthropic models', () => {
    expect(ProviderTransform.maxOutputTokens('anthropic', 'claude-sonnet-4-6')).toBe(8192);
  });

  it('returns 8192 for gemini 2.0 models', () => {
    expect(ProviderTransform.maxOutputTokens('gemini', 'gemini-2.0-flash')).toBe(8192);
  });

  it('returns 8192 for gemini 2.5 models', () => {
    expect(ProviderTransform.maxOutputTokens('gemini', 'gemini-2.5-pro')).toBe(8192);
  });

  it('returns 4096 for older gemini models', () => {
    expect(ProviderTransform.maxOutputTokens('gemini', 'gemini-1.5-pro')).toBe(4096);
  });

  it('returns 4096 for openai', () => {
    expect(ProviderTransform.maxOutputTokens('openai', 'gpt-4o')).toBe(4096);
  });

  it('returns 4096 for ollama', () => {
    expect(ProviderTransform.maxOutputTokens('ollama', 'llama3.2')).toBe(4096);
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

  it('returns null for ollama', () => {
    expect(ProviderTransform.createMiddleware('ollama')).toBeNull();
  });

  it('returns null for unknown provider', () => {
    expect(ProviderTransform.createMiddleware('unknown')).toBeNull();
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
    });
  });

  it('splits system at ## Project Memory boundary into 2 messages', async () => {
    const system =
      'You are a helpful assistant.\n## Project Memory\nProject: pistachio';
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
    });
  });
});
