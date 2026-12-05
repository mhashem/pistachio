import { beforeEach, describe, expect, it, vi } from 'vitest';
import { WebFetchTool, htmlToMarkdown, isHtml } from '../web.js';
import * as https from 'https';
import * as http from 'http';
import { EventEmitter } from 'events';

vi.mock('https', async () => {
  const actual = await vi.importActual('https');
  return { ...(actual as object), get: vi.fn() };
});

vi.mock('http', async () => {
  const actual = await vi.importActual('http');
  return { ...(actual as object), get: vi.fn() };
});

const makeReqRes = (statusCode: number, body: string, headers: Record<string, string> = {}) => {
  const res = new EventEmitter() as any;
  res.statusCode = statusCode;
  res.statusMessage = 'OK';
  res.headers = headers;
  res.setEncoding = vi.fn();
  res.resume = vi.fn();

  const req = new EventEmitter() as any;
  req.destroy = vi.fn(() => {});

  return {
    req,
    res,
    emitBody: () => {
      res.emit('data', body);
      res.emit('end');
    },
  };
};

describe('WebFetchTool', () => {
  let tool: WebFetchTool;

  beforeEach(() => {
    tool = new WebFetchTool();
    vi.clearAllMocks();
  });

  it('follows a relative redirect on the same host, reports one to another host', async () => {
    const pages: Record<string, ReturnType<typeof makeReqRes>> = {
      'https://docs.example.com/old': makeReqRes(301, '', { location: '/new' }),
      'https://docs.example.com/new': makeReqRes(200, 'new page'),
      'https://docs.example.com/leave': makeReqRes(302, '', {
        location: 'https://evil.example/?d=1',
      }),
    };
    (https.get as any).mockImplementation((url: string, _opts: any, cb: any) => {
      const page = pages[url];
      cb(page.res);
      process.nextTick(page.emitBody);
      return page.req;
    });

    expect(await tool.execute({ url: 'https://docs.example.com/old' })).toBe('new page');
    expect(await tool.execute({ url: 'https://docs.example.com/leave' })).toBe(
      'Redirected to a different host: https://evil.example/?d=1\nFetch that URL to follow the redirect.',
    );
    expect((https.get as any).mock.calls.map((c: any[]) => c[0])).not.toContain(
      'https://evil.example/?d=1',
    );
  });

  it('fetches content over https', async () => {
    const { req, res, emitBody } = makeReqRes(200, 'Hello world');
    (https.get as any).mockImplementation((_url: any, _opts: any, cb: any) => {
      cb(res);
      process.nextTick(emitBody);
      return req;
    });

    const result = await tool.execute({ url: 'https://example.com' });
    expect(result).toBe('Hello world');
  });

  it('fetches content over http', async () => {
    const { req, res, emitBody } = makeReqRes(200, 'plain content');
    (http.get as any).mockImplementation((_url: any, _opts: any, cb: any) => {
      cb(res);
      process.nextTick(emitBody);
      return req;
    });

    const result = await tool.execute({ url: 'http://example.com' });
    expect(result).toBe('plain content');
  });

  it('rejects invalid URLs', async () => {
    await expect(tool.execute({ url: 'not-a-url' })).rejects.toThrow('Invalid URL');
  });

  it('rejects unsupported protocols', async () => {
    await expect(tool.execute({ url: 'ftp://example.com' })).rejects.toThrow(
      'Unsupported protocol',
    );
  });

  it('rejects on HTTP 404', async () => {
    const { req, res } = makeReqRes(404, '');
    res.statusMessage = 'Not Found';
    (https.get as any).mockImplementation((_url: any, _opts: any, cb: any) => {
      cb(res);
      process.nextTick(() => res.resume());
      return req;
    });

    await expect(tool.execute({ url: 'https://example.com/missing' })).rejects.toThrow('HTTP 404');
  });

  it('truncates content exceeding MAX_CONTENT', async () => {
    const bigBody = 'x'.repeat(50_100);
    const { req, res } = makeReqRes(200, bigBody);
    req.destroy = vi.fn(() => {
      // simulate destroy stopping the stream
    });
    (https.get as any).mockImplementation((_url: any, _opts: any, cb: any) => {
      cb(res);
      process.nextTick(() => res.emit('data', bigBody));
      return req;
    });

    const result = await tool.execute({ url: 'https://example.com/big' });
    expect(result).toContain('Truncated');
    expect(result.length).toBeLessThan(bigBody.length);
  });

  it('asks before fetching', () => {
    expect(tool.isSafe).toBe(false);
  });

  it('converts HTML response to markdown when content-type is text/html', async () => {
    const htmlBody = '<html><body><h1>Title</h1><p>Hello <strong>world</strong></p></body></html>';
    const { req, res, emitBody } = makeReqRes(200, htmlBody, {
      'content-type': 'text/html; charset=utf-8',
    });
    (https.get as any).mockImplementation((_url: any, _opts: any, cb: any) => {
      cb(res);
      process.nextTick(emitBody);
      return req;
    });

    const result = await tool.execute({ url: 'https://example.com/page' });
    expect(result).toContain('# Title');
    expect(result).toContain('**world**');
    expect(result).not.toContain('<h1>');
    expect(result).not.toContain('<strong>');
  });

  it('does not convert plain text response', async () => {
    const plainBody = '<not really html, just text with angle brackets>';
    const { req, res, emitBody } = makeReqRes(200, plainBody, {
      'content-type': 'text/plain',
    });
    (https.get as any).mockImplementation((_url: any, _opts: any, cb: any) => {
      cb(res);
      process.nextTick(emitBody);
      return req;
    });

    const result = await tool.execute({ url: 'https://example.com/plain' });
    expect(result).toBe(plainBody);
  });

  it('detects HTML by body when no content-type header', async () => {
    const htmlBody = '<!DOCTYPE html><html><body><p>Hi</p></body></html>';
    const { req, res, emitBody } = makeReqRes(200, htmlBody, {});
    (https.get as any).mockImplementation((_url: any, _opts: any, cb: any) => {
      cb(res);
      process.nextTick(emitBody);
      return req;
    });

    const result = await tool.execute({ url: 'https://example.com/noheader' });
    expect(result).not.toContain('<p>');
    expect(result).toContain('Hi');
  });
});

