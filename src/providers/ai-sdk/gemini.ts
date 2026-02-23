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
    // Bearer token auth — used by enterprise Apigee proxies and Vertex AI.
    //
    // The @ai-sdk/google SDK ALWAYS sends x-goog-api-key on every request.
    // We must: (1) pass a dummy apiKey so the SDK doesn't throw at init,
    // and (2) use a custom fetch wrapper to strip x-goog-api-key from
    // outgoing requests so only the Authorization header is sent.
    providerOptions.apiKey = 'BEARER_AUTH';
    providerOptions.headers = {
      ...headers,
      Authorization: `Bearer ${apiKey}`,
    };
    const baseFetch = customFetch ?? globalThis.fetch;
    providerOptions.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.headers) {
        const h = new Headers(init.headers);
        h.delete('x-goog-api-key');
        return baseFetch(input, { ...init, headers: h });
      }
      return baseFetch(input, init);
    }) as typeof globalThis.fetch;
  } else {
    // Default: API key auth via x-goog-api-key header (handled by the SDK).
    providerOptions.apiKey = apiKey;
    if (headers) {
      providerOptions.headers = headers;
    }
    if (customFetch) {
      providerOptions.fetch = customFetch;
    }
  }

  if (baseURL) {
    providerOptions.baseURL = baseURL;
  }

  const provider = createGoogleGenerativeAI(providerOptions);
  return provider(model);
}
