/**
 * Model Registry — Centralized model capabilities database.
 *
 * Provides context window sizes, output limits, pricing, and tokenizer info
 * for all supported models. Replaces the hardcoded MAX_TOKENS = 1_000_000
 * and the PRICE_TABLE in session.ts.
 *
 * Lookup priority:
 *   1. Exact model ID match in MODEL_REGISTRY
 *   2. Provider-level defaults from PROVIDER_DEFAULTS
 *   3. Conservative fallback (128K context)
 */

export interface ModelCapabilities {
  contextWindow: number;
  maxOutputTokens: number;
  inputPrice: number;
  outputPrice: number;
  cachedInputPrice?: number;
  supportsCaching: boolean;
  tokenizer: 'cl100k_base' | 'o200k_base' | 'gemini';
  /** Phase 6: Whether this model supports multimodal image input. */
  supportsVision?: boolean;
}

export const MODEL_REGISTRY: Record<string, ModelCapabilities> = {
  // Anthropic
  'claude-opus-4-6': {
    contextWindow: 200_000,
    maxOutputTokens: 32_768,
    inputPrice: 15.0,
    outputPrice: 75.0,
    cachedInputPrice: 1.875,
    supportsCaching: true,
    tokenizer: 'cl100k_base',
  },
  'claude-sonnet-4-6': {
    contextWindow: 200_000,
    maxOutputTokens: 16_384,
    inputPrice: 3.0,
    outputPrice: 15.0,
    cachedInputPrice: 0.375,
    supportsCaching: true,
    tokenizer: 'cl100k_base',
  },
  'claude-haiku-4-5': {
    contextWindow: 200_000,
    maxOutputTokens: 8_192,
    inputPrice: 0.8,
    outputPrice: 4.0,
    cachedInputPrice: 0.1,
    supportsCaching: true,
    tokenizer: 'cl100k_base',
  },
  'claude-haiku-4-5-20251001': {
    contextWindow: 200_000,
    maxOutputTokens: 8_192,
    inputPrice: 0.8,
    outputPrice: 4.0,
    cachedInputPrice: 0.1,
    supportsCaching: true,
    tokenizer: 'cl100k_base',
  },

  // OpenAI
  'gpt-4o': {
    contextWindow: 128_000,
    maxOutputTokens: 16_384,
    inputPrice: 2.5,
    outputPrice: 10.0,
    supportsCaching: false,
    tokenizer: 'o200k_base',
  },
  'gpt-4o-mini': {
    contextWindow: 128_000,
    maxOutputTokens: 16_384,
    inputPrice: 0.15,
    outputPrice: 0.6,
    supportsCaching: false,
    tokenizer: 'o200k_base',
  },
  'gpt-4-turbo': {
    contextWindow: 128_000,
    maxOutputTokens: 4_096,
    inputPrice: 10.0,
    outputPrice: 30.0,
    supportsCaching: false,
    tokenizer: 'cl100k_base',
  },
  'o3-mini': {
    contextWindow: 128_000,
    maxOutputTokens: 16_384,
    inputPrice: 1.1,
    outputPrice: 4.4,
    supportsCaching: false,
    tokenizer: 'o200k_base',
  },

  // Google Gemini
  'gemini-1.5-pro': {
    contextWindow: 1_048_576,
    maxOutputTokens: 8_192,
    inputPrice: 1.25,
    outputPrice: 5.0,
    cachedInputPrice: 0.3125,
    supportsCaching: true,
    tokenizer: 'gemini',
  },
  'gemini-1.5-flash': {
    contextWindow: 1_048_576,
    maxOutputTokens: 8_192,
    inputPrice: 0.075,
    outputPrice: 0.3,
    cachedInputPrice: 0.01875,
    supportsCaching: true,
    tokenizer: 'gemini',
  },
  'gemini-2.0-flash': {
    contextWindow: 1_048_576,
    maxOutputTokens: 8_192,
    inputPrice: 0.1,
    outputPrice: 0.4,
    supportsCaching: true,
    tokenizer: 'gemini',
  },
  'gemini-2.5-flash': {
    contextWindow: 1_048_576,
    maxOutputTokens: 65_536,
    inputPrice: 0.15,
    outputPrice: 0.6,
    cachedInputPrice: 0.0375,
    supportsCaching: true,
    tokenizer: 'gemini',
  },
  'gemini-2.5-flash-lite': {
    contextWindow: 1_048_576,
    maxOutputTokens: 65_536,
    inputPrice: 0.075,
    outputPrice: 0.3,
    supportsCaching: true,
    tokenizer: 'gemini',
  },
  'gemini-2.5-pro': {
    contextWindow: 1_048_576,
    maxOutputTokens: 65_536,
    inputPrice: 1.25,
    outputPrice: 10.0,
    cachedInputPrice: 0.3125,
    supportsCaching: true,
    tokenizer: 'gemini',
  },
  'gemini-3-flash-preview': {
    contextWindow: 1_048_576,
    maxOutputTokens: 65_536,
    inputPrice: 0.15,
    outputPrice: 0.6,
    supportsCaching: true,
    tokenizer: 'gemini',
  },
  'gemini-3-pro-preview': {
    contextWindow: 1_048_576,
    maxOutputTokens: 65_536,
    inputPrice: 1.25,
    outputPrice: 10.0,
    supportsCaching: true,
    tokenizer: 'gemini',
  },
  'gemini-3.1-pro-preview': {
    contextWindow: 1_048_576,
    maxOutputTokens: 65_536,
    inputPrice: 1.25,
    outputPrice: 10.0,
    supportsCaching: true,
    tokenizer: 'gemini',
  },
};

