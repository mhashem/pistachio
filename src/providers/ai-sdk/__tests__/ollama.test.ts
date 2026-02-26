import { describe, expect, it, vi } from 'vitest';
import { createOllamaModel } from '../ollama.js';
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
      baseURL: 'http://localhost:11434',
    });
  });

  it('should create an ollama model with custom options', () => {
    const model = createOllamaModel('llama3.1', 'http://custom-host:11434/api') as any;
    expect(model.modelId).toBe('mock-ollama-model');
    expect(createOllama).toHaveBeenCalledWith({
      baseURL: 'http://custom-host:11434/api',
    });
    const ollamaInstance = vi.mocked(createOllama).mock.results[0].value;
    expect(ollamaInstance).toHaveBeenCalledWith('llama3.1');
  });
});
