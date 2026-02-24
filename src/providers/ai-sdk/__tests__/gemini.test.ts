/**
 * Gemini provider tests (Vertex AI + OAuth2 only).
 *
 * Covers: OAuth2 authentication, baseURL, custom fetch, model selection,
 * custom headers, googleAuthOptions bypass, and edge cases.
 */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { createGeminiModel } from '../gemini.js';
import { createVertex } from '@ai-sdk/google-vertex';

// Mock @ai-sdk/google-vertex
vi.mock('@ai-sdk/google-vertex', () => ({
  createVertex: vi.fn().mockReturnValue(vi.fn().mockReturnValue({ modelId: 'mock-gemini-model' })),
}));

// Mock OAuth2TokenManager
const { mockGetToken, MockOAuth2TokenManager } = vi.hoisted(() => {
  const mockGetToken = vi.fn().mockResolvedValue('oauth2-access-token');
  const MockOAuth2TokenManager = vi.fn().mockImplementation(function () {
    return { getToken: mockGetToken, invalidate: vi.fn() };
  });
  return { mockGetToken, MockOAuth2TokenManager };
});

vi.mock('../oauth2-token-manager.js', () => ({
  OAuth2TokenManager: MockOAuth2TokenManager,
}));

const oauth2Config = {
  tokenUrl: 'https://auth.corp.com/oauth2/token',
  clientId: 'client-123',
  clientSecret: 'secret-456',
};

/** Helper to get the options passed to createVertex. */
function getVertexOptions() {
  return vi.mocked(createVertex).mock.calls[0][0]!;
}

/** Helper to get the model function returned by the provider. */
function getModelFn() {
  return vi.mocked(createVertex).mock.results[0].value;
}

