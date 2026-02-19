import { createOpenAI } from '@ai-sdk/openai';
import type { LanguageModel } from 'ai';

export function createOpenAIModel(apiKey: string, model = 'gpt-4o'): LanguageModel {
  const provider = createOpenAI({ apiKey });
  return provider(model);
}
