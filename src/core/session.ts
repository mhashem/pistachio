/**
 * Session singleton — tracks token usage and estimates API cost.
 *
 * recordUsage() is called once per LLMStream.generate/stream() call after
 * the LLM returns. The session ID is generated at module-load time so it
 * survives across AgentCoreV2 instances within the same process.
 *
 * Since v0.8.2 (Sprint 28), updated through v2.7.0.
 */

// ── Pricing ───────────────────────────────────────────────────────────────────

/** Per-million-token price (USD) for input and output tokens. */
interface ModelPrice {
  input: number; // USD per 1M input tokens
  output: number; // USD per 1M output tokens
}

/** Model-specific prices (USD per 1M tokens, as of early 2026). */
const PRICE_TABLE: Record<string, ModelPrice> = {
  // Anthropic
  'claude-opus-4-6': { input: 15.0, output: 75.0 },
  'claude-sonnet-4-6': { input: 3.0, output: 15.0 },
  'claude-haiku-4-5': { input: 0.8, output: 4.0 },
  'claude-haiku-4-5-20251001': { input: 0.8, output: 4.0 },
  // OpenAI
  'gpt-4o': { input: 2.5, output: 10.0 },
  'gpt-4o-mini': { input: 0.15, output: 0.6 },
  'gpt-4-turbo': { input: 10.0, output: 30.0 },
  'o3-mini': { input: 1.1, output: 4.4 },
  // Google Gemini
  'gemini-1.5-pro': { input: 1.25, output: 5.0 },
  'gemini-1.5-flash': { input: 0.075, output: 0.3 },
  'gemini-2.0-flash': { input: 0.1, output: 0.4 },
  'gemini-2.5-flash': { input: 0.15, output: 0.6 },
  'gemini-2.5-flash-lite': { input: 0.075, output: 0.3 },
  'gemini-2.5-pro': { input: 1.25, output: 10.0 },
  'gemini-3-flash-preview': { input: 0.15, output: 0.6 },
  'gemini-3-pro-preview': { input: 1.25, output: 10.0 },
  'gemini-3.1-pro-preview': { input: 1.25, output: 10.0 },
};

/** Coarse provider-level fallback when the specific model isn't in the table. */
const PROVIDER_DEFAULTS: Record<string, ModelPrice> = {
  anthropic: { input: 3.0, output: 15.0 },
  openai: { input: 2.5, output: 10.0 },
  google: { input: 0.15, output: 0.6 },
};

/**
 * Lookup price by model ID, falling back to provider default.
 * Returns undefined when no pricing is known.
 */
function lookupPrice(providerId: string, modelId: string): ModelPrice | undefined {
  return PRICE_TABLE[modelId] ?? PROVIDER_DEFAULTS[providerId];
}

// ── Session singleton ─────────────────────────────────────────────────────────

import { config } from './config.js';
import { logger } from './logger.js';

/**
 * Module-level session singleton. One instance per process.
 *
 * Usage pattern:
 *   session.recordUsage(inputTokens, outputTokens, provider, model); // called by LLMStream
 *   session.estimateCost();                         // called by AgentCoreV2
 */
export const session = {
  /** Unique ID generated at process start. */
  id: `sess-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,

  /** Cumulative input tokens across all LLM calls this session. */
  totalInputTokens: 0,

  /** Cumulative output tokens across all LLM calls this session. */
  totalOutputTokens: 0,

  /** Input tokens from the most recent LLM call. */
  lastInputTokens: 0,

  /** Output tokens from the most recent LLM call. */
  lastOutputTokens: 0,

  /** Track current provider/model for cost estimation. */
  currentProviderId: '',
  currentModelId: '',

  /**
   * Record token usage from one LLM call.
   * Updates both cumulative totals and the last-call snapshot.
   */
  recordUsage(input: number, output: number, providerId: string, modelId: string): void {
    this.lastInputTokens = input;
    this.lastOutputTokens = output;
    this.totalInputTokens += input;
    this.totalOutputTokens += output;
    this.currentProviderId = providerId;
    this.currentModelId = modelId;
  },

  /** True when budget was exceeded — checked by the agent loop. */
  budgetExceeded: false,

  /**
   * Checks if the current session cost exceeds maxSessionCost.
   * Sets `budgetExceeded` flag and logs a warning (does not throw).
   */
  checkBudget(): void {
    const budget = config.get('maxSessionCost');
    if (budget <= 0) return;

    const currentCost = this.estimateCost();
    if (currentCost > budget) {
      if (!this.budgetExceeded) {
        logger.warn(`Session budget exceeded: $${currentCost.toFixed(4)} / $${budget.toFixed(4)}`);
      }
      this.budgetExceeded = true;
    }
  },

  /**
   * Estimate total session cost in USD.
   * Returns 0 when no pricing data is available for the provider/model.
   */
  estimateCost(providerId?: string, modelId?: string): number {
    const pid = providerId ?? this.currentProviderId;
    const mid = modelId ?? this.currentModelId;
    const price = lookupPrice(pid, mid);
    if (!price) return 0;
    return (
      (this.totalInputTokens / 1_000_000) * price.input +
      (this.totalOutputTokens / 1_000_000) * price.output
    );
  },

  /**
   * Estimate cost of the most recent LLM call in USD.
   * Returns 0 when no pricing data is available for the provider/model.
   */
  getLastCallCost(providerId?: string, modelId?: string): number {
    const pid = providerId ?? this.currentProviderId;
    const mid = modelId ?? this.currentModelId;
    const price = lookupPrice(pid, mid);
    if (!price) return 0;
    return (
      (this.lastInputTokens / 1_000_000) * price.input +
      (this.lastOutputTokens / 1_000_000) * price.output
    );
  },

  /** Reset all counters — used in tests to isolate between cases. */
  reset(): void {
    this.totalInputTokens = 0;
    this.totalOutputTokens = 0;
    this.lastInputTokens = 0;
    this.lastOutputTokens = 0;
    this.currentProviderId = '';
    this.currentModelId = '';
    this.budgetExceeded = false;
  },
};
