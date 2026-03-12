import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { CircuitBreaker, CircuitOpenError } from '../circuit-breaker.js';

describe('CircuitBreaker', () => {
  let breaker: CircuitBreaker;

  beforeEach(() => {
    breaker = new CircuitBreaker({
      failureThreshold: 3,
      cooldownMs: 1000,
      halfOpenSuccessThreshold: 2,
    });
  });

  it('starts in closed state', () => {
    expect(breaker.getState()).toBe('closed');
  });

  it('stays closed on successes', () => {
    breaker.recordSuccess();
    breaker.recordSuccess();
    expect(breaker.getState()).toBe('closed');
  });

  it('opens after reaching failure threshold', () => {
    breaker.recordFailure();
    breaker.recordFailure();
    expect(breaker.getState()).toBe('closed');
    breaker.recordFailure();
    expect(breaker.getState()).toBe('open');
  });

  it('throws CircuitOpenError when open', () => {
    breaker.recordFailure();
    breaker.recordFailure();
    breaker.recordFailure();
    expect(() => breaker.canProceed()).toThrow(CircuitOpenError);
  });

  it('transitions to half-open after cooldown', () => {
    breaker.recordFailure();
    breaker.recordFailure();
    breaker.recordFailure();
    expect(breaker.getState()).toBe('open');

    // Fast-forward time
    vi.useFakeTimers();
    vi.advanceTimersByTime(1001);
    breaker.canProceed(); // Should transition to half-open
    expect(breaker.getState()).toBe('half-open');
    vi.useRealTimers();
  });

  it('closes from half-open after success threshold', () => {
    vi.useFakeTimers();
    breaker.recordFailure();
    breaker.recordFailure();
    breaker.recordFailure();
    vi.advanceTimersByTime(1001);
    breaker.canProceed();
    expect(breaker.getState()).toBe('half-open');

    breaker.recordSuccess();
    expect(breaker.getState()).toBe('half-open');
    breaker.recordSuccess();
    expect(breaker.getState()).toBe('closed');
    vi.useRealTimers();
  });

  it('reopens from half-open on failure', () => {
    vi.useFakeTimers();
    breaker.recordFailure();
    breaker.recordFailure();
    breaker.recordFailure();
    vi.advanceTimersByTime(1001);
    breaker.canProceed();
    expect(breaker.getState()).toBe('half-open');

    breaker.recordFailure();
    expect(breaker.getState()).toBe('open');
    vi.useRealTimers();
  });

  it('resets failure count on success in closed state', () => {
    breaker.recordFailure();
    breaker.recordFailure();
    breaker.recordSuccess();
    // Should have reset count — two more failures should not open
    breaker.recordFailure();
    breaker.recordFailure();
    expect(breaker.getState()).toBe('closed');
  });

  it('reset() returns to closed state', () => {
    breaker.recordFailure();
    breaker.recordFailure();
    breaker.recordFailure();
    expect(breaker.getState()).toBe('open');
    breaker.reset();
    expect(breaker.getState()).toBe('closed');
  });

  it('CircuitOpenError contains cooldown time', () => {
    const error = new CircuitOpenError(5000);
    expect(error.cooldownRemainingMs).toBe(5000);
    expect(error.message).toContain('5s');
    expect(error.name).toBe('CircuitOpenError');
  });
});
