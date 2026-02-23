/**
 * ProviderTransform — strategy namespace for provider-specific LLM call transforms.
 *
 * Responsibilities:
 *   - Provider-specific LLM option defaults (temperature, topP, maxOutputTokens)
 *   - Anthropic prompt caching middleware (2-part system message with cache_control)
 *
 * What it does NOT do:
 *   - Message storage / history management     → AgentCoreV2
 *   - Token counting / context pruning          → TokenManager
 *   - Tool registration / HITL                  → ai-sdk-adapter
 */
import type { LanguageModelMiddleware } from 'ai';

export type ProviderId = 'anthropic' | 'openai' | 'gemini' | 'ollama' | string;

export interface LLMOptions {
  temperature?: number;
  topP?: number;
  topK?: number;
  maxOutputTokens?: number;
}

// ── Public API ──────────────────────────────────────────────────────────────────

export const ProviderTransform = {
  /**
   * Provider-specific LLM parameter defaults.
   * Injected by ConfigPipeline as the `base` layer so per-model or variant
   * config can override them without touching provider logic.
   */
  options(providerId: ProviderId): LLMOptions {
    switch (providerId) {
      case 'anthropic':
        return { temperature: 1 }; // Claude default; models tuned to expect ~1.0
      case 'gemini':
        return { temperature: 0.8 };
      case 'ollama':
        return { temperature: 0.7 };
      case 'openai':
      default:
        return {};
    }
  },

  /**
   * Max output tokens by provider and model.
   * Used for context window planning and token budget allocation.
   */
  maxOutputTokens(providerId: ProviderId, modelId: string): number {
    if (providerId === 'anthropic') return 8192;
    if (
      providerId === 'gemini' &&
      (modelId.includes('2.0') || modelId.includes('2.5') || modelId.includes('3'))
    )
      return 8192;
    return 4096;
  },

  /**
   * Returns the Gemini model generation (1.5, 2.0, 2.5, 3.x) from a model ID.
   * Returns 0 if the model ID is not a known Gemini model.
   */
  geminiGeneration(modelId: string): number {
    if (modelId.includes('3.1')) return 3.1;
    if (modelId.includes('3')) return 3;
    if (modelId.includes('2.5')) return 2.5;
    if (modelId.includes('2.0')) return 2;
    if (modelId.includes('1.5')) return 1.5;
    return 0;
  },

  /**
   * Return a provider-specific AI SDK `LanguageModelMiddleware`, or null if the
   * provider doesn't need one.
   *
   * Anthropic: injects `cache_control: ephemeral` into system messages to enable
   * Anthropic prompt caching — saves ~90% of input tokens on repeated turns.
   */
  createMiddleware(providerId: ProviderId): LanguageModelMiddleware | null {
    if (providerId === 'anthropic') {
      return anthropicCacheMiddleware;
    }
    return null;
  },
};

// ── Anthropic prompt caching middleware ────────────────────────────────────────

/**
 * Middleware that injects `cache_control: { type: 'ephemeral' }` into Anthropic
 * system messages.
 *
 * Split strategy:
 *   1. If the system prompt contains a `## Project Memory` section (inserted by
 *      PromptBuilder), split into two system messages:
 *        - Part 1: static agent instructions (no cache tag — changes rarely)
 *        - Part 2: dynamic project context (cache_control — largest block)
 *   2. Otherwise: apply cache_control to the entire system message.
 *
 * The Anthropic @ai-sdk/anthropic adapter maps multiple consecutive system
 * messages into a `system[]` array on the Anthropic API call, preserving the
 * `cache_control` property set via `providerOptions.anthropic`.
 */
const anthropicCacheMiddleware: LanguageModelMiddleware = {
  specificationVersion: 'v3',

  async transformParams({ params }) {
    const newPrompt: (typeof params.prompt)[number][] = [];

    for (const msg of params.prompt) {
      if (msg.role !== 'system') {
        newPrompt.push(msg);
        continue;
      }

      // AI SDK encodes system as `content: string` at the V3 prompt level.
      const content = msg.content as string;
      const boundary = content.indexOf('\n## Project Memory');

      if (boundary > -1) {
        // Two-block split: static part (no cache tag) + dynamic part (cached)
        newPrompt.push({ ...msg, content: content.slice(0, boundary) });
        newPrompt.push({
          ...msg,
          content: content.slice(boundary),
          providerOptions: {
            anthropic: { cacheControl: { type: 'ephemeral' } },
          },
        });
      } else {
        // No landmark: cache the full system message
        newPrompt.push({
          ...msg,
          providerOptions: {
            anthropic: { cacheControl: { type: 'ephemeral' } },
          },
        });
      }
    }

    return { ...params, prompt: newPrompt };
  },
};
