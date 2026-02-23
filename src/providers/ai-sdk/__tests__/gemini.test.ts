/**
 * Comprehensive Gemini provider tests.
 *
 * Covers: authentication modes, headers, baseURL, fullUrl, model selection,
 * custom fetch, OAuth2 integration, and edge cases.
 */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { createGeminiModel } from '../gemini.js';
import { createGoogleGenerativeAI } from '@ai-sdk/google';

// Mock @ai-sdk/google
vi.mock('@ai-sdk/google', () => ({
  createGoogleGenerativeAI: vi
    .fn()
    .mockReturnValue(vi.fn().mockReturnValue({ modelId: 'mock-gemini-model' })),
}));

// Mock OAuth2TokenManager — vi.hoisted ensures these are available inside the hoisted vi.mock factory
const { mockGetToken, mockInvalidate, MockOAuth2TokenManager } = vi.hoisted(() => {
  const mockGetToken = vi.fn().mockResolvedValue('oauth2-access-token');
  const mockInvalidate = vi.fn();
  const MockOAuth2TokenManager = vi.fn().mockImplementation(function () {
    return { getToken: mockGetToken, invalidate: mockInvalidate };
  });
  return { mockGetToken, mockInvalidate, MockOAuth2TokenManager };
});

vi.mock('../oauth2-token-manager.js', () => ({
  OAuth2TokenManager: MockOAuth2TokenManager,
}));

/** Helper to get the provider options passed to createGoogleGenerativeAI. */
function getProviderOptions() {
  return vi.mocked(createGoogleGenerativeAI).mock.calls[0][0]!;
}

/** Helper to get the model function returned by the provider. */
function getModelFn() {
  return vi.mocked(createGoogleGenerativeAI).mock.results[0].value;
}

