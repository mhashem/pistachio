import { describe, it, expect, vi, beforeEach } from 'vitest';
import { OAuth2TokenManager } from '../oauth2-token-manager.js';

const BASE_CONFIG = {
  tokenUrl: 'https://auth.example.com/oauth2/token',
  clientId: 'my-client-id',
  clientSecret: 'my-client-secret',
};

function makeTokenResponse(accessToken = 'tok-abc', expiresIn = 3600) {
  return new Response(JSON.stringify({ access_token: accessToken, expires_in: expiresIn }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('OAuth2TokenManager', () => {
  let mockFetch: typeof globalThis.fetch;
  let mockFetchSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    mockFetchSpy = vi.fn().mockResolvedValue(makeTokenResponse());
    mockFetch = mockFetchSpy as unknown as typeof globalThis.fetch;
  });

  it('fetches token with correct Basic auth header and body', async () => {
    const mgr = new OAuth2TokenManager(BASE_CONFIG, mockFetch);
    await mgr.getToken();

    expect(mockFetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = mockFetchSpy.mock.calls[0];
    expect(url).toBe('https://auth.example.com/oauth2/token');
    expect(init.method).toBe('POST');
    expect(init.headers['Content-Type']).toBe('application/x-www-form-urlencoded');

    const expectedBasic = Buffer.from('my-client-id:my-client-secret').toString('base64');
    expect(init.headers.Authorization).toBe(`Basic ${expectedBasic}`);
    expect(init.body).toBe('grant_type=client_credentials');
  });

  it('caches token — no re-fetch on second call', async () => {
    const mgr = new OAuth2TokenManager(BASE_CONFIG, mockFetch);
    const t1 = await mgr.getToken();
    const t2 = await mgr.getToken();

    expect(t1).toBe('tok-abc');
    expect(t2).toBe('tok-abc');
    expect(mockFetchSpy).toHaveBeenCalledTimes(1);
  });

  it('auto-refreshes when token is near expiry', async () => {
    // Token expires in 1 second, buffer is 500ms → effectively expired immediately
    mockFetchSpy
      .mockResolvedValueOnce(makeTokenResponse('tok-1', 1))
      .mockResolvedValueOnce(makeTokenResponse('tok-2', 3600));

    const mgr = new OAuth2TokenManager({ ...BASE_CONFIG, bufferMs: 500 }, mockFetch);
    const t1 = await mgr.getToken();
    expect(t1).toBe('tok-1');

    // Wait for token to "expire" (1s - 0.5s buffer = 0.5s)
    await new Promise((r) => setTimeout(r, 600));

    const t2 = await mgr.getToken();
    expect(t2).toBe('tok-2');
    expect(mockFetchSpy).toHaveBeenCalledTimes(2);
  });

  it('coalesces concurrent callers — 5 calls result in 1 fetch', async () => {
    // Slow fetch to ensure concurrency
    mockFetchSpy.mockImplementation(
      () => new Promise((resolve) => setTimeout(() => resolve(makeTokenResponse()), 50)),
    );

    const mgr = new OAuth2TokenManager(BASE_CONFIG, mockFetch);
    const results = await Promise.all([
      mgr.getToken(),
      mgr.getToken(),
      mgr.getToken(),
      mgr.getToken(),
      mgr.getToken(),
    ]);

    expect(results).toEqual(['tok-abc', 'tok-abc', 'tok-abc', 'tok-abc', 'tok-abc']);
    expect(mockFetchSpy).toHaveBeenCalledTimes(1);
  });

  it('throws on HTTP 401 error', async () => {
    mockFetchSpy.mockResolvedValue(
      new Response('Unauthorized', { status: 401, statusText: 'Unauthorized' }),
    );

    const mgr = new OAuth2TokenManager(BASE_CONFIG, mockFetch);
    await expect(mgr.getToken()).rejects.toThrow('OAuth2 token fetch failed: 401 Unauthorized');
  });

  it('throws on HTTP 500 error', async () => {
    mockFetchSpy.mockResolvedValue(
      new Response('Internal Server Error', { status: 500, statusText: 'Internal Server Error' }),
    );

    const mgr = new OAuth2TokenManager(BASE_CONFIG, mockFetch);
    await expect(mgr.getToken()).rejects.toThrow('OAuth2 token fetch failed: 500');
  });

  it('throws on malformed response (missing access_token)', async () => {
    mockFetchSpy.mockResolvedValue(
      new Response(JSON.stringify({ token_type: 'bearer' }), { status: 200 }),
    );

    const mgr = new OAuth2TokenManager(BASE_CONFIG, mockFetch);
    await expect(mgr.getToken()).rejects.toThrow('missing access_token');
  });

  it('invalidate() forces re-fetch on next getToken()', async () => {
    mockFetchSpy
      .mockResolvedValueOnce(makeTokenResponse('tok-old', 3600))
      .mockResolvedValueOnce(makeTokenResponse('tok-new', 3600));

    const mgr = new OAuth2TokenManager(BASE_CONFIG, mockFetch);
    expect(await mgr.getToken()).toBe('tok-old');
    expect(mockFetchSpy).toHaveBeenCalledTimes(1);

    mgr.invalidate();
    expect(await mgr.getToken()).toBe('tok-new');
    expect(mockFetchSpy).toHaveBeenCalledTimes(2);
  });

  it('uses injected fetch function instead of globalThis.fetch', async () => {
    const customFetchSpy = vi.fn().mockResolvedValue(makeTokenResponse('custom-tok'));
    const customFetch = customFetchSpy as unknown as typeof globalThis.fetch;
    const mgr = new OAuth2TokenManager(BASE_CONFIG, customFetch);

    const token = await mgr.getToken();
    expect(token).toBe('custom-tok');
    expect(customFetchSpy).toHaveBeenCalledTimes(1);
  });

  it('defaults expires_in to 3600 when not present in response', async () => {
    mockFetchSpy.mockResolvedValue(
      new Response(JSON.stringify({ access_token: 'tok-no-expiry' }), { status: 200 }),
    );

    const mgr = new OAuth2TokenManager(BASE_CONFIG, mockFetch);
    const token = await mgr.getToken();
    expect(token).toBe('tok-no-expiry');

    // Should still be cached (3600s default - 60s buffer = plenty of time)
    const token2 = await mgr.getToken();
    expect(token2).toBe('tok-no-expiry');
    expect(mockFetchSpy).toHaveBeenCalledTimes(1);
  });
});
