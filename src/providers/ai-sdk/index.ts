import type { LanguageModel } from 'ai';
import { createOpenAIModel } from './openai.js';
import { createAnthropicModel } from './claude.js';
import type { GeminiModelOptions } from './gemini.js';
import { createGeminiModel } from './gemini.js';
import { createMockModel } from './mock.js';
import { createOllamaModel } from './ollama.js';

type ProviderName = 'openai' | 'claude' | 'gemini' | 'mock' | 'ollama';

export interface ModelFactoryOptions {
  provider: ProviderName;
  apiKey?: string;
  model?: string;
  host?: string;
  geminiOptions?: Omit<GeminiModelOptions, 'model'>;
}

/**
 * Factory function that creates the appropriate AI SDK LanguageModel
 * based on the provider name and configuration.
 */
export function createModel(options: ModelFactoryOptions): LanguageModel {
  const { provider, apiKey, model, host } = options;

  switch (provider) {
    case 'openai':
      if (!apiKey) throw new Error('API key required for OpenAI');
      return createOpenAIModel(apiKey, model);

    case 'claude':
      if (!apiKey) throw new Error('API key required for Claude');
      return createAnthropicModel(apiKey, model);

    case 'gemini':
      if (!options.geminiOptions?.oauth2) {
        throw new Error('OAuth2 config required for Gemini (set GEMINI_OAUTH2_* env vars)');
      }
      return createGeminiModel({
        model,
        ...options.geminiOptions,
      });

    case 'ollama':
      return createOllamaModel(model, host);

    case 'mock':
      return createMockModel();

    default:
      throw new Error(`Unknown provider: ${provider}`);
  }
}

export { createOpenAIModel } from './openai.js';
export { createAnthropicModel } from './claude.js';
export { createGeminiModel } from './gemini.js';
export type { GeminiModelOptions } from './gemini.js';
export { createMockModel } from './mock.js';
export { createOllamaModel } from './ollama.js';
export { parseGeminiError, formatGeminiError } from './gemini-errors.js';
export type { ParsedGeminiError, GeminiErrorData } from './gemini-errors.js';

/**
 * Factory for creating embedding models (used by SemanticIndex / RAG).
 * Auto-detects provider: OPENAI_API_KEY → text-embedding-3-small, else undefined.
 */
export function createEmbeddingModel(): any | undefined {
  // OpenAI embeddings (most common / cheapest)
  if (process.env.OPENAI_API_KEY) {
    try {
      // Dynamic import to avoid hard dependency when OpenAI isn't used
      const { createOpenAI } = require('@ai-sdk/openai');
      const openai = createOpenAI({ apiKey: process.env.OPENAI_API_KEY });
      return openai.embedding('text-embedding-3-small');
    } catch {
      return undefined;
    }
  }

  return undefined;
}
