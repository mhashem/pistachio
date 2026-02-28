import { describe, it, expect } from 'vitest';
import { categorizeError, ContextOverflowError, BudgetExceededError } from '../errors.js';

describe('ContextOverflowError', () => {
  it('has correct properties', () => {
    const err = new ContextOverflowError(200_000, 128_000, 'gpt-4o');
    expect(err.estimatedTokens).toBe(200_000);
    expect(err.availableTokens).toBe(128_000);
    expect(err.modelId).toBe('gpt-4o');
    expect(err.name).toBe('ContextOverflowError');
    expect(err.message).toContain('200,000');
    expect(err.message).toContain('128,000');
    expect(err.message).toContain('gpt-4o');
  });
});

describe('BudgetExceededError', () => {
  it('has correct properties', () => {
    const err = new BudgetExceededError(5.5, 5.0);
    expect(err.currentCost).toBe(5.5);
    expect(err.budgetLimit).toBe(5.0);
    expect(err.name).toBe('BudgetExceededError');
  });
});

describe('categorizeError', () => {
  it('categorizes ContextOverflowError correctly', () => {
    const err = new ContextOverflowError(200_000, 128_000, 'gpt-4o');
    const result = categorizeError(err);
    expect(result.category).toBe('context-overflow');
    expect(result.retryable).toBe(true);
    expect(result.suggestion).toContain('compaction');
  });

  it('categorizes BudgetExceededError correctly', () => {
    const err = new BudgetExceededError(5.5, 5.0);
    const result = categorizeError(err);
    expect(result.category).toBe('budget-exceeded');
    expect(result.retryable).toBe(false);
  });

  it('categorizes 429 as rate-limit', () => {
    const err = { status: 429, message: 'Too many requests' };
    const result = categorizeError(err);
    expect(result.category).toBe('rate-limit');
    expect(result.retryable).toBe(true);
  });

  it('categorizes 401 as auth', () => {
    const err = { status: 401, message: 'Unauthorized' };
    const result = categorizeError(err);
    expect(result.category).toBe('auth');
    expect(result.retryable).toBe(false);
  });

  it('categorizes 403 as auth', () => {
    const err = { status: 403, message: 'Forbidden' };
    const result = categorizeError(err);
    expect(result.category).toBe('auth');
    expect(result.retryable).toBe(false);
  });

  it('categorizes 500 as server-error', () => {
    const err = { status: 500, message: 'Internal server error' };
    const result = categorizeError(err);
    expect(result.category).toBe('server-error');
    expect(result.retryable).toBe(true);
  });

  it('categorizes 502 as server-error', () => {
    const err = { status: 502, message: 'Bad gateway' };
    const result = categorizeError(err);
    expect(result.category).toBe('server-error');
    expect(result.retryable).toBe(true);
  });

  it('categorizes 503 as server-error', () => {
    const err = { status: 503, message: 'Service unavailable' };
    const result = categorizeError(err);
    expect(result.category).toBe('server-error');
    expect(result.retryable).toBe(true);
  });

  it('categorizes ECONNRESET as server-error', () => {
    const err = { code: 'ECONNRESET', message: 'Connection reset' };
    const result = categorizeError(err);
    expect(result.category).toBe('server-error');
    expect(result.retryable).toBe(true);
  });

  it('categorizes context_length_exceeded as context-overflow', () => {
    const err = { status: 400, message: 'context_length_exceeded' };
    const result = categorizeError(err);
    expect(result.category).toBe('context-overflow');
    expect(result.retryable).toBe(true);
  });

  it('categorizes token limit messages as context-overflow', () => {
    const err = { message: 'This request has too many tokens' };
    const result = categorizeError(err);
    expect(result.category).toBe('context-overflow');
    expect(result.retryable).toBe(true);
  });

  it('categorizes content_policy as refusal', () => {
    const err = { message: 'content_policy violation detected' };
    const result = categorizeError(err);
    expect(result.category).toBe('refusal');
    expect(result.retryable).toBe(false);
  });

  it('categorizes timeout errors', () => {
    const err = { code: 'ETIMEDOUT', message: 'Timed out' };
    const result = categorizeError(err);
    expect(result.category).toBe('timeout');
    expect(result.retryable).toBe(true);
  });

  it('categorizes unknown errors', () => {
    const err = { status: 400, message: 'Some weird error' };
    const result = categorizeError(err);
    expect(result.category).toBe('unknown');
    expect(result.retryable).toBe(false);
  });

  it('preserves original error', () => {
    const originalErr = new Error('test');
    const result = categorizeError(originalErr);
    expect(result.originalError).toBe(originalErr);
  });
});
