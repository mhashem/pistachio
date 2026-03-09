/**
 * Categorized Error System — Replaces binary isRetryable() with rich error classification.
 *
 * Provides:
 *   - ErrorCategory enum for structured error handling
 *   - categorizeError() for provider-aware classification
 *   - ContextOverflowError for pre-call payload size checks
 *   - BudgetExceededError for session cost limit enforcement
 */

// ── Error Categories ─────────────────────────────────────────────────────────

export type ErrorCategory =
  | 'rate-limit'
  | 'server-error'
  | 'timeout'
  | 'auth'
  | 'context-overflow'
  | 'refusal'
  | 'parse-error'
  | 'budget-exceeded'
  | 'circuit-open'
  | 'unknown';

export interface CategorizedError {
  category: ErrorCategory;
  retryable: boolean;
  message: string;
  originalError: unknown;
  suggestion?: string;
}

// ── Custom Error Classes ─────────────────────────────────────────────────────

export class ContextOverflowError extends Error {
  constructor(
    public readonly estimatedTokens: number,
    public readonly availableTokens: number,
    public readonly modelId: string,
  ) {
    super(
      `Context overflow: estimated ${estimatedTokens.toLocaleString()} tokens exceeds ` +
        `available ${availableTokens.toLocaleString()} tokens for model ${modelId}`,
    );
    this.name = 'ContextOverflowError';
  }
}

export class BudgetExceededError extends Error {
  constructor(
    public readonly currentCost: number,
    public readonly budgetLimit: number,
  ) {
    super(`Session budget exceeded: $${currentCost.toFixed(4)} / $${budgetLimit.toFixed(4)}`);
    this.name = 'BudgetExceededError';
  }
}

// ── Error Categorization ─────────────────────────────────────────────────────

/**
 * Categorize an error into a structured type with retry semantics.
 *
 * Provider-aware: checks Gemini-specific error structures, then falls
 * back to generic HTTP status code analysis.
 */
export function categorizeError(error: unknown, providerId?: string): CategorizedError {
  // Circuit breaker errors are non-retryable — the caller should wait
  if (error && (error as any).name === 'CircuitOpenError') {
    return {
      category: 'circuit-open',
      retryable: false,
      message: (error as Error).message,
      originalError: error,
      suggestion: 'Circuit breaker is open due to repeated failures. Wait for cooldown.',
    };
  }

  if (error instanceof ContextOverflowError) {
    return {
      category: 'context-overflow',
      retryable: true,
      message: error.message,
      originalError: error,
      suggestion: 'Trigger emergency compaction to reduce context size, then retry.',
    };
  }

  if (error instanceof BudgetExceededError) {
    return {
      category: 'budget-exceeded',
      retryable: false,
      message: error.message,
      originalError: error,
      suggestion: 'Increase maxSessionCost or start a new session.',
    };
  }

  const err = error as any;
  const status = err?.status ?? err?.statusCode;
  let message = err?.message ?? String(error);

  // Extract provider-specific details hidden in the AI SDK APICallError
  if (err?.responseBody) {
    try {
      const parsed =
        typeof err.responseBody === 'string' ? JSON.parse(err.responseBody) : err.responseBody;
      if (parsed.error && typeof parsed.error === 'string') {
        message = `${message} — ${parsed.error}`;
      } else if (parsed.message) {
        message = `${message} — ${parsed.message}`;
      } else {
        message = `${message} — ${JSON.stringify(parsed)}`;
      }
    } catch {
      // Not JSON, just append the raw text if it's short enough
      if (typeof err.responseBody === 'string' && err.responseBody.length < 200) {
        message = `${message} — ${err.responseBody}`;
      }
    }
  }

  const code = err?.code;
  const lowerMessage = message.toLowerCase();

  // Rate limiting
  if (status === 429) {
    return {
      category: 'rate-limit',
      retryable: true,
      message,
      originalError: error,
      suggestion: 'Wait and retry with exponential backoff.',
    };
  }

  // Authentication
  if (status === 401 || status === 403) {
    return {
      category: 'auth',
      retryable: false,
      message,
      originalError: error,
      suggestion: 'Check API key or authentication credentials.',
    };
  }

  // Context overflow from API response
  if (
    lowerMessage.includes('context_length_exceeded') ||
    lowerMessage.includes('maximum context length') ||
    lowerMessage.includes('token limit') ||
    lowerMessage.includes('too many tokens') ||
    lowerMessage.includes('request too large') ||
    status === 413
  ) {
    return {
      category: 'context-overflow',
      retryable: true,
      message,
      originalError: error,
      suggestion: 'Trigger emergency compaction to reduce context size, then retry.',
    };
  }

  // Content refusal
  if (
    lowerMessage.includes('content_policy') ||
    lowerMessage.includes('content filter') ||
    lowerMessage.includes('safety') ||
    lowerMessage.includes('refused') ||
    lowerMessage.includes('harmful')
  ) {
    return {
      category: 'refusal',
      retryable: false,
      message,
      originalError: error,
      suggestion: 'Rephrase the request to avoid triggering content filters.',
    };
  }

  // Timeout
  if (
    code === 'ETIMEDOUT' ||
    code === 'ESOCKETTIMEDOUT' ||
    code === 'ECONNABORTED' ||
    lowerMessage.includes('timeout')
  ) {
    return {
      category: 'timeout',
      retryable: true,
      message,
      originalError: error,
      suggestion: 'The request timed out. Retry with a smaller payload.',
    };
  }

  // Server errors
  if (
    status === 500 ||
    status === 502 ||
    status === 503 ||
    status === 529 ||
    code === 'ECONNRESET'
  ) {
    return {
      category: 'server-error',
      retryable: true,
      message,
      originalError: error,
      suggestion: 'Transient server error. Retry with exponential backoff.',
    };
  }

  // Parse errors (JSON schema validation failures, etc.)
  if (
    lowerMessage.includes('json') ||
    lowerMessage.includes('parse') ||
    lowerMessage.includes('schema')
  ) {
    return {
      category: 'parse-error',
      retryable: true,
      message,
      originalError: error,
      suggestion: 'The model produced invalid output. Retry.',
    };
  }

  // Unknown
  return {
    category: 'unknown',
    retryable: false,
    message,
    originalError: error,
  };
}
