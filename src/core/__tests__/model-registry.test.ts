import { describe, it, expect } from 'vitest';
import {
  getModelCapabilities,
  providerKey,
  selectCompactionModel,
  MODEL_REGISTRY,
  PROVIDER_DEFAULTS,
} from '../model-registry.js';

describe('providerKey', () => {
  it.each([
    ['anthropic.messages', 'anthropic'],
    ['openai.responses', 'openai'],
    ['openai.chat', 'openai'],
    ['ollama.responses', 'ollama'],
    ['google.vertex.chat', 'gemini'],
    ['gemini', 'gemini'],
    ['mock-provider', 'mock-provider'],
  ])('%s → %s', (raw, key) => {
    expect(providerKey(raw)).toBe(key);
  });
});

describe('getModelCapabilities', () => {
  it('returns exact match for known model', () => {
    const caps = getModelCapabilities('claude-opus-4-6');
    expect(caps.contextWindow).toBe(200_000);
    expect(caps.maxOutputTokens).toBe(32_768);
    expect(caps.inputPrice).toBe(15.0);
    expect(caps.outputPrice).toBe(75.0);
    expect(caps.supportsCaching).toBe(true);
  });

  it('returns correct capabilities for GPT-4o', () => {
    const caps = getModelCapabilities('gpt-4o');
    expect(caps.contextWindow).toBe(128_000);
    expect(caps.supportsCaching).toBe(false);
    expect(caps.tokenizer).toBe('o200k_base');
  });

  it('returns correct capabilities for Gemini models', () => {
    const caps = getModelCapabilities('gemini-2.5-flash');
    expect(caps.contextWindow).toBe(1_048_576);
    expect(caps.maxOutputTokens).toBe(65_536);
    expect(caps.tokenizer).toBe('gemini');
  });

  it('falls back to provider defaults for unknown model', () => {
    const caps = getModelCapabilities('claude-unknown-model', 'anthropic');
    expect(caps.contextWindow).toBe(200_000);
    expect(caps.supportsCaching).toBe(true);
  });

  it('returns ollama defaults for unknown ollama model', () => {
    const caps = getModelCapabilities('llama3.2', 'ollama');
    expect(caps.contextWindow).toBe(32_768);
    expect(caps.maxOutputTokens).toBe(4_096);
    expect(caps.inputPrice).toBe(0);
  });

  it('accepts raw AI SDK provider strings', () => {
    // Unknown Claude models used to fall through to the 128K default.
    expect(getModelCapabilities('claude-sonnet-5-5', 'anthropic.messages').contextWindow).toBe(
      200_000,
    );
    expect(getModelCapabilities('qwen3:8b', 'ollama.responses').contextWindow).toBe(32_768);
  });

  it('does not size Ollama cloud models like local ones', () => {
    expect(getModelCapabilities('qwen3-coder:480b-cloud', 'ollama.responses').contextWindow).toBe(
      128_000,
    );
  });

  it('returns conservative 128K default for fully unknown model', () => {
    const caps = getModelCapabilities('totally-unknown-model');
    expect(caps.contextWindow).toBe(128_000);
    expect(caps.maxOutputTokens).toBe(8_192);
    expect(caps.inputPrice).toBe(0);
  });

  it('has cached input price for Claude models', () => {
    const caps = getModelCapabilities('claude-opus-4-6');
    expect(caps.cachedInputPrice).toBe(1.875);
  });

  it('has no cached input price for OpenAI models', () => {
    const caps = getModelCapabilities('gpt-4o');
    expect(caps.cachedInputPrice).toBeUndefined();
  });
});

describe('selectCompactionModel', () => {
  it('returns claude-haiku-4-5 for anthropic', () => {
    expect(selectCompactionModel('anthropic')).toBe('claude-haiku-4-5');
  });

  it('returns gpt-4o-mini for openai', () => {
    expect(selectCompactionModel('openai')).toBe('gpt-4o-mini');
  });

  it('returns gemini-2.5-flash for gemini', () => {
    expect(selectCompactionModel('gemini')).toBe('gemini-2.5-flash');
  });

  it('returns undefined for ollama (no cheaper model)', () => {
    expect(selectCompactionModel('ollama')).toBeUndefined();
  });

  it('returns undefined for unknown provider', () => {
    expect(selectCompactionModel('unknown-provider')).toBeUndefined();
  });
});

describe('MODEL_REGISTRY', () => {
  it('has entries for all major providers', () => {
    const anthropic = Object.keys(MODEL_REGISTRY).filter((k) => k.startsWith('claude'));
    const openai = Object.keys(MODEL_REGISTRY).filter(
      (k) => k.startsWith('gpt') || k.startsWith('o3'),
    );
    const gemini = Object.keys(MODEL_REGISTRY).filter((k) => k.startsWith('gemini'));

    expect(anthropic.length).toBeGreaterThan(0);
    expect(openai.length).toBeGreaterThan(0);
    expect(gemini.length).toBeGreaterThan(0);
  });

  it('all entries have required fields', () => {
    for (const [id, caps] of Object.entries(MODEL_REGISTRY)) {
      expect(caps.contextWindow).toBeGreaterThan(0);
      expect(caps.maxOutputTokens).toBeGreaterThan(0);
      expect(caps.inputPrice).toBeGreaterThanOrEqual(0);
      expect(caps.outputPrice).toBeGreaterThanOrEqual(0);
      expect(typeof caps.supportsCaching).toBe('boolean');
      expect(['cl100k_base', 'o200k_base', 'gemini']).toContain(caps.tokenizer);
    }
  });
});

describe('PROVIDER_DEFAULTS', () => {
  it('has entries for all supported providers', () => {
    expect(PROVIDER_DEFAULTS).toHaveProperty('anthropic');
    expect(PROVIDER_DEFAULTS).toHaveProperty('openai');
    expect(PROVIDER_DEFAULTS).toHaveProperty('gemini');
    expect(PROVIDER_DEFAULTS).toHaveProperty('ollama');
  });
});
