import { MockLanguageModelV3, simulateReadableStream } from 'ai/test';
import type { LanguageModel } from 'ai';

/**
 * Extracts user input text from the AI SDK prompt format.
 */
function extractUserInput(prompt: unknown[]): string {
  const lastMessage = (prompt as any[]).at(-1);
  if (lastMessage?.role === 'user') {
    for (const part of lastMessage.content) {
      if (part.type === 'text') return part.text;
    }
  }
  return '';
}

/**
 * Creates a mock LanguageModel for testing using AI SDK's official MockLanguageModelV3.
 * Returns predictable "Mock response to: <input>" responses.
 *
 * Note: Uses `as any` casts on the v3 result shapes because the internal
 * LanguageModelV3 types have complex nested structures (usage.inputTokens
 * is an object, text-delta needs an id field, etc.) that change across
 * minor SDK versions. The runtime behavior is verified by smoke tests.
 */
export function createMockModel(): LanguageModel {
  return new MockLanguageModelV3({
    doGenerate: async ({ prompt }: any) => {
      const inputText = extractUserInput(prompt);
      return {
        content: [{ type: 'text', text: `Mock response to: ${inputText}` }],
        finishReason: { unified: 'stop', raw: undefined },
        usage: { inputTokens: 10, outputTokens: 5 },
        warnings: [],
      } as any;
    },
    doStream: async ({ prompt }: any) => {
      const inputText = extractUserInput(prompt);
      const responseText = `Mock response to: ${inputText}`;

      return {
        stream: simulateReadableStream({
          chunks: [
            { type: 'text-start' as const, id: 't' },
            { type: 'text-delta' as const, id: 't', delta: responseText },
            { type: 'text-end' as const, id: 't' },
            {
              type: 'finish' as const,
              finishReason: { unified: 'stop' as const, raw: undefined },
              usage: { inputTokens: 10, outputTokens: 5 },
            },
          ] as any[],
          chunkDelayInMs: 10,
        }),
        warnings: [],
      } as any;
    },
  }) as LanguageModel;
}
