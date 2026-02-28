import { describe, it, expect } from 'vitest';
import { supportsVision, estimateImageTokens } from '../vision.js';

describe('supportsVision', () => {
  describe('returns true for known vision models', () => {
    const visionModels = [
      'claude-opus-4-6',
      'claude-sonnet-4-6',
      'claude-haiku-4-5',
      'claude-haiku-4-5-20251001',
      'gpt-4o',
      'gpt-4o-mini',
      'gpt-4-turbo',
      'gemini-1.5-pro',
      'gemini-1.5-flash',
      'gemini-2.0-flash',
      'gemini-2.5-flash',
      'gemini-2.5-flash-lite',
      'gemini-2.5-pro',
      'gemini-3-flash-preview',
      'gemini-3-pro-preview',
      'gemini-3.1-pro-preview',
    ];

    for (const model of visionModels) {
      it(`${model}`, () => {
        expect(supportsVision(model)).toBe(true);
      });
    }
  });

  describe('returns false for non-vision models (without provider hint)', () => {
    const nonVisionModels = ['gpt-3.5-turbo', 'text-davinci-003', 'llama-3-70b', 'unknown-model'];

    for (const model of nonVisionModels) {
      it(`${model}`, () => {
        expect(supportsVision(model)).toBe(false);
      });
    }
  });

  describe('returns true when provider is a known vision provider', () => {
    it('anthropic provider makes any model vision-capable', () => {
      expect(supportsVision('some-unknown-anthropic-model', 'anthropic')).toBe(true);
    });

    it('openai provider makes any model vision-capable', () => {
      expect(supportsVision('some-unknown-openai-model', 'openai')).toBe(true);
    });

    it('google provider makes any model vision-capable', () => {
      expect(supportsVision('some-unknown-google-model', 'google')).toBe(true);
    });

    it('gemini provider makes any model vision-capable', () => {
      expect(supportsVision('some-unknown-gemini-model', 'gemini')).toBe(true);
    });
  });

  describe('returns false for unknown provider and unknown model', () => {
    it('ollama provider with unknown model', () => {
      expect(supportsVision('llama-3-70b', 'ollama')).toBe(false);
    });

    it('no provider with unknown model', () => {
      expect(supportsVision('random-model')).toBe(false);
    });
  });
});

describe('estimateImageTokens', () => {
  describe('Anthropic provider', () => {
    it('calculates tokens as pixels / 750 (1280x720)', () => {
      const tokens = estimateImageTokens(1280, 720, 'anthropic');
      expect(tokens).toBe(Math.ceil((1280 * 720) / 750));
    });

    it('calculates tokens for a small image (100x100)', () => {
      const tokens = estimateImageTokens(100, 100, 'anthropic');
      expect(tokens).toBe(Math.ceil(10000 / 750));
    });

    it('also works with "claude" provider alias', () => {
      const tokens = estimateImageTokens(1280, 720, 'claude');
      expect(tokens).toBe(Math.ceil((1280 * 720) / 750));
    });
  });

  describe('OpenAI provider', () => {
    it('calculates tokens using tile-based formula (1280x720)', () => {
      // 1280 / 512 = 2.5 -> ceil = 3 tiles X
      // 720 / 512 = 1.40625 -> ceil = 2 tiles Y
      // 170 + 3 * 2 * 85 = 170 + 510 = 680
      const tokens = estimateImageTokens(1280, 720, 'openai');
      expect(tokens).toBe(680);
    });

    it('calculates tokens for a 512x512 image (single tile)', () => {
      // 512 / 512 = 1 tile X, 1 tile Y
      // 170 + 1 * 1 * 85 = 255
      const tokens = estimateImageTokens(512, 512, 'openai');
      expect(tokens).toBe(255);
    });

    it('calculates tokens for a very small image (1x1)', () => {
      // ceil(1/512) = 1, ceil(1/512) = 1
      // 170 + 1 * 1 * 85 = 255
      const tokens = estimateImageTokens(1, 1, 'openai');
      expect(tokens).toBe(255);
    });
  });

  describe('Gemini / Google provider', () => {
    it('returns fixed 258 tokens for google provider', () => {
      const tokens = estimateImageTokens(1280, 720, 'google');
      expect(tokens).toBe(258);
    });

    it('returns fixed 258 tokens for gemini provider', () => {
      const tokens = estimateImageTokens(1280, 720, 'gemini');
      expect(tokens).toBe(258);
    });

    it('returns 258 regardless of image dimensions', () => {
      expect(estimateImageTokens(1, 1, 'google')).toBe(258);
      expect(estimateImageTokens(4096, 4096, 'google')).toBe(258);
    });
  });

  describe('unknown / default provider', () => {
    it('returns conservative fallback (pixels / 750) for unknown provider', () => {
      const tokens = estimateImageTokens(1280, 720, 'ollama');
      expect(tokens).toBe(Math.ceil((1280 * 720) / 750));
    });

    it('returns conservative fallback when no provider given', () => {
      const tokens = estimateImageTokens(1280, 720);
      expect(tokens).toBe(Math.ceil((1280 * 720) / 750));
    });

    it('returns conservative fallback for empty string provider', () => {
      const tokens = estimateImageTokens(1280, 720, '');
      expect(tokens).toBe(Math.ceil((1280 * 720) / 750));
    });
  });
});
