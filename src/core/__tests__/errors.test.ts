import { describe, it, expect } from 'vitest';
import { ContextOverflowError, BudgetExceededError } from '../errors.js';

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
