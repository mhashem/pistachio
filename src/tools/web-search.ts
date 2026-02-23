import { Tool } from '../types/tools.js';

export class WebSearchTool implements Tool {
  name = 'web_search';
  description =
    'Search the web for information. Returns search result titles, URLs, and snippets. ' +
    'Use this to find documentation, look up error messages, or research current information.';
  isSafe = true;
  parameters = {
    type: 'object',
    properties: {
      query: { type: 'string', description: 'Search query.' },
      max_results: {
        type: 'number',
        description: 'Maximum number of results (default 5, max 10).',
      },
    },
    required: ['query'],
  };

  async execute({
    query,
    max_results = 5,
  }: {
    query: string;
    max_results?: number;
  }): Promise<string> {
    const limit = Math.min(max_results, 10);
    const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;

    try {
      const mod = await import('node:https');
      const html = await new Promise<string>((resolve, reject) => {
        const req = mod.get(
          url,
          {
            headers: { 'User-Agent': 'Mozilla/5.0 (compatible; Pistachio/1.0)' },
            timeout: 10_000,
          },
          (res: any) => {
            if (res.statusCode !== 200) {
              res.resume();
              return reject(new Error(`HTTP ${res.statusCode}`));
            }
            res.setEncoding('utf8');
            let body = '';
            res.on('data', (c: string) => {
              body += c;
            });
            res.on('end', () => resolve(body));
            res.on('error', reject);
          },
        );
        req.on('timeout', () => {
          req.destroy();
          reject(new Error('Timeout'));
        });
        req.on('error', reject);
      });

      // Parse results from DuckDuckGo HTML
      const results: { title: string; url: string; snippet: string }[] = [];

      // Match result blocks — DuckDuckGo HTML uses class="result__a" for links
      const linkRegex = /class="result__a"[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi;
      const snippetRegex = /class="result__snippet"[^>]*>([\s\S]*?)<\/[a-z]/gi;

      const links = [...html.matchAll(linkRegex)];
      const snippets = [...html.matchAll(snippetRegex)];

      for (let i = 0; i < Math.min(links.length, limit); i++) {
        const rawUrl = links[i][1];
        // DuckDuckGo wraps URLs in a redirect — extract the actual URL
        const actualUrl = rawUrl.includes('uddg=')
          ? decodeURIComponent(rawUrl.split('uddg=')[1]?.split('&')[0] ?? rawUrl)
          : rawUrl;
        const title = links[i][2].replace(/<[^>]+>/g, '').trim();
        const snippet = snippets[i]?.[1]?.replace(/<[^>]+>/g, '').trim() ?? '';

        results.push({ title, url: actualUrl, snippet });
      }

      if (results.length === 0) {
        return `No results found for: ${query}`;
      }

      return results
        .map((r, i) => `${i + 1}. ${r.title}\n   ${r.url}\n   ${r.snippet}`)
        .join('\n\n');
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : String(error);
      return `Search failed: ${msg}. Try rephrasing your query.`;
    }
  }
}
