import { createOllama } from 'ollama-ai-provider';
import type { LanguageModel } from 'ai';

/**
 * Creates an Ollama language model.
 * Defaults to 'llama3.2' and 'http://localhost:11434/api' if not provided.
 */
export function createOllamaModel(model: string = 'llama3.2', baseURL?: string): LanguageModel {
    const ollama = createOllama({
      baseURL: baseURL || 'http://localhost:11434/api',
    });

    return ollama(model) as any;
  }