describe('Gemini Provider', () => {
  beforeEach(() => {
    vi.mocked(createGoogleGenerativeAI).mockClear();
    vi.mocked(createGoogleGenerativeAI).mockReturnValue(
      vi.fn().mockReturnValue({ modelId: 'mock-gemini-model' }) as any,
    );
    MockOAuth2TokenManager.mockClear();
    mockGetToken.mockClear();
  });

  // ── Authentication ──────────────────────────────────────────────────────

  describe('API Key auth (default)', () => {
    it('passes apiKey to provider options', () => {
      createGeminiModel({ apiKey: 'test-api-key' });
      const opts = getProviderOptions();
      expect(opts.apiKey).toBe('test-api-key');
    });

    it('does not set Authorization header', () => {
      createGeminiModel({ apiKey: 'test-api-key' });
      const opts = getProviderOptions();
      expect(opts.headers).toBeUndefined();
    });

    it('works with explicit authMode=apiKey', () => {
      createGeminiModel({ apiKey: 'key', authMode: 'apiKey' });
      const opts = getProviderOptions();
      expect(opts.apiKey).toBe('key');
      expect(opts.headers).toBeUndefined();
    });
  });

  describe('Bearer token auth', () => {
    it('sets Authorization: Bearer header', () => {
      createGeminiModel({ apiKey: 'my-token', authMode: 'bearer' });
      const opts = getProviderOptions();
      expect(opts.headers).toEqual(
        expect.objectContaining({
          Authorization: 'Bearer my-token',
        }),
      );
    });

    it('passes dummy apiKey to satisfy SDK init requirement', () => {
      createGeminiModel({ apiKey: 'my-token', authMode: 'bearer' });
      const opts = getProviderOptions();
      expect(opts.apiKey).toBe('BEARER_AUTH');
    });

    it('installs custom fetch that strips x-goog-api-key header', async () => {
      const mockFetch = vi.fn().mockResolvedValue(new Response('ok'));
      vi.stubGlobal('fetch', mockFetch);

      createGeminiModel({ apiKey: 'my-token', authMode: 'bearer' });
      const opts = getProviderOptions();

      // The SDK would call opts.fetch with x-goog-api-key header
      await opts.fetch!('https://api.example.com', {
        headers: {
          'x-goog-api-key': 'BEARER_AUTH',
          Authorization: 'Bearer my-token',
          'Content-Type': 'application/json',
        },
      } as any);

      const calledInit = mockFetch.mock.calls[0][1];
      const sentHeaders = new Headers(calledInit.headers);
      expect(sentHeaders.has('x-goog-api-key')).toBe(false);
      expect(sentHeaders.get('Authorization')).toBe('Bearer my-token');
      expect(sentHeaders.get('Content-Type')).toBe('application/json');

      vi.unstubAllGlobals();
    });

    it('merges custom headers with Authorization header', () => {
      createGeminiModel({
        apiKey: 'token',
        authMode: 'bearer',
        headers: { 'X-Request-ID': '123', 'X-Tenant': 'corp' },
      });
      const opts = getProviderOptions();
      expect(opts.headers).toEqual({
        'X-Request-ID': '123',
        'X-Tenant': 'corp',
        Authorization: 'Bearer token',
      });
    });

    it('Authorization header overrides custom Authorization header', () => {
      createGeminiModel({
        apiKey: 'correct-token',
        authMode: 'bearer',
        headers: { Authorization: 'Bearer wrong-token' },
      });
      const opts = getProviderOptions();
      // The bearer auth should override any custom Authorization header
      expect(opts.headers?.Authorization).toBe('Bearer correct-token');
    });
  });

  describe('Custom headers with API key auth', () => {
    it('passes headers alongside apiKey', () => {
      createGeminiModel({
        apiKey: 'key',
        headers: { 'X-Custom': 'value' },
      });
      const opts = getProviderOptions();
      expect(opts.apiKey).toBe('key');
      expect(opts.headers).toEqual({ 'X-Custom': 'value' });
    });
  });

  // ── OAuth2 ──────────────────────────────────────────────────────────────

  describe('OAuth2 client_credentials auth', () => {
    const oauth2Config = {
      tokenUrl: 'https://auth.corp.com/oauth2/token',
      clientId: 'client-123',
      clientSecret: 'secret-456',
    };

    it('creates OAuth2TokenManager with config', () => {
      createGeminiModel({ oauth2: oauth2Config });
      expect(MockOAuth2TokenManager).toHaveBeenCalledWith(oauth2Config, undefined);
    });

    it('passes customFetch to OAuth2TokenManager', () => {
      const customFetch = vi.fn();
      createGeminiModel({ oauth2: oauth2Config, customFetch: customFetch as any });
      expect(MockOAuth2TokenManager).toHaveBeenCalledWith(oauth2Config, customFetch);
    });

    it('sets dummy apiKey OAUTH2_AUTH for SDK init', () => {
      createGeminiModel({ oauth2: oauth2Config });
      const opts = getProviderOptions();
      expect(opts.apiKey).toBe('OAUTH2_AUTH');
    });

    it('installs custom fetch that swaps auth headers', async () => {
      const mockFetch = vi.fn().mockResolvedValue(new Response('ok'));
      vi.stubGlobal('fetch', mockFetch);

      createGeminiModel({ oauth2: oauth2Config });
      const opts = getProviderOptions();

      await opts.fetch!('https://generativelanguage.googleapis.com/v1beta/models/gemini:generate', {
        headers: {
          'x-goog-api-key': 'OAUTH2_AUTH',
          'Content-Type': 'application/json',
        },
      } as any);

      const calledInit = mockFetch.mock.calls[0][1];
      const sentHeaders = new Headers(calledInit.headers);
      expect(sentHeaders.has('x-goog-api-key')).toBe(false);
      expect(sentHeaders.get('Authorization')).toBe('Bearer oauth2-access-token');
      expect(sentHeaders.get('Content-Type')).toBe('application/json');

      vi.unstubAllGlobals();
    });

    it('does not require apiKey when oauth2 is set', () => {
      // Should not throw — apiKey is optional with OAuth2
      const model = createGeminiModel({ oauth2: oauth2Config });
      expect(model).toBeDefined();
    });

    it('merges custom headers with OAuth2', () => {
      createGeminiModel({
        oauth2: oauth2Config,
        headers: { 'X-Tenant': 'corp' },
      });
      const opts = getProviderOptions();
      expect(opts.headers).toEqual({ 'X-Tenant': 'corp' });
    });
  });

  // ── Full URL override ──────────────────────────────────────────────────

  describe('fullUrl override', () => {
    const oauth2Config = {
      tokenUrl: 'https://auth.corp.com/oauth2/token',
      clientId: 'client-123',
      clientSecret: 'secret-456',
    };

    it('replaces SDK-constructed URL when fullUrl + oauth2 set', async () => {
      const mockFetch = vi.fn().mockResolvedValue(new Response('ok'));
      vi.stubGlobal('fetch', mockFetch);

      createGeminiModel({
        oauth2: oauth2Config,
        fullUrl: 'https://proxy.corp.com/gemini/generateContent',
      });
      const opts = getProviderOptions();

      await opts.fetch!(
        'https://generativelanguage.googleapis.com/v1beta/models/gemini:generate',
        { headers: { 'x-goog-api-key': 'OAUTH2_AUTH' } } as any,
      );

      // First arg should be the fullUrl, not the SDK URL
      expect(mockFetch.mock.calls[0][0]).toBe('https://proxy.corp.com/gemini/generateContent');

      vi.unstubAllGlobals();
    });

    it('preserves SDK URL when no fullUrl set with oauth2', async () => {
      const mockFetch = vi.fn().mockResolvedValue(new Response('ok'));
      vi.stubGlobal('fetch', mockFetch);

      createGeminiModel({ oauth2: oauth2Config });
      const opts = getProviderOptions();

      const sdkUrl = 'https://generativelanguage.googleapis.com/v1beta/models/gemini:generate';
      await opts.fetch!(sdkUrl, { headers: { 'x-goog-api-key': 'OAUTH2_AUTH' } } as any);

      expect(mockFetch.mock.calls[0][0]).toBe(sdkUrl);

      vi.unstubAllGlobals();
    });
  });

  // ── Base URL / Proxy ──────────────────────────────────────────────────

  describe('baseURL', () => {
    it('passes baseURL for Apigee proxy', () => {
      createGeminiModel({
        apiKey: 'key',
        baseURL: 'https://apigee.corp.com/gemini/v1beta',
      });
      const opts = getProviderOptions();
      expect(opts.baseURL).toBe('https://apigee.corp.com/gemini/v1beta');
    });

    it('omits baseURL when not provided (uses SDK default)', () => {
      createGeminiModel({ apiKey: 'key' });
      const opts = getProviderOptions();
      expect(opts.baseURL).toBeUndefined();
    });

    it('works with bearer auth + baseURL (enterprise scenario)', () => {
      createGeminiModel({
        apiKey: 'bearer-token',
        authMode: 'bearer',
        baseURL: 'https://apigee.corp.com/gemini',
      });
      const opts = getProviderOptions();
      expect(opts.baseURL).toBe('https://apigee.corp.com/gemini');
      expect(opts.headers?.Authorization).toBe('Bearer bearer-token');
      expect(opts.apiKey).toBe('BEARER_AUTH');
    });
  });

  // ── Custom fetch ──────────────────────────────────────────────────────

  describe('customFetch', () => {
    it('passes custom fetch for API key auth', () => {
      const customFetch = vi.fn();
      createGeminiModel({ apiKey: 'key', customFetch: customFetch as any });
      const opts = getProviderOptions();
      expect(opts.fetch).toBe(customFetch);
    });

    it('omits fetch for API key auth when not provided', () => {
      createGeminiModel({ apiKey: 'key' });
      const opts = getProviderOptions();
      expect(opts.fetch).toBeUndefined();
    });

    it('wraps custom fetch in bearer mode to strip x-goog-api-key', async () => {
      const customFetch = vi.fn().mockResolvedValue(new Response('ok'));
      createGeminiModel({ apiKey: 'token', authMode: 'bearer', customFetch: customFetch as any });
      const opts = getProviderOptions();

      // fetch should be a wrapper, not the raw customFetch
      expect(opts.fetch).not.toBe(customFetch);

      await opts.fetch!('https://api.example.com', {
        headers: { 'x-goog-api-key': 'BEARER_AUTH', Authorization: 'Bearer token' },
      } as any);

      // The wrapper should call the user's customFetch (not globalThis.fetch)
      expect(customFetch).toHaveBeenCalled();
      const sentHeaders = new Headers(customFetch.mock.calls[0][1].headers);
      expect(sentHeaders.has('x-goog-api-key')).toBe(false);
    });
  });

  // ── Model selection ───────────────────────────────────────────────────

  describe('Model selection', () => {
    it('defaults to gemini-2.5-flash', () => {
      createGeminiModel({ apiKey: 'key' });
      expect(getModelFn()).toHaveBeenCalledWith('gemini-2.5-flash');
    });

    it('accepts gemini-2.5-pro', () => {
      createGeminiModel({ apiKey: 'key', model: 'gemini-2.5-pro' });
      expect(getModelFn()).toHaveBeenCalledWith('gemini-2.5-pro');
    });

    it('accepts gemini-2.0-flash', () => {
      createGeminiModel({ apiKey: 'key', model: 'gemini-2.0-flash' });
      expect(getModelFn()).toHaveBeenCalledWith('gemini-2.0-flash');
    });

    it('accepts gemini-1.5-pro (legacy)', () => {
      createGeminiModel({ apiKey: 'key', model: 'gemini-1.5-pro' });
      expect(getModelFn()).toHaveBeenCalledWith('gemini-1.5-pro');
    });

    it('accepts gemini-1.5-flash (legacy)', () => {
      createGeminiModel({ apiKey: 'key', model: 'gemini-1.5-flash' });
      expect(getModelFn()).toHaveBeenCalledWith('gemini-1.5-flash');
    });

    it('accepts gemini-3-flash-preview', () => {
      createGeminiModel({ apiKey: 'key', model: 'gemini-3-flash-preview' });
      expect(getModelFn()).toHaveBeenCalledWith('gemini-3-flash-preview');
    });

    it('accepts gemini-3-pro-preview', () => {
      createGeminiModel({ apiKey: 'key', model: 'gemini-3-pro-preview' });
      expect(getModelFn()).toHaveBeenCalledWith('gemini-3-pro-preview');
    });

    it('accepts gemini-3.1-pro-preview', () => {
      createGeminiModel({ apiKey: 'key', model: 'gemini-3.1-pro-preview' });
      expect(getModelFn()).toHaveBeenCalledWith('gemini-3.1-pro-preview');
    });

    it('accepts gemini-2.5-flash-lite', () => {
      createGeminiModel({ apiKey: 'key', model: 'gemini-2.5-flash-lite' });
      expect(getModelFn()).toHaveBeenCalledWith('gemini-2.5-flash-lite');
    });

    it('accepts arbitrary model IDs (future-proofing)', () => {
      createGeminiModel({ apiKey: 'key', model: 'gemini-4.0-ultra' });
      expect(getModelFn()).toHaveBeenCalledWith('gemini-4.0-ultra');
    });
  });

  // ── Return value ──────────────────────────────────────────────────────

  describe('Return value', () => {
    it('returns a LanguageModel', () => {
      const model = createGeminiModel({ apiKey: 'key' });
      expect(model).toBeDefined();
      expect((model as any).modelId).toBe('mock-gemini-model');
    });
  });
});
