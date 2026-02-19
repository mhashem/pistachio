import { beforeEach, describe, expect, it, vi } from 'vitest';
import { WebFetchTool } from '../web.js';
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

  it('is marked as safe', () => {
    expect(tool.isSafe).toBe(true);
  });
});
