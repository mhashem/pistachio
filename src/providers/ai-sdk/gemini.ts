import { createGoogleGenerativeAI } from '@ai-sdk/google';
import type { LanguageModel } from 'ai';

export interface GeminiModelOptions {
  apiKey: string;
  model?: string;
  baseURL?: string;
  customFetch?: typeof globalThis.fetch;
}

export function createGeminiModel(options: GeminiModelOptions): LanguageModel {
  const { apiKey, model = 'gemini-1.5-pro', baseURL, customFetch } = options;

  const providerOptions: Parameters<typeof createGoogleGenerativeAI>[0] = {
    apiKey,
  };

  if (baseURL) {
    providerOptions.baseURL = baseURL;
  }

  if (customFetch) {
    providerOptions.fetch = customFetch;
  }

  const provider = createGoogleGenerativeAI(providerOptions);
  return provider(model);
}
