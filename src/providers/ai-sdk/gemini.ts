import { createGoogleGenerativeAI } from '@ai-sdk/google';
import type { LanguageModel } from 'ai';

export interface GeminiModelOptions {
  apiKey: string;
  model?: string;
  baseURL?: string;
  customFetch?: typeof globalThis.fetch;
  /** Authentication mode: 'apiKey' sends x-goog-api-key header, 'bearer' sends Authorization: Bearer header. */
  authMode?: 'apiKey' | 'bearer';
  /** Additional headers to pass to the provider (merged with auth headers). */
  headers?: Record<string, string>;
}

export function createGeminiModel(options: GeminiModelOptions): LanguageModel {
  const {
    apiKey,
    model = 'gemini-2.5-flash',
    baseURL,
    customFetch,
    authMode = 'apiKey',
    headers,
  } = options;

  const providerOptions: Parameters<typeof createGoogleGenerativeAI>[0] = {};

  if (authMode === 'bearer') {
    // Bearer token auth — used by enterprise Apigee proxies.
    // Omit apiKey to prevent the SDK from sending the x-goog-api-key header.
    providerOptions.headers = {
      ...headers,
      Authorization: `Bearer ${apiKey}`,
    };
  } else {
    // Default: API key auth via x-goog-api-key header (handled by the SDK).
    providerOptions.apiKey = apiKey;
    if (headers) {
      providerOptions.headers = headers;
    }
  }

  if (baseURL) {
    providerOptions.baseURL = baseURL;
  }

  if (customFetch) {
    providerOptions.fetch = customFetch;
  }

  const provider = createGoogleGenerativeAI(providerOptions);
  return provider(model);
}
