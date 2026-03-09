/**
 * CircuitBreaker — Prevents cascading failures during prolonged API outages.
 *
 * States:
 *   - closed: Normal operation, requests pass through
 *   - open: Requests blocked, waiting for cooldown
 *   - half-open: Testing if service recovered (limited requests allowed)
 *
 * Transitions:
 *   closed → open: failureThreshold consecutive failures
 *   open → half-open: cooldownMs elapsed
 *   half-open → closed: halfOpenSuccessThreshold consecutive successes
 *   half-open → open: any failure
 */

export type CircuitState = 'closed' | 'open' | 'half-open';

export interface CircuitBreakerConfig {
  /** Number of consecutive failures before opening the circuit. Default: 5. */
  failureThreshold: number;
  /** Time in ms to wait before allowing half-open probes. Default: 60000. */
  cooldownMs: number;
  /** Number of successes in half-open state before closing. Default: 2. */
  halfOpenSuccessThreshold: number;
}

const DEFAULT_CONFIG: CircuitBreakerConfig = {
  failureThreshold: 5,
  cooldownMs: 60_000,
  halfOpenSuccessThreshold: 2,
};

export class CircuitBreaker {
  private state: CircuitState = 'closed';
  private failureCount = 0;
  private successCount = 0;
  private lastFailureTime = 0;
  private config: CircuitBreakerConfig;

  constructor(config?: Partial<CircuitBreakerConfig>) {
    this.config = { ...DEFAULT_CONFIG, ...config };
  }

  /**
   * Check if a request can proceed. Throws CircuitOpenError if the circuit is open.
   * Transitions from open → half-open if cooldown has elapsed.
   */
  canProceed(): void {
    if (this.state === 'open') {
      if (Date.now() - this.lastFailureTime >= this.config.cooldownMs) {
        this.state = 'half-open';
        this.successCount = 0;
      } else {
        throw new CircuitOpenError(
          this.config.cooldownMs - (Date.now() - this.lastFailureTime),
        );
      }
    }
  }

  /** Record a successful request. May transition half-open → closed. */
  recordSuccess(): void {
    if (this.state === 'half-open') {
      this.successCount++;
      if (this.successCount >= this.config.halfOpenSuccessThreshold) {
        this.state = 'closed';
        this.failureCount = 0;
      }
    } else {
      this.failureCount = 0;
    }
  }

  /** Record a failed request. May transition closed → open or half-open → open. */
  recordFailure(): void {
    this.failureCount++;
    this.lastFailureTime = Date.now();
    if (this.state === 'half-open') {
      this.state = 'open';
    } else if (this.failureCount >= this.config.failureThreshold) {
      this.state = 'open';
    }
  }

  getState(): CircuitState {
    return this.state;
  }

  reset(): void {
    this.state = 'closed';
    this.failureCount = 0;
    this.successCount = 0;
    this.lastFailureTime = 0;
  }
}

export class CircuitOpenError extends Error {
  constructor(public readonly cooldownRemainingMs: number) {
    super(
      `Circuit breaker open — retry in ${Math.ceil(cooldownRemainingMs / 1000)}s`,
    );
    this.name = 'CircuitOpenError';
  }
}
