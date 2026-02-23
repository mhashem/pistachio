/**
 * Comprehensive tests for Gemini-specific error parsing and formatting.
 *
 * Covers: standard API errors, rate limiting, auth failures, safety blocks,
 * proxy HTML errors, HTTP status codes, and edge cases.
 */
import { describe, expect, it } from 'vitest';
import { parseGeminiError, formatGeminiError, type GeminiErrorData } from '../gemini-errors.js';

describe('parseGeminiError', () => {
  // ── Standard Gemini API errors ────────────────────────────────────────

  describe('Standard API errors ({ error: { code, message, status } })', () => {
    it('parses rate limit error (RESOURCE_EXHAUSTED)', () => {
      const error = {
        data: {
          error: {
            code: 429,
            message: 'Quota exceeded for aiplatform.googleapis.com',
            status: 'RESOURCE_EXHAUSTED',
          },
        },
      };
      const result = parseGeminiError(error);
      expect(result).not.toBeNull();
      expect(result!.category).toBe('rate_limit');
      expect(result!.retryable).toBe(true);
      expect(result!.code).toBe(429);
      expect(result!.status).toBe('RESOURCE_EXHAUSTED');
    });

    it('parses authentication error (UNAUTHENTICATED)', () => {
      const error = {
        data: {
          error: {
            code: 401,
            message: 'API key not valid. Please pass a valid API key.',
            status: 'UNAUTHENTICATED',
          },
        },
      };
      const result = parseGeminiError(error);
      expect(result).not.toBeNull();
      expect(result!.category).toBe('auth');
      expect(result!.retryable).toBe(false);
      expect(result!.message).toContain('authentication failed');
    });

    it('parses permission denied error (PERMISSION_DENIED)', () => {
      const error = {
        data: {
          error: {
            code: 403,
            message: 'The caller does not have permission',
            status: 'PERMISSION_DENIED',
          },
        },
      };
      const result = parseGeminiError(error);
      expect(result).not.toBeNull();
      expect(result!.category).toBe('auth');
      expect(result!.retryable).toBe(false);
      expect(result!.message).toContain('access denied');
    });

    it('parses invalid argument error (INVALID_ARGUMENT)', () => {
      const error = {
        data: {
          error: {
            code: 400,
            message: "Invalid value at 'contents[0].parts[0].text'",
            status: 'INVALID_ARGUMENT',
          },
        },
      };
      const result = parseGeminiError(error);
      expect(result).not.toBeNull();
      expect(result!.category).toBe('invalid_request');
      expect(result!.retryable).toBe(false);
    });

    it('parses model not found error (NOT_FOUND)', () => {
      const error = {
        data: {
          error: {
            code: 404,
            message: 'models/gemini-nonexistent is not found',
            status: 'NOT_FOUND',
          },
        },
      };
      const result = parseGeminiError(error);
      expect(result).not.toBeNull();
      expect(result!.category).toBe('invalid_request');
      expect(result!.message).toContain('model not found');
    });

    it('parses server error (500)', () => {
      const error = {
        data: {
          error: {
            code: 500,
            message: 'An internal error has occurred',
            status: 'INTERNAL',
          },
        },
      };
      const result = parseGeminiError(error);
      expect(result).not.toBeNull();
      expect(result!.category).toBe('server');
      expect(result!.retryable).toBe(true);
    });

    it('parses 503 service unavailable', () => {
      const error = {
        data: {
          error: {
            code: 503,
            message: 'The service is currently unavailable.',
            status: 'UNAVAILABLE',
          },
        },
      };
      const result = parseGeminiError(error);
      expect(result).not.toBeNull();
      expect(result!.category).toBe('server');
      expect(result!.retryable).toBe(true);
    });
  });

  // ── Various error data locations ──────────────────────────────────────

  describe('Error data extraction from different locations', () => {
    const errorData: GeminiErrorData = {
      error: { code: 429, message: 'Rate limit', status: 'RESOURCE_EXHAUSTED' },
    };

    it('extracts from error.data', () => {
      const result = parseGeminiError({ data: errorData });
      expect(result).not.toBeNull();
      expect(result!.category).toBe('rate_limit');
    });

    it('extracts from error.responseBody', () => {
      const result = parseGeminiError({ responseBody: errorData });
      expect(result).not.toBeNull();
      expect(result!.category).toBe('rate_limit');
    });

    it('extracts from error.body', () => {
      const result = parseGeminiError({ body: errorData });
      expect(result).not.toBeNull();
      expect(result!.category).toBe('rate_limit');
    });

    it('extracts from direct error property', () => {
      const result = parseGeminiError(errorData);
      expect(result).not.toBeNull();
      expect(result!.category).toBe('rate_limit');
    });
  });

  // ── JSON embedded in error message ────────────────────────────────────

  describe('JSON embedded in error message', () => {
    it('parses JSON error embedded in message string', () => {
      const error = new Error(
        'API call failed: {"error":{"code":429,"message":"Quota exceeded","status":"RESOURCE_EXHAUSTED"}}',
      );
      const result = parseGeminiError(error);
      expect(result).not.toBeNull();
      expect(result!.category).toBe('rate_limit');
    });

    it('handles malformed JSON gracefully', () => {
      const error = new Error('API call failed: {"error":{"code":broken}');
      const result = parseGeminiError(error);
      // Should not crash, should return null or fallback
      expect(result).toBeNull();
    });
  });

  // ── HTML proxy errors ─────────────────────────────────────────────────

  describe('HTML proxy error detection', () => {
    it('detects HTML doctype error page', () => {
      const error = new Error('<!DOCTYPE html><html><body><h1>403 Forbidden</h1></body></html>');
      const result = parseGeminiError(error);
      expect(result).not.toBeNull();
      expect(result!.category).toBe('proxy');
      expect(result!.retryable).toBe(false);
      expect(result!.message).toContain('Proxy returned an HTML error page');
    });

    it('detects <html> tag without doctype', () => {
      const error = new Error(
        '<html><head><title>Error</title></head><body>Bad Gateway</body></html>',
      );
      const result = parseGeminiError(error);
      expect(result).not.toBeNull();
      expect(result!.category).toBe('proxy');
    });

    it('detects text/html content type indication', () => {
      const error = {
        message: 'Unexpected token < in JSON at position 0. Response content-type: text/html',
      };
      const result = parseGeminiError(error);
      expect(result).not.toBeNull();
      expect(result!.category).toBe('proxy');
    });
  });

  // ── Safety blocks ─────────────────────────────────────────────────────

  describe('Safety block detection', () => {
    it('detects SAFETY in error message', () => {
      const error = new Error('Generation blocked due to SAFETY filter');
      const result = parseGeminiError(error);
      expect(result).not.toBeNull();
      expect(result!.category).toBe('safety');
      expect(result!.retryable).toBe(false);
      expect(result!.message).toContain('safety filters');
    });

    it('detects lowercase safety in message', () => {
      const error = new Error('Content was blocked by safety settings');
      const result = parseGeminiError(error);
      expect(result).not.toBeNull();
      expect(result!.category).toBe('safety');
    });
  });

  // ── HTTP status codes without Gemini error data ───────────────────────

  describe('HTTP status code fallback', () => {
    it('classifies 401 as auth error', () => {
      const result = parseGeminiError({ status: 401, message: 'Unauthorized' });
      expect(result).not.toBeNull();
      expect(result!.category).toBe('auth');
      expect(result!.retryable).toBe(false);
    });

    it('classifies 403 as auth error', () => {
      const result = parseGeminiError({ status: 403, message: 'Forbidden' });
      expect(result).not.toBeNull();
      expect(result!.category).toBe('auth');
    });

    it('classifies 429 as rate limit', () => {
      const result = parseGeminiError({ status: 429, message: 'Too Many Requests' });
      expect(result).not.toBeNull();
      expect(result!.category).toBe('rate_limit');
      expect(result!.retryable).toBe(true);
    });

    it('classifies 500 as server error', () => {
      const result = parseGeminiError({ status: 500, message: 'Internal Server Error' });
      expect(result).not.toBeNull();
      expect(result!.category).toBe('server');
      expect(result!.retryable).toBe(true);
    });

    it('classifies 502 as server error', () => {
      const result = parseGeminiError({ status: 502, message: 'Bad Gateway' });
      expect(result).not.toBeNull();
      expect(result!.category).toBe('server');
      expect(result!.retryable).toBe(true);
    });

    it('classifies statusCode as fallback for status', () => {
      const result = parseGeminiError({ statusCode: 429, message: 'Rate limited' });
      expect(result).not.toBeNull();
      expect(result!.category).toBe('rate_limit');
    });
  });

  // ── Non-Gemini errors ─────────────────────────────────────────────────

  describe('Non-Gemini errors', () => {
    it('returns null for null input', () => {
      expect(parseGeminiError(null)).toBeNull();
    });

    it('returns null for undefined input', () => {
      expect(parseGeminiError(undefined)).toBeNull();
    });

    it('returns null for plain string', () => {
      expect(parseGeminiError('some error')).toBeNull();
    });

    it('returns null for number', () => {
      expect(parseGeminiError(42)).toBeNull();
    });

    it('returns null for generic Error without Gemini patterns', () => {
      expect(parseGeminiError(new Error('Connection timed out'))).toBeNull();
    });

    it('returns null for empty object', () => {
      expect(parseGeminiError({})).toBeNull();
    });
  });

  // ── Null code handling ────────────────────────────────────────────────

  describe('Null code handling', () => {
    it('handles null code in Gemini error data', () => {
      const error = {
        data: {
          error: {
            code: null,
            message: 'Some error occurred',
            status: 'UNKNOWN',
          },
        },
      };
      const result = parseGeminiError(error);
      expect(result).not.toBeNull();
      expect(result!.code).toBeUndefined();
    });

    it('handles null code with RESOURCE_EXHAUSTED status', () => {
      const error = {
        data: {
          error: {
            code: null,
            message: 'Rate limited',
            status: 'RESOURCE_EXHAUSTED',
          },
        },
      };
      const result = parseGeminiError(error);
      expect(result!.category).toBe('rate_limit');
      expect(result!.code).toBe(429);
    });
  });
});

describe('formatGeminiError', () => {
  it('formats a rate limit error with all fields', () => {
    const error = {
      data: {
        error: {
          code: 429,
          message: 'Quota exceeded',
          status: 'RESOURCE_EXHAUSTED',
        },
      },
    };
    const formatted = formatGeminiError(error);
    expect(formatted).toContain('rate limit');
    expect(formatted).toContain('429');
    expect(formatted).toContain('RESOURCE_EXHAUSTED');
    expect(formatted).toContain('will retry');
  });

  it('formats an auth error without retry indicator', () => {
    const error = {
      data: {
        error: {
          code: 401,
          message: 'Invalid key',
          status: 'UNAUTHENTICATED',
        },
      },
    };
    const formatted = formatGeminiError(error);
    expect(formatted).toContain('authentication failed');
    expect(formatted).not.toContain('will retry');
  });

  it('falls back to Error.message for non-Gemini errors', () => {
    const error = new Error('Something went wrong');
    const formatted = formatGeminiError(error);
    expect(formatted).toBe('Something went wrong');
  });

  it('falls back to String() for non-Error objects', () => {
    const formatted = formatGeminiError('plain string error');
    expect(formatted).toBe('plain string error');
  });
});
