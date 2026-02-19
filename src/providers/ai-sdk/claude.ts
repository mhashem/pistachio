import { createAnthropic } from '@ai-sdk/anthropic';
import type { LanguageModel } from 'ai';

export function createAnthropicModel(apiKey: string, model = 'claude-opus-4-6'): LanguageModel {
  const provider = createAnthropic({ apiKey });
  return provider(model);
}
