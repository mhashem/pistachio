import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GeminiProvider } from '../gemini';
import { logger } from '../../core/logger';
import * as https from 'https';
import { EventEmitter } from 'events';

vi.mock('../../core/logger', () => ({
  logger: {
    debug: vi.fn(),
    info: vi.fn(),
    error: vi.fn(),
    warn: vi.fn(),
  },
}));

vi.mock('https', async () => {
  const actual = await vi.importActual('https');
  return {
    ...(actual as any),
    request: vi.fn(),
  };
});

describe('GeminiProvider', () => {
  const apiKey = 'test-api-key';
  const model = 'gemini-1.5-pro';
  const baseUrl =
    'https://proxy.example.com/genai/v1/projects/test/locations/us-central1/publishers/google/models/gemini-2.5-flash:generateContent?%24alt=json%3Benum-encoding%3Dint';

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('should log more detailed error info on fetch failure', async () => {
    const provider = new GeminiProvider(apiKey, model, baseUrl);
    const mockError = new Error('fetch failed');
    (mockError as any).cause = { code: 'ENOTFOUND', hostname: 'proxy.example.com' };
    (mockError as any).name = 'TypeError';

    const mockReq = new EventEmitter() as any;
    mockReq.write = vi.fn();
    mockReq.end = vi.fn();

    (https.request as any).mockReturnValue(mockReq);

    const messages = [{ role: 'user' as const, content: 'Hello' }];

    const promise = provider.blockingResponse(messages);

    // Simulate error after a tick
    process.nextTick(() => {
      mockReq.emit('error', mockError);
    });

    await expect(promise).rejects.toThrow('fetch failed');

    expect(logger.error).toHaveBeenCalledWith(
      expect.stringContaining('Fetch failed for URL'),
      expect.objectContaining({
        error: expect.objectContaining({
          message: 'fetch failed',
          name: 'TypeError',
          cause: expect.objectContaining({
            code: 'ENOTFOUND',
          }),
        }),
      }),
    );
  });

  it('should disable SNI and certificate validation when allowInsecureTLS is true', async () => {
    const provider = new GeminiProvider(apiKey, model, baseUrl, true);

    const mockReq = new EventEmitter() as any;
    mockReq.write = vi.fn();
    mockReq.end = vi.fn();

    (https.request as any).mockImplementation((options: any, callback: any) => {
      // Verify options
      expect(options.rejectUnauthorized).toBe(false);
      expect(options.servername).toBe(undefined);

      const mockRes = new EventEmitter() as any;
      mockRes.statusCode = 200;
      callback(mockRes);

      process.nextTick(() => {
        mockRes.emit(
          'data',
          JSON.stringify({ candidates: [{ content: { parts: [{ text: 'response' }] } }] }),
        );
        mockRes.emit('end');
      });

      return mockReq;
    });

    const messages = [{ role: 'user' as const, content: 'Hello' }];
    await provider.blockingResponse(messages);

    expect(https.request).toHaveBeenCalled();
  });
});
