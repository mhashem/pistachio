import { createGoogleGenerativeAI } from '@ai-sdk/google';
import type { LanguageModel } from 'ai';
import { OAuth2TokenManager, type OAuth2Config } from './oauth2-token-manager.js';

export type { OAuth2Config } from './oauth2-token-manager.js';

export interface GeminiModelOptions {
  apiKey?: string;
  model?: string;
  baseURL?: string;
  /** Complete URL override — bypasses SDK URL construction entirely. */
  fullUrl?: string;
  customFetch?: typeof globalThis.fetch;
  /** Authentication mode: 'apiKey' sends x-goog-api-key header, 'bearer' sends Authorization: Bearer header. */
  authMode?: 'apiKey' | 'bearer';
  /** Additional headers to pass to the provider (merged with auth headers). */
  headers?: Record<string, string>;
  /** OAuth2 client_credentials config — enables automatic token refresh. */
  oauth2?: OAuth2Config;
}

export function createGeminiModel(options: GeminiModelOptions): LanguageModel {
  const {
    apiKey,
    model = 'gemini-2.5-flash',
    baseURL,
    fullUrl,
    customFetch,
    authMode = 'apiKey',
    headers,
    oauth2,
  } = options;

  const providerOptions: Parameters<typeof createGoogleGenerativeAI>[0] = {};

  if (oauth2) {
    // ── OAuth2 client_credentials flow ──────────────────────────────────
    const tokenManager = new OAuth2TokenManager(oauth2, customFetch);

    // SDK requires apiKey at init — use a dummy value
    providerOptions.apiKey = 'OAUTH2_AUTH';
    if (headers) {
      providerOptions.headers = { ...headers };
    }

    const baseFetch = customFetch ?? globalThis.fetch;
    providerOptions.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const token = await tokenManager.getToken();

      // Build clean headers: strip dummy x-goog-api-key, set Bearer
      const h = new Headers(init?.headers);
      h.delete('x-goog-api-key');
      h.set('Authorization', `Bearer ${token}`);

      // If fullUrl is set, replace the SDK-constructed URL entirely
      const url = fullUrl ?? input;

      return baseFetch(url, { ...init, headers: h });
    }) as typeof globalThis.fetch;
  } else if (authMode === 'bearer') {
    // ── Static bearer token (backward compat) ───────────────────────────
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
    // ── Default: API key auth ───────────────────────────────────────────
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