/** Provider-level fallback capabilities when the exact model isn't in the registry. */
export const PROVIDER_DEFAULTS: Record<string, ModelCapabilities> = {
  anthropic: {
    contextWindow: 200_000,
    maxOutputTokens: 16_384,
    inputPrice: 3.0,
    outputPrice: 15.0,
    supportsCaching: true,
    tokenizer: 'cl100k_base',
  },
  openai: {
    contextWindow: 128_000,
    maxOutputTokens: 16_384,
    inputPrice: 2.5,
    outputPrice: 10.0,
    supportsCaching: false,
    tokenizer: 'o200k_base',
  },
  google: {
    contextWindow: 1_048_576,
    maxOutputTokens: 65_536,
    inputPrice: 0.15,
    outputPrice: 0.6,
    supportsCaching: true,
    tokenizer: 'gemini',
  },
  gemini: {
    contextWindow: 1_048_576,
    maxOutputTokens: 65_536,
    inputPrice: 0.15,
    outputPrice: 0.6,
    supportsCaching: true,
    tokenizer: 'gemini',
  },
  ollama: {
    // Sent to Ollama as num_ctx (llm-stream prepareCall); Ollama's own default is 4,096,
    // smaller than Pistachio's system prompt + tool schemas. Same env var the Ollama server reads.
    contextWindow: Number(process.env.OLLAMA_CONTEXT_LENGTH) || 32_768,
    maxOutputTokens: 4_096,
    inputPrice: 0,
    outputPrice: 0,
    supportsCaching: false,
    tokenizer: 'cl100k_base',
  },
};

/** Conservative fallback for completely unknown models. */
const UNKNOWN_FALLBACK: ModelCapabilities = {
  contextWindow: 128_000,
  maxOutputTokens: 8_192,
  inputPrice: 0,
  outputPrice: 0,
  supportsCaching: false,
  tokenizer: 'cl100k_base',
};

/**
 * AI SDK `model.provider` strings ("anthropic.messages", "openai.responses",
 * "ollama.responses", "google.vertex.chat") → the keys used here and in ProviderTransform.
 */
export function providerKey(provider: string): string {
  return provider.startsWith('google.vertex') ? 'gemini' : provider.split('.')[0];
}

/** Ollama cloud models ("…-cloud") run remotely; local num_ctx sizing doesn't apply to them. */
export function isOllamaCloudModel(modelId: string): boolean {
  return modelId.endsWith('-cloud');
}

/**
 * Resolve capabilities for a model.
 *
 * Lookup priority:
 *   1. Exact match in MODEL_REGISTRY
 *   2. Provider-level fallback (accepts raw AI SDK provider strings)
 *   3. Conservative 128K default (also used for Ollama cloud models, whose window varies)
 */
export function getModelCapabilities(modelId: string, providerId?: string): ModelCapabilities {
  // 1. Exact match
  if (MODEL_REGISTRY[modelId]) {
    return MODEL_REGISTRY[modelId];
  }

  // 2. Provider fallback
  const key = providerId ? providerKey(providerId) : undefined;
  if (key === 'ollama' && isOllamaCloudModel(modelId)) return UNKNOWN_FALLBACK;
  if (key && PROVIDER_DEFAULTS[key]) {
    return PROVIDER_DEFAULTS[key];
  }

  // 3. Unknown
  return UNKNOWN_FALLBACK;
}

/**
 * Suggest a cheaper model for compaction (summarization) per provider.
 * Returns undefined if no cheaper alternative is known.
 */
export function selectCompactionModel(providerId: string): string | undefined {
  const compactionModels: Record<string, string> = {
    anthropic: 'claude-haiku-4-5',
    openai: 'gpt-4o-mini',
    google: 'gemini-2.5-flash',
    gemini: 'gemini-2.5-flash',
  };
  return compactionModels[providerId];
}
