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

describe('GeminiProvider - mergeFunctionContents', () => {
  // Access the private static-like helper via a test instance
  // We test the merging logic by round-tripping through mapMessagesToContents
  const provider = new GeminiProvider('test-key', 'gemini-1.5-pro');

  // Expose private method for testing
  const mapAndMerge = (messages: any[]) => {
    return (provider as any).mapMessagesToContents(messages);
  };

  it('should merge consecutive tool messages into a single function Content', () => {
    const messages = [
      { role: 'user', content: 'do stuff' },
      {
        role: 'assistant',
        content: '',
        tool_calls: [
          { id: '1', name: 'read_file', arguments: { path: 'a.ts' } },
          { id: '2', name: 'list_directory', arguments: { path: '.' } },
        ],
      },
      { role: 'tool', content: 'file contents', name: 'read_file', tool_call_id: '1' },
      { role: 'tool', content: 'dir listing', name: 'list_directory', tool_call_id: '2' },
    ];

    const contents = mapAndMerge(messages);

    // user + model(functionCall) + function(merged) = 3
    expect(contents).toHaveLength(3);

    const funcContent = contents[2];
    expect(funcContent.role).toBe('function');
    expect(funcContent.parts).toHaveLength(2);
    expect(funcContent.parts[0].functionResponse.name).toBe('read_file');
    expect(funcContent.parts[1].functionResponse.name).toBe('list_directory');
  });

  it('should NOT merge non-consecutive tool messages', () => {
    const messages = [
      { role: 'user', content: 'step 1' },
      {
        role: 'assistant',
        content: '',
        tool_calls: [{ id: '1', name: 'read_file', arguments: { path: 'a.ts' } }],
      },
      { role: 'tool', content: 'result 1', name: 'read_file', tool_call_id: '1' },
      { role: 'assistant', content: 'ok, now step 2' },
      { role: 'user', content: 'step 2' },
      {
        role: 'assistant',
        content: '',
        tool_calls: [{ id: '2', name: 'list_directory', arguments: { path: '.' } }],
      },
      { role: 'tool', content: 'result 2', name: 'list_directory', tool_call_id: '2' },
    ];

    const contents = mapAndMerge(messages);

    // user + model(tc) + function(1) + model(text) + user + model(tc) + function(1) = 7
    expect(contents).toHaveLength(7);

    // Each function Content should have exactly 1 part
    const funcContents = contents.filter((c: any) => c.role === 'function');
    expect(funcContents).toHaveLength(2);
    expect(funcContents[0].parts).toHaveLength(1);
    expect(funcContents[1].parts).toHaveLength(1);
  });

  it('should handle a single tool message without merging issues', () => {
    const messages = [
      { role: 'user', content: 'read a file' },
      {
        role: 'assistant',
        content: '',
        tool_calls: [{ id: '1', name: 'read_file', arguments: { path: 'x.ts' } }],
      },
      { role: 'tool', content: 'content', name: 'read_file', tool_call_id: '1' },
    ];

    const contents = mapAndMerge(messages);
    expect(contents).toHaveLength(3);
    expect(contents[2].role).toBe('function');
    expect(contents[2].parts).toHaveLength(1);
  });

  it('should handle messages with no tool calls at all', () => {
    const messages = [
      { role: 'user', content: 'hello' },
      { role: 'assistant', content: 'hi there' },
    ];

    const contents = mapAndMerge(messages);
    expect(contents).toHaveLength(2);
    expect(contents[0].role).toBe('user');
    expect(contents[1].role).toBe('model');
  });

  it('should merge 3+ consecutive tool messages', () => {
    const messages = [
      { role: 'user', content: 'do three things' },
      {
        role: 'assistant',
        content: '',
        tool_calls: [
          { id: '1', name: 'read_file', arguments: { path: 'a.ts' } },
          { id: '2', name: 'list_directory', arguments: { path: '.' } },
          { id: '3', name: 'search_files', arguments: { pattern: 'foo' } },
        ],
      },
      { role: 'tool', content: 'r1', name: 'read_file', tool_call_id: '1' },
      { role: 'tool', content: 'r2', name: 'list_directory', tool_call_id: '2' },
      { role: 'tool', content: 'r3', name: 'search_files', tool_call_id: '3' },
    ];

    const contents = mapAndMerge(messages);
    expect(contents).toHaveLength(3); // user + model + function(merged)

    const funcContent = contents[2];
    expect(funcContent.role).toBe('function');
    expect(funcContent.parts).toHaveLength(3);
    expect(funcContent.parts[0].functionResponse.name).toBe('read_file');
    expect(funcContent.parts[1].functionResponse.name).toBe('list_directory');
    expect(funcContent.parts[2].functionResponse.name).toBe('search_files');
  });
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
