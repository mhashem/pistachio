import * as https from 'https';
import * as http from 'http';
import { URL } from 'url';
import { Tool } from '../types/tools.js';

const MAX_CONTENT = 50_000; // chars — prevents flooding the context window

export class WebFetchTool implements Tool {
  name = 'web_fetch';
  description =
    'Fetch the text content of a URL. Useful for reading documentation, GitHub raw files, APIs, or any web resource. Returns up to 50,000 characters.';
  isSafe = true;
  parameters = {
    type: 'object',
    properties: {
      url: { type: 'string', description: 'The fully-qualified URL to fetch (http or https).' },
    },
    required: ['url'],
  };

  async execute({ url }: { url: string }): Promise<string> {
    return this._fetch(url, 0);
  }

  private _fetch(url: string, redirectDepth: number): Promise<string> {
    if (redirectDepth > 5) {
      return Promise.reject(new Error('Too many redirects.'));
    }

    return new Promise((resolve, reject) => {
      let parsed: URL;
      try {
        parsed = new URL(url);
      } catch {
        return reject(new Error(`Invalid URL: ${url}`));
      }

      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return reject(
          new Error(`Unsupported protocol "${parsed.protocol}". Only http and https are allowed.`),
        );
      }

      const transport = parsed.protocol === 'https:' ? https : http;

      const req = transport.get(
        url,
        {
          headers: {
            'User-Agent': 'pistachio/1.4.0',
            Accept: 'text/html,text/plain,application/json,*/*',
          },
          timeout: 15_000,
        },
        (res) => {
          // Follow HTTP 301/302 redirects
          if ((res.statusCode === 301 || res.statusCode === 302) && res.headers.location) {
            res.resume(); // drain and discard
            this._fetch(res.headers.location, redirectDepth + 1)
              .then(resolve)
              .catch(reject);
            return;
          }

          if (res.statusCode && res.statusCode >= 400) {
            res.resume();
            return reject(new Error(`HTTP ${res.statusCode} ${res.statusMessage ?? ''} — ${url}`));
          }

          res.setEncoding('utf8');
          let body = '';
          let truncated = false;

          res.on('data', (chunk: string) => {
            if (truncated) return;
            body += chunk;
            if (body.length >= MAX_CONTENT) {
              truncated = true;
              req.destroy();
              resolve(
                body.slice(0, MAX_CONTENT) +
                  `\n\n[Truncated — content exceeded ${MAX_CONTENT.toLocaleString()} chars]`,
              );
            }
          });

          res.on('end', () => {
            if (!truncated) resolve(body);
          });

          res.on('error', reject);
        },
      );

      req.on('timeout', () => {
        req.destroy();
        reject(new Error(`Request timed out (15s) — ${url}`));
      });

      req.on('error', reject);
    });
  }
}