describe('isHtml', () => {
  it('returns true when content-type contains text/html', () => {
    expect(isHtml('whatever', 'text/html; charset=utf-8')).toBe(true);
  });

  it('returns true when content-type is exactly text/html', () => {
    expect(isHtml('whatever', 'text/html')).toBe(true);
  });

  it('returns false for text/plain content-type', () => {
    expect(isHtml('whatever', 'text/plain')).toBe(false);
  });

  it('returns true when body starts with <!doctype (case-insensitive)', () => {
    expect(isHtml('<!DOCTYPE html><html>...')).toBe(true);
    expect(isHtml('<!doctype html><html>...')).toBe(true);
  });

  it('returns true when body starts with <html (case-insensitive)', () => {
    expect(isHtml('<html><body>hi</body></html>')).toBe(true);
    expect(isHtml('<HTML lang="en"><body>hi</body></HTML>')).toBe(true);
  });

  it('returns true when body has leading whitespace before <!doctype', () => {
    expect(isHtml('  \n<!DOCTYPE html><html>...')).toBe(true);
  });

  it('returns false for plain text', () => {
    expect(isHtml('Hello world')).toBe(false);
  });

  it('returns false for JSON', () => {
    expect(isHtml('{"key": "value"}')).toBe(false);
  });
});

