/**
 * EmbeddingService — Wraps AI SDK embed()/embedMany() for vector generation.
 *
 * Provider-agnostic: accepts any EmbeddingModel<string> from AI SDK.
 * Batching is handled automatically by AI SDK.
 */

import { embedMany, embed } from 'ai';

export class EmbeddingService {
  constructor(private model: any) {}

  /**
   * Embed multiple text chunks in a single batched call.
   * AI SDK handles automatic batching per provider limits.
   */
  async embedMany(texts: string[]): Promise<number[][]> {
    if (texts.length === 0) return [];
    const { embeddings } = await embedMany({ model: this.model, values: texts });
    return embeddings;
  }

  /**
   * Embed a single text (e.g., a search query).
   */
  async embed(text: string): Promise<number[]> {
    const { embedding } = await embed({ model: this.model, value: text });
    return embedding;
  }
}
