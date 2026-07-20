import { describe, expect, it, vi, beforeEach } from 'vitest';
import { ConfigPipeline } from '../config-pipeline.js';

// Mock the config module so getModelOverrides doesn't hit the real store
const mockConfigGet = vi.fn().mockReturnValue(undefined);
vi.mock('../config.js', () => ({
  config: {
    get: (...args: unknown[]) => mockConfigGet(...args),
  },
}));

// ── ConfigPipeline.resolve ─────────────────────────────────────────────────────

describe('ConfigPipeline.resolve', () => {
  it('returns empty object when no layers provided', () => {
    expect(ConfigPipeline.resolve({})).toEqual({});
  });

  it('returns base layer when only base is provided', () => {
    expect(ConfigPipeline.resolve({ base: { temperature: 1.0 } })).toEqual({
      temperature: 1.0,
    });
  });

  it('model layer overrides base layer', () => {
    const result = ConfigPipeline.resolve({
      base: { temperature: 1.0, topP: 0.9 },
      model: { temperature: 0.5 },
    });
    expect(result.temperature).toBe(0.5);
    expect(result.topP).toBe(0.9); // base value preserved
  });

  it('agent layer overrides model layer', () => {
    const result = ConfigPipeline.resolve({
      base: { temperature: 1.0 },
      model: { temperature: 0.5 },
      agent: { temperature: 0.2 },
    });
    expect(result.temperature).toBe(0.2);
  });

  it('variant layer overrides all other layers', () => {
    const result = ConfigPipeline.resolve({
      base: { temperature: 1.0, topP: 0.9 },
      model: { temperature: 0.5 },
      agent: { temperature: 0.2 },
      variant: { temperature: 0.1 },
    });
    expect(result.temperature).toBe(0.1);
  });

  it('merges all four layers preserving non-overridden keys', () => {
    const result = ConfigPipeline.resolve({
      base: { temperature: 1.0, topK: 40 },
      model: { topP: 0.9 },
      agent: { maxOutputTokens: 2048 },
      variant: { temperature: 0.1 },
    });
    expect(result).toEqual({
      temperature: 0.1, // variant wins
      topK: 40, // from base
      topP: 0.9, // from model
      maxOutputTokens: 2048, // from agent
    });
  });

  it('treats undefined layers as empty objects', () => {
    const result = ConfigPipeline.resolve({
      base: undefined,
      model: undefined,
      agent: { temperature: 0.7 },
      variant: undefined,
    });
    expect(result).toEqual({ temperature: 0.7 });
  });
});

// ── ConfigPipeline.getModelOverrides ──────────────────────────────────────────

describe('ConfigPipeline.getModelOverrides', () => {
  it('returns empty object when no overrides in config store', () => {
    // The mock returns undefined → should return {}
    const result = ConfigPipeline.getModelOverrides('claude-sonnet-4-6');
    expect(result).toEqual({});
  });

  it('returns empty object if config store throws', () => {
    mockConfigGet.mockImplementation(() => {
      throw new Error('store error');
    });
    const result = ConfigPipeline.getModelOverrides('some-model');
    expect(result).toEqual({});
    mockConfigGet.mockReset();
    mockConfigGet.mockReturnValue(undefined);
  });

  it('sanitizes model ID for config key lookup', async () => {
    ConfigPipeline.getModelOverrides('claude-sonnet-4-6');
    // Should call config.get with sanitized key (dashes → underscores)
    expect(mockConfigGet).toHaveBeenCalledWith(expect.stringContaining('claude_sonnet_4_6'));
  });
});

// ── ConfigPipeline.getAnthropicProviderOptions ──────────────────────────────

describe('ConfigPipeline.getAnthropicProviderOptions', () => {
  beforeEach(() => {
    mockConfigGet.mockReset();
  });

  it('returns adaptive thinking by default', () => {
    mockConfigGet.mockImplementation((key: string) => {
      if (key === 'anthropicThinking') return { type: 'adaptive' };
      if (key === 'effortLevel') return 'balanced';
      return undefined;
    });
    const opts = ConfigPipeline.getAnthropicProviderOptions();
    expect(opts).toBeDefined();
    expect(opts!.thinking).toEqual({ type: 'adaptive' });
  });

  it('returns enabled thinking with budgetTokens', () => {
    mockConfigGet.mockImplementation((key: string) => {
      if (key === 'anthropicThinking') return { type: 'enabled', budgetTokens: 10000 };
      if (key === 'effortLevel') return 'balanced';
      return undefined;
    });
    const opts = ConfigPipeline.getAnthropicProviderOptions();
    expect(opts!.thinking).toEqual({ type: 'enabled', budgetTokens: 10000 });
  });

  it('maps effortLevel quick to effort low', () => {
    mockConfigGet.mockImplementation((key: string) => {
      if (key === 'anthropicThinking') return { type: 'adaptive' };
      if (key === 'effortLevel') return 'quick';
      return undefined;
    });
    const opts = ConfigPipeline.getAnthropicProviderOptions();
    expect(opts!.effort).toBe('low');
  });

  it('maps effortLevel balanced to effort medium', () => {
    mockConfigGet.mockImplementation((key: string) => {
      if (key === 'anthropicThinking') return { type: 'adaptive' };
      if (key === 'effortLevel') return 'balanced';
      return undefined;
    });
    const opts = ConfigPipeline.getAnthropicProviderOptions();
    expect(opts!.effort).toBe('medium');
  });

  it('maps effortLevel thorough to effort high', () => {
    mockConfigGet.mockImplementation((key: string) => {
      if (key === 'anthropicThinking') return { type: 'adaptive' };
      if (key === 'effortLevel') return 'thorough';
      return undefined;
    });
    const opts = ConfigPipeline.getAnthropicProviderOptions();
    expect(opts!.effort).toBe('high');
  });

  it('includes contextManagement with clear_thinking', () => {
    mockConfigGet.mockImplementation((key: string) => {
      if (key === 'anthropicThinking') return { type: 'adaptive' };
      if (key === 'effortLevel') return 'balanced';
      return undefined;
    });
    const opts = ConfigPipeline.getAnthropicProviderOptions();
    expect(opts!.contextManagement).toEqual({
      edits: [{ type: 'clear_thinking_20251015', keep: 'all' }],
    });
  });

  it('returns undefined if config throws', () => {
    mockConfigGet.mockImplementation(() => {
      throw new Error('store error');
    });
    const opts = ConfigPipeline.getAnthropicProviderOptions();
    expect(opts).toBeUndefined();
  });
});
