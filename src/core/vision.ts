/**
 * Vision utilities — capability detection and image token estimation.
 *
 * Used by agent.ts to decide whether to inject image parts into LLM messages,
 * and by token-manager.ts to estimate image token costs.
 */

/** Models known to support vision (multimodal image input). */
const VISION_MODELS = new Set([
  // Anthropic
  'claude-opus-4-6',
  'claude-sonnet-4-6',
  'claude-haiku-4-5',
  'claude-haiku-4-5-20251001',
  // OpenAI
  'gpt-4o',
  'gpt-4o-mini',
  'gpt-4-turbo',
  // Gemini
  'gemini-1.5-pro',
  'gemini-1.5-flash',
  'gemini-2.0-flash',
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-2.5-pro',
  'gemini-3-flash-preview',
  'gemini-3-pro-preview',
  'gemini-3.1-pro-preview',
]);

/** Providers that support vision across all their models. */
const VISION_PROVIDERS = new Set(['anthropic', 'openai', 'google', 'gemini']);

/**
 * Check if a model supports vision (multimodal image input).
 */
export function supportsVision(modelId: string, providerId?: string): boolean {
  if (VISION_MODELS.has(modelId)) return true;
  if (providerId && VISION_PROVIDERS.has(providerId)) return true;
  return false;
}

/**
 * Estimate token cost for an image based on provider-specific calculations.
 *
 * - Anthropic: ~pixels / 750
 * - OpenAI: tile-based (512x512 tiles, 85 tokens each + 170 base)
 * - Gemini: fixed 258 tokens per image
 */
export function estimateImageTokens(width: number, height: number, providerId?: string): number {
  const provider = providerId?.toLowerCase() ?? '';

  if (provider === 'anthropic' || provider === 'claude') {
    return Math.ceil((width * height) / 750);
  }

  if (provider === 'openai') {
    // OpenAI tile-based: 512x512 tiles, 85 tokens each + 170 base
    const tilesX = Math.ceil(width / 512);
    const tilesY = Math.ceil(height / 512);
    return 170 + tilesX * tilesY * 85;
  }

  // Gemini: fixed 258 tokens per image
  if (provider === 'google' || provider === 'gemini') {
    return 258;
  }

  // Conservative fallback
  return Math.ceil((width * height) / 750);
}
