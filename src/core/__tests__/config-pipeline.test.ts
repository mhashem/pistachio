import { describe, expect, it, vi } from 'vitest';
import { ConfigPipeline } from '../config-pipeline.js';

// Mock the config module so getModelOverrides doesn't hit the real store
vi.mock('../config.js', () => ({
  config: {
    get: vi.fn().mockReturnValue(undefined),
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
      base:  { temperature: 1.0, topP: 0.9 },
      model: { temperature: 0.5 },
    });
    expect(result.temperature).toBe(0.5);
    expect(result.topP).toBe(0.9); // base value preserved
  });

  it('agent layer overrides model layer', () => {
    const result = ConfigPipeline.resolve({
      base:  { temperature: 1.0 },
      model: { temperature: 0.5 },
      agent: { temperature: 0.2 },
    });
    expect(result.temperature).toBe(0.2);
  });

  it('variant layer overrides all other layers', () => {
    const result = ConfigPipeline.resolve({
      base:    { temperature: 1.0, topP: 0.9 },
      model:   { temperature: 0.5 },
      agent:   { temperature: 0.2 },
      variant: { temperature: 0.1 },
    });
    expect(result.temperature).toBe(0.1);
  });

  it('merges all four layers preserving non-overridden keys', () => {
    const result = ConfigPipeline.resolve({
      base:    { temperature: 1.0, topK: 40 },
      model:   { topP: 0.9 },
      agent:   { maxOutputTokens: 2048 },
      variant: { temperature: 0.1 },
    });
    expect(result).toEqual({
      temperature: 0.1,     // variant wins
      topK: 40,             // from base
      topP: 0.9,            // from model
      maxOutputTokens: 2048, // from agent
    });
  });

  it('treats undefined layers as empty objects', () => {
    const result = ConfigPipeline.resolve({
      base:    undefined,
      model:   undefined,
      agent:   { temperature: 0.7 },
      variant: undefined,
    });
    expect(result).toEqual({ temperature: 0.7 });
  });
});

// ── ConfigPipeline.getVariant ──────────────────────────────────────────────────

describe('ConfigPipeline.getVariant', () => {
  it('returns precise preset with temperature=0.1 and topP=0.9', () => {
    expect(ConfigPipeline.getVariant('precise')).toEqual({
      temperature: 0.1,
      topP: 0.9,
    });
  });

  it('returns balanced preset with temperature=0.7', () => {
    expect(ConfigPipeline.getVariant('balanced')).toEqual({
      temperature: 0.7,
    });
  });

  it('returns creative preset with temperature=1.2 and topP=0.95', () => {
    expect(ConfigPipeline.getVariant('creative')).toEqual({
      temperature: 1.2,
      topP: 0.95,
    });
  });

  it('returns empty object for unknown variant name', () => {
    expect(ConfigPipeline.getVariant('nonexistent')).toEqual({});
  });

  it('returns empty object for empty string', () => {
    expect(ConfigPipeline.getVariant('')).toEqual({});
  });
});

// ── ConfigPipeline.getModelOverrides ──────────────────────────────────────────

describe('ConfigPipeline.getModelOverrides', () => {
  it('returns empty object when no overrides in config store', () => {
    // The mock returns undefined → should return {}
    const result = ConfigPipeline.getModelOverrides('claude-sonnet-4-6');
    expect(result).toEqual({});
  });

  it('returns empty object if config store throws', async () => {
    const { config } = await import('../config.js');
    (config as any).get.mockImplementationOnce(() => { throw new Error('store error'); });
    const result = ConfigPipeline.getModelOverrides('some-model');
    expect(result).toEqual({});
  });

  it('sanitizes model ID for config key lookup', async () => {
    const { config } = await import('../config.js');
    const getSpy = (config as any).get;
    ConfigPipeline.getModelOverrides('claude-sonnet-4-6');
    // Should call config.get with sanitized key (dashes → underscores)
    expect(getSpy).toHaveBeenCalledWith(
      expect.stringContaining('claude_sonnet_4_6'),
    );
  });
});
