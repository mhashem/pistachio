/**
 * Gemini-specific error parsing and formatting.
 *
 * Handles:
 * - Standard Gemini API errors ({ error: { code, message, status } })
 * - Safety block responses (SAFETY finish reason)
 * - Rate limiting (429 / RESOURCE_EXHAUSTED)
 * - Authentication failures (401/403)
 * - Proxy/gateway HTML error pages (Apigee, nginx, etc.)
 * - Invalid JSON responses from corporate proxies
 */

/**
 * Gemini API error structure as defined in @ai-sdk/google.
 */
export interface GeminiErrorData {
  error: {
    code: number | null;
    message: string;
    status: string;
  };
}

/**
 * Parsed error with a user-friendly message and the original error data.
 */
export interface ParsedGeminiError {
  /** Short, user-friendly error message for display. */
  message: string;
  /** HTTP status code, if available. */
  code?: number;
  /** Gemini error status string (e.g. 'RESOURCE_EXHAUSTED', 'UNAUTHENTICATED'). */
  status?: string;
  /** Error category for programmatic handling. */
  category: 'auth' | 'rate_limit' | 'safety' | 'invalid_request' | 'server' | 'proxy' | 'unknown';
  /** Whether this error is retryable. */
  retryable: boolean;
}

/**
 * Attempts to parse a Gemini API error from an unknown error object.
 * Returns a structured error if the error matches known Gemini patterns,
 * or null if it's not a Gemini error.
 */
export function parseGeminiError(error: unknown): ParsedGeminiError | null {
  if (!error || typeof error !== 'object') return null;

  const err = error as Record<string, unknown>;

  // Case 1: Standard Gemini API error (from @ai-sdk/google SDK)
  // The SDK wraps the response into an error with `data` or `responseBody` fields
  const data = extractErrorData(err);
  if (data) {
    return classifyGeminiError(data);
  }

  // Case 2: Error with message containing JSON (some SDK versions embed the raw JSON)
  const message = (err.message ?? err.msg ?? '') as string;
  if (message) {
    const jsonMatch = message.match(/\{[\s\S]*"error"[\s\S]*\}/);
    if (jsonMatch) {
      try {
        const parsed = JSON.parse(jsonMatch[0]) as GeminiErrorData;
        if (parsed.error?.message) {
          return classifyGeminiError(parsed);
        }
      } catch {
        // Not valid JSON — fall through
      }
    }

    // Case 3: HTML error page from proxy (Apigee, nginx, CloudFlare, etc.)
    if (isHtmlError(message)) {
      return {
        message:
          'Proxy returned an HTML error page instead of JSON. Check your GEMINI_HOST endpoint, authentication, and network configuration.',
        category: 'proxy',
        retryable: false,
      };
    }

    // Case 4: Safety block
    if (message.includes('SAFETY') || message.includes('safety')) {
      return {
        message: `Content blocked by Gemini safety filters. Adjust geminiSafetySettings in config if this is a false positive.`,
        category: 'safety',
        retryable: false,
      };
    }
  }

  // Case 5: HTTP status code on the error object
  const status = (err.status ?? err.statusCode) as number | undefined;
  if (typeof status === 'number') {
    return classifyByHttpStatus(status, message);
  }

  return null;
}

/**
 * Formats a Gemini error into a user-friendly string.
 * Falls back to a generic message if the error is not a known Gemini error.
 */
export function formatGeminiError(error: unknown): string {
  const parsed = parseGeminiError(error);
  if (!parsed) {
    return error instanceof Error ? error.message : String(error);
  }

  const parts = [parsed.message];
  if (parsed.code) parts.push(`(HTTP ${parsed.code})`);
  if (parsed.status) parts.push(`[${parsed.status}]`);
  if (parsed.retryable) parts.push('— will retry');

  return parts.join(' ');
}

// ── Internal helpers ──────────────────────────────────────────────────────────

function extractErrorData(err: Record<string, unknown>): GeminiErrorData | null {
  // AI SDK wraps the response data in various ways
  for (const key of ['data', 'responseBody', 'body', 'response']) {
    const val = err[key];
    if (val && typeof val === 'object' && 'error' in (val as object)) {
      const candidate = val as GeminiErrorData;
      if (candidate.error?.message) return candidate;
    }
  }

  // Direct error property (some error constructors)
  if ('error' in err && typeof err.error === 'object' && err.error !== null) {
    const candidate = err as unknown as GeminiErrorData;
    if (candidate.error?.message) return candidate;
  }

  return null;
}

function classifyGeminiError(data: GeminiErrorData): ParsedGeminiError {
  const { code, message, status } = data.error;

  // Rate limiting
  if (status === 'RESOURCE_EXHAUSTED' || code === 429) {
    return {
      message: `Gemini rate limit exceeded: ${message}`,
      code: code ?? 429,
      status,
      category: 'rate_limit',
      retryable: true,
    };
  }

  // Authentication
  if (status === 'UNAUTHENTICATED' || code === 401) {
    return {
      message: `Gemini authentication failed: ${message}. Check your API key or bearer token.`,
      code: code ?? 401,
      status,
      category: 'auth',
      retryable: false,
    };
  }

  // Permission denied
  if (status === 'PERMISSION_DENIED' || code === 403) {
    return {
      message: `Gemini access denied: ${message}. Check API key permissions or bearer token scope.`,
      code: code ?? 403,
      status,
      category: 'auth',
      retryable: false,
    };
  }

  // Invalid request
  if (status === 'INVALID_ARGUMENT' || code === 400) {
    return {
      message: `Gemini invalid request: ${message}`,
      code: code ?? 400,
      status,
      category: 'invalid_request',
      retryable: false,
    };
  }

  // Model not found
  if (status === 'NOT_FOUND' || code === 404) {
    return {
      message: `Gemini model not found: ${message}. Check model name in config.`,
      code: code ?? 404,
      status,
      category: 'invalid_request',
      retryable: false,
    };
  }

  // Server errors (retryable)
  if (code && code >= 500) {
    return {
      message: `Gemini server error: ${message}`,
      code,
      status,
      category: 'server',
      retryable: true,
    };
  }

  // Fallback
  return {
    message: `Gemini API error: ${message}`,
    code: code ?? undefined,
    status,
    category: 'unknown',
    retryable: false,
  };
}

function classifyByHttpStatus(status: number, message: string): ParsedGeminiError {
  if (status === 401 || status === 403) {
    return {
      message: `Authentication failed (HTTP ${status}). Check your API key or bearer token.`,
      code: status,
      category: 'auth',
      retryable: false,
    };
  }
  if (status === 429) {
    return {
      message: 'Rate limit exceeded. Wait and retry.',
      code: 429,
      category: 'rate_limit',
      retryable: true,
    };
  }
  if (status >= 500) {
    return {
      message: `Server error (HTTP ${status}): ${message}`,
      code: status,
      category: 'server',
      retryable: true,
    };
  }
  return {
    message: `HTTP ${status}: ${message}`,
    code: status,
    category: 'unknown',
    retryable: false,
  };
}

function isHtmlError(text: string): boolean {
  const lower = text.toLowerCase();
  return (
    lower.includes('<!doctype html') ||
    lower.includes('<html') ||
    lower.includes('text/html') ||
    (lower.includes('<head>') && lower.includes('<body>'))
  );
}
