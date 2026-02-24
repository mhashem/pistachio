/**
 * OAuth2 client_credentials token lifecycle manager.
 *
 * Uses google-auth-library's OAuth2Client to fetch and refresh tokens.
 * Caches them until near-expiry, and coalesces concurrent requests to
 * prevent thundering-herd issues.
 */
import { logger } from '../../core/logger.js';
import { OAuth2Client } from 'google-auth-library';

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
  private oauth2Client: OAuth2Client;
  private cached: CachedToken | null = null;
  private inflight: Promise<string> | null = null;
  private fetchFn: typeof globalThis.fetch;

  constructor(config: OAuth2Config, fetchFn?: typeof globalThis.fetch) {
    this.config = config;
    this.fetchFn = fetchFn ?? globalThis.fetch;
    this.oauth2Client = new OAuth2Client(config.clientId, config.clientSecret, config.tokenUrl);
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
    this.oauth2Client.revokeCredentials().catch(() => {
      // best-effort revoke; ignore errors
    });
  }

  private async fetchToken(): Promise<string> {
    const { tokenUrl, clientId, clientSecret, bufferMs = 60_000 } = this.config;

    logger.info(`OAuth2 token request to: ${tokenUrl}`);
    logger.info(`OAuth2 clientId: ${clientId}`);

    try {
      // If we have a refresh token cached, try refreshing first
      const currentCredentials = this.oauth2Client.credentials;
      if (currentCredentials.refresh_token) {
        logger.info('OAuth2: refreshing token using refresh_token');
        const { credentials } = await this.oauth2Client.refreshAccessToken();
        this.oauth2Client.setCredentials(credentials);

        const accessToken = credentials.access_token;
        if (!accessToken) {
          throw new Error('OAuth2 refresh response missing access_token');
        }

        const expiresIn = credentials.expiry_date
          ? (credentials.expiry_date - Date.now()) / 1000
          : 3600;

        this.cached = {
          accessToken,
          expiresAt: Date.now() + expiresIn * 1000 - bufferMs,
        };

        logger.info('OAuth2: token refreshed successfully');
        return accessToken;
      }

      // No refresh token — use client_credentials grant via token endpoint
      logger.info('OAuth2: fetching new token via client_credentials grant');

      const body = new URLSearchParams({ grant_type: 'client_credentials' });
      const credentials = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');

      const res = await this.fetchFn(tokenUrl, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${credentials}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: body.toString(),
      });

      if (!res.ok) {
        const responseBody = await res.text().catch(() => '');
        const responseInfo = {
          status: res.status,
          statusText: res.statusText,
          headers: Object.fromEntries(res.headers.entries()),
          body: responseBody,
        };
        logger.error(`OAuth2 token error response: ${JSON.stringify(responseInfo, null, 2)}`);
        throw new Error(
          `OAuth2 token fetch failed: ${res.status} ${res.statusText}${responseBody ? ` — ${responseBody}` : ''}`,
        );
      }

      const data = await res.json();
      logger.info(`OAuth2 token response keys: ${Object.keys(data).join(', ')}`);
      logger.info(`OAuth2 access_token present: ${data.access_token}`);

      if (!data.access_token) {
        throw new Error('OAuth2 token response missing access_token');
      }

      // Store credentials on the OAuth2Client so future refreshes work
      const oauthCredentials: Record<string, unknown> = {
        access_token: data.access_token,
        token_type: data.token_type ?? 'Bearer',
      };
      if (data.refresh_token) {
        oauthCredentials.refresh_token = data.refresh_token;
      }
      if (data.expires_in) {
        oauthCredentials.expiry_date = Date.now() + data.expires_in * 1000;
      }
      this.oauth2Client.setCredentials(oauthCredentials as any);

      const expiresIn: number = data.expires_in ?? 3600;
      this.cached = {
        accessToken: data.access_token,
        expiresAt: Date.now() + expiresIn * 1000 - bufferMs,
      };

      logger.info('OAuth2: token fetched successfully');
      return this.cached.accessToken;
    } catch (err: any) {
      logger.error(`OAuth2 token fetch error: ${err.message}`);
      throw err;
    }
  }
}