describe('Gemini Provider (Vertex AI)', () => {
  beforeEach(() => {
    vi.mocked(createVertex).mockClear();
    vi.mocked(createVertex).mockReturnValue(
      vi.fn().mockReturnValue({ modelId: 'mock-gemini-model' }) as any,
    );
    MockOAuth2TokenManager.mockClear();
    mockGetToken.mockClear();
  });

  // ── OAuth2 Authentication ────────────────────────────────────────────

  describe('OAuth2 client_credentials auth', () => {
    it('creates OAuth2TokenManager with config', () => {
      createGeminiModel({ oauth2: oauth2Config });
      expect(MockOAuth2TokenManager).toHaveBeenCalledWith(oauth2Config, undefined);
    });

    it('passes customFetch to OAuth2TokenManager', () => {
      const customFetch = vi.fn();
      createGeminiModel({ oauth2: oauth2Config, customFetch: customFetch as any });
      expect(MockOAuth2TokenManager).toHaveBeenCalledWith(oauth2Config, customFetch);
    });

    it('installs custom fetch that sets Bearer token and strips SDK headers', async () => {
      const mockFetch = vi.fn().mockResolvedValue(new Response('ok'));
      vi.stubGlobal('fetch', mockFetch);

      createGeminiModel({ oauth2: oauth2Config });
      const opts = getVertexOptions();

      await (opts as any).fetch('https://vertex.googleapis.com/v1/models/gemini:generate', {
        headers: {
          'x-goog-api-key': 'some-key',
          Authorization: 'Bearer sdk-token',
          'Content-Type': 'application/json',
        },
      });

      const calledInit = mockFetch.mock.calls[0][1];
      const sentHeaders = new Headers(calledInit.headers);
      expect(sentHeaders.has('x-goog-api-key')).toBe(false);
      expect(sentHeaders.get('Authorization')).toBe('Bearer oauth2-access-token');
      expect(sentHeaders.get('Content-Type')).toBe('application/json');

      vi.unstubAllGlobals();
    });

    it('merges custom headers into requests', async () => {
      const mockFetch = vi.fn().mockResolvedValue(new Response('ok'));
      vi.stubGlobal('fetch', mockFetch);

      createGeminiModel({
        oauth2: oauth2Config,
        headers: { 'X-Tenant': 'corp', 'X-Request-ID': '123' },
      });
      const opts = getVertexOptions();

      await (opts as any).fetch('https://vertex.googleapis.com/v1/test', {
        headers: {},
      });

      const sentHeaders = new Headers(mockFetch.mock.calls[0][1].headers);
      expect(sentHeaders.get('X-Tenant')).toBe('corp');
      expect(sentHeaders.get('X-Request-ID')).toBe('123');
      expect(sentHeaders.get('Authorization')).toBe('Bearer oauth2-access-token');

      vi.unstubAllGlobals();
    });
  });

  // ── Vertex Provider Configuration ────────────────────────────────────

  describe('createVertex configuration', () => {
    it('passes dummy project and location', () => {
      createGeminiModel({ oauth2: oauth2Config });
      const opts = getVertexOptions();
      expect(opts.project).toBe('custom');
      expect(opts.location).toBe('custom');
    });

    it('passes baseURL when provided', () => {
      createGeminiModel({
        oauth2: oauth2Config,
        baseURL: 'https://proxy.corp.com/vertex',
      });
      const opts = getVertexOptions();
      expect(opts.baseURL).toBe('https://proxy.corp.com/vertex');
    });

    it('omits baseURL when not provided', () => {
      createGeminiModel({ oauth2: oauth2Config });
      const opts = getVertexOptions();
      expect(opts.baseURL).toBeUndefined();
    });

    it('provides a no-op googleAuthOptions to suppress ADC', () => {
      createGeminiModel({ oauth2: oauth2Config });
      const opts = getVertexOptions();
      expect(opts.googleAuthOptions).toBeDefined();
      expect(opts.googleAuthOptions!.authClient).toBeDefined();
    });

    it('provides a custom fetch function', () => {
      createGeminiModel({ oauth2: oauth2Config });
      const opts = getVertexOptions();
      expect(opts.fetch).toBeDefined();
      expect(typeof opts.fetch).toBe('function');
    });
  });

  // ── Custom Fetch ─────────────────────────────────────────────────────

  describe('customFetch', () => {
    it('wraps custom fetch with auth injection', async () => {
      const customFetch = vi.fn().mockResolvedValue(new Response('ok'));
      createGeminiModel({ oauth2: oauth2Config, customFetch: customFetch as any });
      const opts = getVertexOptions();

      await (opts as any).fetch('https://api.example.com', {
        headers: { 'x-goog-api-key': 'dummy' },
      });

      expect(customFetch).toHaveBeenCalled();
      const sentHeaders = new Headers(customFetch.mock.calls[0][1].headers);
      expect(sentHeaders.has('x-goog-api-key')).toBe(false);
      expect(sentHeaders.get('Authorization')).toBe('Bearer oauth2-access-token');
    });
  });

  // ── Model Selection ──────────────────────────────────────────────────

  describe('Model selection', () => {
    it('defaults to gemini-2.5-flash', () => {
      createGeminiModel({ oauth2: oauth2Config });
      expect(getModelFn()).toHaveBeenCalledWith('gemini-2.5-flash');
    });

    it('accepts gemini-2.5-pro', () => {
      createGeminiModel({ oauth2: oauth2Config, model: 'gemini-2.5-pro' });
      expect(getModelFn()).toHaveBeenCalledWith('gemini-2.5-pro');
    });

    it('accepts gemini-2.0-flash', () => {
      createGeminiModel({ oauth2: oauth2Config, model: 'gemini-2.0-flash' });
      expect(getModelFn()).toHaveBeenCalledWith('gemini-2.0-flash');
    });

    it('accepts gemini-1.5-pro (legacy)', () => {
      createGeminiModel({ oauth2: oauth2Config, model: 'gemini-1.5-pro' });
      expect(getModelFn()).toHaveBeenCalledWith('gemini-1.5-pro');
    });

    it('accepts gemini-3-flash-preview', () => {
      createGeminiModel({ oauth2: oauth2Config, model: 'gemini-3-flash-preview' });
      expect(getModelFn()).toHaveBeenCalledWith('gemini-3-flash-preview');
    });

    it('accepts arbitrary model IDs (future-proofing)', () => {
      createGeminiModel({ oauth2: oauth2Config, model: 'gemini-4.0-ultra' });
      expect(getModelFn()).toHaveBeenCalledWith('gemini-4.0-ultra');
    });
  });

  // ── Return Value ─────────────────────────────────────────────────────

  describe('Return value', () => {
    it('returns a LanguageModel', () => {
      const model = createGeminiModel({ oauth2: oauth2Config });
      expect(model).toBeDefined();
      expect((model as any).modelId).toBe('mock-gemini-model');
    });
  });
});
