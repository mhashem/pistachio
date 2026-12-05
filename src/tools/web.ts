import * as https from 'https';
import * as http from 'http';
import { URL } from 'url';
import { Tool } from '../types/tools.js';

const MAX_CONTENT = 50_000; // chars — prevents flooding the context window

/**
 * Detect whether a response body is HTML based on content-type header or
 * leading markup in the body itself.
 */
export function isHtml(body: string, contentType?: string): boolean {
  if (contentType && contentType.toLowerCase().includes('text/html')) return true;
  const trimmed = body.trimStart().toLowerCase();
  return trimmed.startsWith('<html') || trimmed.startsWith('<!doctype');
}

/**
 * Best-effort conversion of an HTML string into readable Markdown.
 * This is intentionally lightweight — no DOM parser dependency.
 */
export function htmlToMarkdown(html: string): string {
  let md = html;

  // 1. Strip entire blocks that add noise
  md = md.replace(/<script[\s\S]*?<\/script>/gi, '');
  md = md.replace(/<style[\s\S]*?<\/style>/gi, '');
  md = md.replace(/<nav[\s\S]*?<\/nav>/gi, '');
  md = md.replace(/<footer[\s\S]*?<\/footer>/gi, '');
  md = md.replace(/<header[\s\S]*?<\/header>/gi, '');

  // 2. Block-level conversions (order matters)

  // Pre / code blocks — must come before <p> (which would match <pre> otherwise)
  md = md.replace(/<pre[^>]*>([\s\S]*?)<\/pre>/gi, (_m, inner: string) => {
    return '\n\n```\n' + inner + '\n```\n\n';
  });

  // Headings h1–h6
  md = md.replace(/<h1[^>]*>([\s\S]*?)<\/h1>/gi, '\n\n# $1\n\n');
  md = md.replace(/<h2[^>]*>([\s\S]*?)<\/h2>/gi, '\n\n## $1\n\n');
  md = md.replace(/<h3[^>]*>([\s\S]*?)<\/h3>/gi, '\n\n### $1\n\n');
  md = md.replace(/<h4[^>]*>([\s\S]*?)<\/h4>/gi, '\n\n#### $1\n\n');
  md = md.replace(/<h5[^>]*>([\s\S]*?)<\/h5>/gi, '\n\n##### $1\n\n');
  md = md.replace(/<h6[^>]*>([\s\S]*?)<\/h6>/gi, '\n\n###### $1\n\n');

  // Paragraphs — (?![a-z]) prevents matching <pre>, <param>, etc.
  md = md.replace(/<p(?![a-z])[^>]*>/gi, '\n\n');
  md = md.replace(/<\/p>/gi, '\n\n');

  // Inline code
  md = md.replace(/<code[^>]*>([\s\S]*?)<\/code>/gi, (_m, inner: string) => '`' + inner + '`');

  // Links
  md = md.replace(
    /<a[^>]+href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi,
    (_m, href: string, text: string) => '[' + text + '](' + href + ')',
  );

  // Bold — (?![a-z]) prevents matching <body>, <br>, <blockquote>, etc.
  md = md.replace(/<(?:strong|b(?![a-z]))[^>]*>([\s\S]*?)<\/(?:strong|b)>/gi, '**$1**');

  // Italic — (?![a-z]) prevents matching <img>, <input>, etc.
  md = md.replace(/<(?:em|i(?![a-z]))[^>]*>([\s\S]*?)<\/(?:em|i)>/gi, '*$1*');

  // Line breaks
  md = md.replace(/<br\s*\/?>/gi, '\n');

  // Lists — strip wrapper tags, convert items
  md = md.replace(/<\/?(?:ul|ol)[^>]*>/gi, '\n');
  md = md.replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, '- $1\n');

  // Blockquotes
  md = md.replace(/<blockquote[^>]*>([\s\S]*?)<\/blockquote>/gi, (_match, inner: string) => {
    const lines = inner.trim().split('\n');
    return '\n\n' + lines.map((l: string) => `> ${l}`).join('\n') + '\n\n';
  });

  // 3. Strip all remaining HTML tags
  md = md.replace(/<[^>]+>/g, '');

  // 4. Decode common HTML entities
  md = md.replace(/&amp;/g, '&');
  md = md.replace(/&lt;/g, '<');
  md = md.replace(/&gt;/g, '>');
  md = md.replace(/&quot;/g, '"');
  md = md.replace(/&#39;/g, "'");
  md = md.replace(/&nbsp;/g, ' ');

  // 5. Collapse 3+ consecutive blank lines to 2
  md = md.replace(/\n{3,}/g, '\n\n');

  return md.trim();
}

export class WebFetchTool implements Tool {
  name = 'web_fetch';
  description =
    'Fetch the text content of a URL. Useful for reading documentation, GitHub raw files, APIs, or any web resource. Returns up to 50,000 characters.';
  // Asks first: a URL can carry workspace data to any host (a fetched page can prompt that).
  isSafe = false;
  parameters = {
    type: 'object',
    properties: {
      url: { type: 'string', description: 'The fully-qualified URL to fetch (http or https).' },
    },
    required: ['url'],
  };

  confirmMessage = (args: { url?: string }) => `Agent wants to fetch ${args.url}`;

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
          // Follow redirects on the same host. Another host is reported instead: fetching it
          // goes through approval again (an approved host could otherwise bounce data anywhere).
          if ([301, 302, 303, 307, 308].includes(res.statusCode ?? 0) && res.headers.location) {
            res.resume(); // drain and discard
            const next = new URL(res.headers.location, url); // Location may be relative
            if (next.host !== parsed.host) {
              return resolve(
                `Redirected to a different host: ${next.href}\nFetch that URL to follow the redirect.`,
              );
            }
            this._fetch(next.href, redirectDepth + 1)
              .then(resolve)
              .catch(reject);
            return;
          }

          if (res.statusCode && res.statusCode >= 400) {
            res.resume();
            return reject(new Error(`HTTP ${res.statusCode} ${res.statusMessage ?? ''} — ${url}`));
          }

          const contentType = res.headers['content-type'] ?? '';

          res.setEncoding('utf8');
          let body = '';
          let truncated = false;

          res.on('data', (chunk: string) => {
            if (truncated) return;
            body += chunk;
            if (body.length >= MAX_CONTENT) {
              truncated = true;
              req.destroy();
              let result = body;
              if (isHtml(result, contentType)) {
                result = htmlToMarkdown(result);
              }
              resolve(
                result.slice(0, MAX_CONTENT) +
                  `\n\n[Truncated — content exceeded ${MAX_CONTENT.toLocaleString()} chars]`,
              );
            }
          });

          res.on('end', () => {
            if (!truncated) {
              let result = body;
              if (isHtml(result, contentType)) {
                result = htmlToMarkdown(result);
              }
              if (result.length > MAX_CONTENT) {
                resolve(
                  result.slice(0, MAX_CONTENT) +
                    `\n\n[Truncated — content exceeded ${MAX_CONTENT.toLocaleString()} chars]`,
                );
              } else {
                resolve(result);
              }
            }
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
