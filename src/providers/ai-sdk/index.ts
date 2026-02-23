import type { LanguageModel } from 'ai';
import { createOpenAIModel } from './openai.js';
import { createAnthropicModel } from './claude.js';
import type { GeminiModelOptions } from './gemini.js';
import { createGeminiModel } from './gemini.js';
import { createMockModel } from './mock.js';
import { createOllamaModel } from './ollama.js';

export type ProviderName = 'openai' | 'claude' | 'gemini' | 'mock' | 'ollama';

export interface ModelFactoryOptions {
  provider: ProviderName;
  apiKey?: string;
  model?: string;
  host?: string;
  geminiOptions?: Omit<GeminiModelOptions, 'apiKey' | 'model'>;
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
      if (!apiKey && !options.geminiOptions?.oauth2) {
        throw new Error('API key required for Gemini (or configure OAuth2)');
      }
      return createGeminiModel({
        apiKey,
        model,
        authMode: options.geminiOptions?.authMode,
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
