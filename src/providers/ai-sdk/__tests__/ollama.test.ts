import { describe, expect, it, vi } from 'vitest';
import { createOllamaModel, ollamaApiBase, surfaceOllamaErrors } from '../ollama.js';
import { createOllama } from 'ollama-ai-provider-v2';

// Mock ollama-ai-provider
vi.mock('ollama-ai-provider-v2', () => ({
  createOllama: vi.fn().mockReturnValue(vi.fn().mockReturnValue({ modelId: 'mock-ollama-model' })),
}));

describe('Ollama Provider', () => {
  it('should create an ollama model with default options', () => {
    const model = createOllamaModel() as any;
    expect(model.modelId).toBe('mock-ollama-model');
    expect(createOllama).toHaveBeenCalledWith({
      baseURL: 'http://127.0.0.1:11434/api',
      fetch: expect.any(Function),
    });
  });

  it('should create an ollama model with custom options', () => {
    const model = createOllamaModel('llama3.1', 'http://custom-host:11434') as any;
    expect(model.modelId).toBe('mock-ollama-model');
    expect(createOllama).toHaveBeenCalledWith({
      baseURL: 'http://custom-host:11434/api',
      fetch: expect.any(Function),
    });
    const ollamaInstance = vi.mocked(createOllama).mock.results[0].value;
    expect(ollamaInstance).toHaveBeenCalledWith('llama3.1');
  });
});

describe('ollamaApiBase', () => {
  it.each([
    ['http://localhost:11434', 'http://localhost:11434/api'],
    ['http://localhost:11434/', 'http://localhost:11434/api'],
    ['http://localhost:11434/api', 'http://localhost:11434/api'],
    ['127.0.0.1:11434', 'http://127.0.0.1:11434/api'],
    ['https://ollama.example.com', 'https://ollama.example.com/api'],
  ])('%s → %s', (host, expected) => {
    expect(ollamaApiBase(host)).toBe(expected);
  });
});

describe('surfaceOllamaErrors', () => {
  const ndjson = (text: string) => async () => new Response(text, { status: 200 });

  it('turns an {"error"} line into a final chunk that shows the error', async () => {
    const lines =
      '{"message":{"role":"assistant","content":"Let me fix"},"done":false}\n' +
      '{"error":"qwen tool call parsing failed: XML syntax error"}\n';
    const response = await surfaceOllamaErrors(ndjson(lines) as typeof fetch)('http://x/api/chat');
    const [first, second] = (await response.text())
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l));

    expect(first.message.content).toBe('Let me fix');
    expect(second).toMatchObject({
      done: true,
      message: {
        role: 'assistant',
        content: '\n\n[Ollama error: qwen tool call parsing failed: XML syntax error]',
      },
    });
  });

  it('passes a normal stream through unchanged', async () => {
    const lines =
      '{"message":{"content":"a"},"done":false}\n{"message":{"content":""},"done":true}';
    const response = await surfaceOllamaErrors(ndjson(lines) as typeof fetch)('http://x/api/chat');
    expect(await response.text()).toBe(lines);
  });
});
