/**
 * Session singleton — tracks token usage and estimates API cost.
 *
 * recordUsage() is called once per LLMStream.generate/stream() call after
 * the LLM returns. The session ID is generated at module-load time so it
 * survives across AgentCoreV2 instances within the same process.
 *
 * Since v0.8.2 (Sprint 28), updated through v2.7.0.
 * Pricing delegated to model-registry.ts since context-window overhaul.
 */

import { getModelCapabilities } from './model-registry.js';
import { BudgetExceededError } from './errors.js';

/** Per-million-token price (USD) for input and output tokens. */
interface ModelPrice {
  input: number;
  output: number;
  cachedInput?: number;
}

/**
 * Lookup price by model ID via the centralized model registry.
 * Returns undefined when no pricing is known (price = 0).
 */
function lookupPrice(providerId: string, modelId: string): ModelPrice | undefined {
  const caps = getModelCapabilities(modelId, providerId);
  if (caps.inputPrice === 0 && caps.outputPrice === 0) return undefined;
  return { input: caps.inputPrice, output: caps.outputPrice, cachedInput: caps.cachedInputPrice };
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

  /** Cumulative cached input tokens (prompt caching). */
  totalCachedInputTokens: 0,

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
  recordUsage(
    input: number,
    output: number,
    providerId: string,
    modelId: string,
    cachedInput?: number,
  ): void {
    this.lastInputTokens = input;
    this.lastOutputTokens = output;
    this.totalInputTokens += input;
    this.totalOutputTokens += output;
    if (cachedInput) this.totalCachedInputTokens += cachedInput;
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
      throw new BudgetExceededError(currentCost, budget);
    }
  },

  /**
   * Estimate total session cost in USD.
   * Uses cached input pricing when available (Anthropic, Gemini).
   * Returns 0 when no pricing data is available for the provider/model.
   */
  estimateCost(providerId?: string, modelId?: string): number {
    const pid = providerId ?? this.currentProviderId;
    const mid = modelId ?? this.currentModelId;
    const price = lookupPrice(pid, mid);
    if (!price) return 0;

    const cachedTokens = this.totalCachedInputTokens;
    const nonCachedInput = this.totalInputTokens - cachedTokens;
    const cachedCost = price.cachedInput
      ? (cachedTokens / 1_000_000) * price.cachedInput
      : (cachedTokens / 1_000_000) * price.input;

    return (
      (nonCachedInput / 1_000_000) * price.input +
      cachedCost +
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
    this.totalCachedInputTokens = 0;
    this.lastInputTokens = 0;
    this.lastOutputTokens = 0;
    this.currentProviderId = '';
    this.currentModelId = '';
    this.budgetExceeded = false;
  },
};
