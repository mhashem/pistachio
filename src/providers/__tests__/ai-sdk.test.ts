import { describe, expect, it } from 'vitest';
import { generateText, jsonSchema, streamText, tool } from 'ai';
import { createMockModel } from '../ai-sdk/mock.js';
import { createModel } from '../ai-sdk/index.js';

describe('AI SDK - Mock Provider', () => {
  const model = createMockModel();

  it('should generate a blocking response via generateText', async () => {
    const result = await generateText({
      model,
      prompt: 'Hello world',
    });

    expect(result.text).toBe('Mock response to: Hello world');
    expect(result.finishReason).toBe('stop');
  });

  it('should generate a streaming response via streamText', async () => {
    const result = streamText({
      model,
      prompt: 'Hello stream',
    });

    let collected = '';
    for await (const chunk of result.textStream) {
      collected += chunk;
    }

    expect(collected).toBe('Mock response to: Hello stream');
  });

  it('should work with messages array format', async () => {
    const result = await generateText({
      model,
      messages: [{ role: 'user' as const, content: 'What is 2+2?' }],
    });

    expect(result.text).toBe('Mock response to: What is 2+2?');
  });

  it('should accept tool definitions without error', async () => {
    const result = await generateText({
      model,
      prompt: 'Read a file',
      tools: {
        read_file: tool({
          description: 'Read a file from the workspace',
          inputSchema: jsonSchema({
            type: 'object',
            properties: {
              path: { type: 'string', description: 'File path' },
            },
            required: ['path'],
          }),
        }),
      },
    });

    // Mock model doesn't call tools, just returns text
    expect(result.text).toContain('Mock response');
  });
});

describe('AI SDK - createModel factory', () => {
  it('should create a mock model', () => {
    const model = createModel({ provider: 'mock' }) as any;
    expect(model.modelId).toBeDefined();
    expect(model.provider).toBeDefined();
  });

  it('should throw for unknown provider', () => {
    expect(() => createModel({ provider: 'unknown' as any })).toThrow('Unknown provider');
  });

  it('should throw for OpenAI without API key', () => {
    expect(() => createModel({ provider: 'openai' })).toThrow('API key required');
  });

  it('should throw for Claude without API key', () => {
    expect(() => createModel({ provider: 'claude' })).toThrow('API key required');
  });

  it('should throw for Gemini without OAuth2 config', () => {
    expect(() => createModel({ provider: 'gemini' })).toThrow('OAuth2 config required');
  });

  it('should create OpenAI model with API key (no network call)', () => {
    const model = createModel({ provider: 'openai', apiKey: 'sk-test', model: 'gpt-4o' });
    expect(model).toBeDefined();
  });

  it('should create Anthropic model with API key (no network call)', () => {
    const model = createModel({
      provider: 'claude',
      apiKey: 'sk-ant-test',
      model: 'claude-opus-4-6',
    });
    expect(model).toBeDefined();
  });

  it('should create Gemini model with OAuth2 config (no network call)', () => {
    const model = createModel({
      provider: 'gemini',
      model: 'gemini-1.5-pro',
      geminiOptions: {
        oauth2: {
          tokenUrl: 'https://auth.corp.com/token',
          clientId: 'test-id',
          clientSecret: 'test-secret',
        },
      },
    });
    expect(model).toBeDefined();
  });

  it('should create Ollama model without API key', () => {
    const model = createModel({ provider: 'ollama', model: 'llama3.2' });
    expect(model).toBeDefined();
  });
});
