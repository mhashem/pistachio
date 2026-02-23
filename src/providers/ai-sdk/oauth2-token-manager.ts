/**
 * OAuth2 client_credentials token lifecycle manager.
 *
 * Fetches access tokens from an OAuth2 token endpoint using Basic auth,
 * caches them until near-expiry, and coalesces concurrent requests to
 * prevent thundering-herd issues.
 */

export interface OAuth2Config {
  tokenUrl: string;
  clientId: string;
  clientSecret: string;
  /** Milliseconds before expiry to trigger a refresh. Default: 60_000 (1 min). */
  bufferMs?: number;
}

interface CachedToken {
  accessToken: string;
  expiresAt: number; // Date.now() + expires_in * 1000 - bufferMs
}

export class OAuth2TokenManager {
  private config: OAuth2Config;
  private fetchFn: typeof globalThis.fetch;
  private cached: CachedToken | null = null;
  private inflight: Promise<string> | null = null;

  constructor(config: OAuth2Config, fetchFn?: typeof globalThis.fetch) {
    this.config = config;
    this.fetchFn = fetchFn ?? globalThis.fetch;
  }

  /**
   * Returns a valid access token, fetching a new one if the cached token
   * is expired or about to expire. Concurrent calls share a single fetch.
   */
  async getToken(): Promise<string> {
    if (this.cached && Date.now() < this.cached.expiresAt) {
      return this.cached.accessToken;
    }

    // Coalesce concurrent callers — only one fetch in flight at a time
    if (this.inflight) {
      return this.inflight;
    }

    this.inflight = this.fetchToken();
    try {
      return await this.inflight;
    } finally {
      this.inflight = null;
    }
  }

  /** Force-clear the cached token so the next getToken() re-fetches. */
  invalidate(): void {
    this.cached = null;
  }

  private async fetchToken(): Promise<string> {
    const { tokenUrl, clientId, clientSecret, bufferMs = 60_000 } = this.config;

    const credentials = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');

    const res = await this.fetchFn(tokenUrl, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${credentials}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: 'grant_type=client_credentials',
    });

    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(
        `OAuth2 token fetch failed: ${res.status} ${res.statusText}${body ? ` — ${body}` : ''}`,
      );
    }

    const data = await res.json();

    if (!data.access_token) {
      throw new Error('OAuth2 token response missing access_token');
    }

    const expiresIn: number = data.expires_in ?? 3600;
    this.cached = {
      accessToken: data.access_token,
      expiresAt: Date.now() + expiresIn * 1000 - bufferMs,
    };

    return this.cached.accessToken;
  }
}
