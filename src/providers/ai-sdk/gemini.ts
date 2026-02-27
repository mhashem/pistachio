import { createVertex } from '@ai-sdk/google-vertex';
import type { LanguageModel } from 'ai';
import { OAuth2TokenManager, type OAuth2Config } from './oauth2-token-manager.js';
import { logger } from '../../core/logger.js';

export type { OAuth2Config } from './oauth2-token-manager.js';

export interface GeminiModelOptions {
  model?: string;
  baseURL?: string;
  customFetch?: typeof globalThis.fetch;
  headers?: Record<string, string>;
  project?: string;
  location?: string;
  /** OAuth2 client_credentials config (required). */
  oauth2: OAuth2Config;
}

export function createGeminiModel(options: GeminiModelOptions): LanguageModel {
  const {
    model = 'gemini-2.5-flash',
    baseURL,
    customFetch,
    headers,
    oauth2,
    project,
    location,
  } = options;

  const tokenManager = new OAuth2TokenManager(oauth2, customFetch);
  const baseFetch = customFetch ?? globalThis.fetch;

  const authFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : input.toString();
    logger.debug('[Gemini] fetch request', { url, method: init?.method ?? 'GET' });
    const token = await tokenManager.getToken();
    const h = new Headers(init?.headers);
    h.delete('x-goog-api-key');
    h.delete('Authorization');
    h.set('Authorization', `Bearer ${token}`);
    if (headers) {
      for (const [k, v] of Object.entries(headers)) {
        h.set(k, v);
      }
    }
    return baseFetch(input, { ...init, headers: h });
  }) as typeof globalThis.fetch;

  const provider = createVertex({
    // Project/location are required by the Vertex AI SDK; use 'custom' as dummy
    // values if not provided, assuming routing is handled by baseURL/OAuth2.
    project: project ?? 'custom',
    location: location ?? 'custom',
    baseURL: baseURL,
    fetch: authFetch,
    // Suppress google-auth-library ADC by providing a no-op authClient
    googleAuthOptions: {
      authClient: {
        getAccessToken: async () => ({ token: 'bypassed' }),
        getRequestHeaders: async () => ({}),
      } as any,
    },
  });

  return provider(model);
}
