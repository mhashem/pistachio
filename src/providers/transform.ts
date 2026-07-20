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
            anthropic: { cacheControl: { type: 'ephemeral', ttl: '1h' } },
          },
        });
      } else {
        // No landmark: cache the full system message
        newPrompt.push({
          ...msg,
          providerOptions: {
            anthropic: { cacheControl: { type: 'ephemeral', ttl: '1h' } },
          },
        });
      }
    }

    // Enhanced caching: mark the second-to-last user message with cache_control.
    // This message is stable across tool-call steps within a turn, so caching it
    // saves input tokens on multi-step turns.
    let lastUserIdx = -1;
    let penultimateUserIdx = -1;
    for (let i = newPrompt.length - 1; i >= 0; i--) {
      if ((newPrompt[i] as any).role === 'user') {
        if (lastUserIdx === -1) {
          lastUserIdx = i;
        } else {
          penultimateUserIdx = i;
          break;
        }
      }
    }
    if (penultimateUserIdx >= 0) {
      const msg = newPrompt[penultimateUserIdx] as any;
      newPrompt[penultimateUserIdx] = {
        ...msg,
        providerOptions: {
          ...msg.providerOptions,
          anthropic: {
            ...(msg.providerOptions?.anthropic ?? {}),
            cacheControl: { type: 'ephemeral', ttl: '1h' },
          },
        },
      };
    }

    return { ...params, prompt: newPrompt };
  },
};
