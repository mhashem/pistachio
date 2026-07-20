/**
 * ConfigPipeline — 4-layer configuration merge for LLM call options.
 *
 * Layers (ascending priority — later layers override earlier ones):
 *   1. base    — ProviderTransform.options(providerId) defaults
 *   2. model   — Per-model overrides from the persistent config store
 *   3. agent   — Caller-supplied overrides (future: from .agent/config.json)
 *   4. variant — Named preset (precise, balanced, creative)
 *
 * Uses simple object spread — no deep merge, no extra dependencies.
 *
 * Example:
 *   const opts = ConfigPipeline.resolve({
 *     base:    ProviderTransform.options(providerId),
 *     model:   ConfigPipeline.getModelOverrides(modelId),
 *     variant: ConfigPipeline.getVariant('precise'),
 *   });
 *   // → { temperature: 0.1, topP: 0.9 }  (precise overrides anthropic default of 1.0)
 */
import { config } from './config.js';
import type { LLMOptions } from '../providers/transform.js';

// Re-export for downstream consumers
export type { LLMOptions };

interface ConfigLayers {
  /** Provider defaults from ProviderTransform.options(). */
  base?: LLMOptions;
  /** Per-model overrides loaded from the config store. */
  model?: LLMOptions;
  /** Caller-supplied per-agent overrides. */
  agent?: LLMOptions;
  /** Named user variant override. */
  variant?: LLMOptions;
}

// ── Built-in variants ──────────────────────────────────────────────────────────

const BUILT_IN_VARIANTS: Record<string, LLMOptions> = {
  precise: { temperature: 0.1, topP: 0.9 },
  balanced: { temperature: 0.7 },
  creative: { temperature: 1.2, topP: 0.95 },
};

// ── ConfigPipeline ─────────────────────────────────────────────────────────────

export class ConfigPipeline {
  /**
   * Merge 4 config layers in ascending priority order.
   * Later layers override earlier layers — simple spread, no deep merge.
   * Missing or undefined layers are treated as `{}`.
   */
  static resolve(layers: ConfigLayers): LLMOptions {
    return {
      ...(layers.base ?? {}),
      ...(layers.model ?? {}),
      ...(layers.agent ?? {}),
      ...(layers.variant ?? {}),
    };
  }

  /**
   * Load per-model LLM option overrides from the persistent config store.
   *
   * Config key format: `modelOverrides.<sanitized-model-id>`
   * Sanitization: replaces non-alphanumeric characters with `_` to produce
   * a valid conf key (e.g. `claude-sonnet-4-6` → `claude_sonnet_4_6`).
   *
   * Returns `{}` if no overrides exist or the config store throws.
   */
  static getModelOverrides(modelId: string): LLMOptions {
    const sanitized = modelId.replace(/[^a-zA-Z0-9]/g, '_');
    try {
      const overrides = (config as any).get(`modelOverrides.${sanitized}`) as
        | LLMOptions
        | undefined;
      return overrides ?? {};
    } catch {
      return {};
    }
  }

  /**
   * Load Gemini-specific provider options from config.
   * Returns a `providerOptions.google` block suitable for generateText/streamText.
   * Returns `undefined` if no Gemini-specific options are configured.
   */
  static getGeminiProviderOptions(): Record<string, unknown> | undefined {
    try {
      const opts: Record<string, unknown> = {};

      const safetySettings = config.get('geminiSafetySettings');
      if (Array.isArray(safetySettings) && safetySettings.length > 0) {
        opts.safetySettings = safetySettings;
      }

      const thinkingConfig = config.get('geminiThinkingConfig');
      if (thinkingConfig && typeof thinkingConfig === 'object') {
        const tc = thinkingConfig as Record<string, unknown>;
        // Only include if at least one field is set
        if (
          tc.thinkingBudget !== undefined ||
          tc.thinkingLevel !== undefined ||
          tc.includeThoughts !== undefined
        ) {
          opts.thinkingConfig = thinkingConfig;
        }
      }

      const structuredOutputs = config.get('geminiStructuredOutputs');
      if (structuredOutputs === false) {
        opts.structuredOutputs = false;
      }

      return Object.keys(opts).length > 0 ? opts : undefined;
    } catch {
      return undefined;
    }
  }

  /**
   * Load Anthropic-specific provider options from config.
   * Returns a `providerOptions.anthropic` block suitable for generateText/streamText.
   * Includes thinking mode, effort level, and context management.
   * Returns `undefined` if no options could be built.
   */
  static getAnthropicProviderOptions(): Record<string, unknown> | undefined {
    try {
      const opts: Record<string, unknown> = {};

      // Thinking — defaults to adaptive
      const tc = config.get('anthropicThinking');
      const thinkingType = tc?.type ?? 'adaptive';
      if (thinkingType === 'enabled') {
        opts.thinking = {
          type: 'enabled',
          ...(tc?.budgetTokens ? { budgetTokens: tc.budgetTokens } : {}),
        };
      } else {
        opts.thinking = { type: thinkingType };
      }

      // Effort: quick→low, balanced→medium, thorough→high
      const effortMap: Record<string, string> = {
        quick: 'low',
        balanced: 'medium',
        thorough: 'high',
      };
      opts.effort = effortMap[config.get('effortLevel') ?? 'balanced'] ?? 'medium';

      // Context management — auto-clear thinking blocks
      opts.contextManagement = {
        edits: [{ type: 'clear_thinking_20251015', keep: 'all' }],
      };

      return Object.keys(opts).length > 0 ? opts : undefined;
    } catch {
      return undefined;
    }
  }
}