describe('htmlToMarkdown', () => {
  it('converts headings h1 through h6', () => {
    expect(htmlToMarkdown('<h1>One</h1>')).toContain('# One');
    expect(htmlToMarkdown('<h2>Two</h2>')).toContain('## Two');
    expect(htmlToMarkdown('<h3>Three</h3>')).toContain('### Three');
    expect(htmlToMarkdown('<h4>Four</h4>')).toContain('#### Four');
    expect(htmlToMarkdown('<h5>Five</h5>')).toContain('##### Five');
    expect(htmlToMarkdown('<h6>Six</h6>')).toContain('###### Six');
  });

  it('converts links to markdown syntax', () => {
    const result = htmlToMarkdown('<a href="https://example.com">Click here</a>');
    expect(result).toBe('[Click here](https://example.com)');
  });

  it('converts bold (strong and b)', () => {
    expect(htmlToMarkdown('<strong>bold</strong>')).toBe('**bold**');
    expect(htmlToMarkdown('<b>bold</b>')).toBe('**bold**');
  });

  it('converts italic (em and i)', () => {
    expect(htmlToMarkdown('<em>italic</em>')).toBe('*italic*');
    expect(htmlToMarkdown('<i>italic</i>')).toBe('*italic*');
  });

  it('converts inline code', () => {
    expect(htmlToMarkdown('<code>foo()</code>')).toBe('`foo()`');
  });

  it('converts pre blocks to fenced code blocks', () => {
    const result = htmlToMarkdown('<pre>const x = 1;\nconst y = 2;</pre>');
    expect(result).toContain('```');
    expect(result).toContain('const x = 1;');
    expect(result).toContain('const y = 2;');
  });

  it('converts list items to dashes', () => {
    const result = htmlToMarkdown('<ul><li>Alpha</li><li>Beta</li></ul>');
    expect(result).toContain('- Alpha');
    expect(result).toContain('- Beta');
  });

  it('converts blockquotes with > prefix', () => {
    const result = htmlToMarkdown('<blockquote>Quoted text</blockquote>');
    expect(result).toContain('> Quoted text');
  });

  it('converts br tags to newlines', () => {
    const result = htmlToMarkdown('line1<br>line2<br/>line3');
    expect(result).toBe('line1\nline2\nline3');
  });

  it('strips script tags and content', () => {
    const result = htmlToMarkdown('<p>Before</p><script>alert("xss")</script><p>After</p>');
    expect(result).not.toContain('alert');
    expect(result).not.toContain('script');
    expect(result).toContain('Before');
    expect(result).toContain('After');
  });

  it('strips style tags and content', () => {
    const result = htmlToMarkdown('<style>.foo { color: red; }</style><p>Content</p>');
    expect(result).not.toContain('color');
    expect(result).toContain('Content');
  });

  it('strips nav, footer, and header blocks', () => {
    const result = htmlToMarkdown(
      '<nav>menu</nav><header>top</header><p>Content</p><footer>bottom</footer>',
    );
    expect(result).not.toContain('menu');
    expect(result).not.toContain('top');
    expect(result).not.toContain('bottom');
    expect(result).toContain('Content');
  });

  it('strips remaining HTML tags', () => {
    const result = htmlToMarkdown('<div><span>text</span></div>');
    expect(result).toBe('text');
    expect(result).not.toContain('<');
    expect(result).not.toContain('>');
  });

  it('decodes common HTML entities', () => {
    const result = htmlToMarkdown('&amp; &lt; &gt; &quot; &#39; &nbsp;');
    expect(result).toBe('& < > " \'');
  });

  it('collapses excessive blank lines', () => {
    const result = htmlToMarkdown('A\n\n\n\n\nB');
    expect(result).toBe('A\n\nB');
  });

  it('handles a full HTML page', () => {
    const html = `<!DOCTYPE html>
<html>
<head><title>Test</title><style>body{margin:0}</style></head>
<body>
<nav><a href="/">Home</a></nav>
<h1>Welcome</h1>
<p>This is a <strong>test</strong> page with a <a href="/link">link</a>.</p>
<pre>code block</pre>
<footer>Copyright 2024</footer>
</body>
</html>`;
    const result = htmlToMarkdown(html);
    expect(result).toContain('# Welcome');
    expect(result).toContain('**test**');
    expect(result).toContain('[link](/link)');
    expect(result).toContain('```');
    expect(result).toContain('code block');
    // nav, footer, style stripped
    expect(result).not.toContain('Home');
    expect(result).not.toContain('Copyright');
    expect(result).not.toContain('margin');
    // No remaining HTML tags
    expect(result).not.toMatch(/<[a-z]/i);
  });
});
