/**
 * Sprint 28 — Session singleton tests.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { session } from '../session.js';

// ── Helpers ───────────────────────────────────────────────────────────────────

beforeEach(() => {
  session.reset();
});

// ── session.id ────────────────────────────────────────────────────────────────

describe('session.id', () => {
  it('has expected format (sess-<timestamp>-<random>)', () => {
    expect(session.id).toMatch(/^sess-\d+-[a-z0-9]+$/);
  });

  it('is stable across multiple reads', () => {
    expect(session.id).toBe(session.id);
  });
});

// ── recordUsage ───────────────────────────────────────────────────────────────

describe('recordUsage()', () => {
  it('updates last-call snapshot', () => {
    session.recordUsage(1000, 200);
    expect(session.lastInputTokens).toBe(1000);
    expect(session.lastOutputTokens).toBe(200);
  });

  it('updates cumulative totals', () => {
    session.recordUsage(1000, 200);
    session.recordUsage(500, 100);
    expect(session.totalInputTokens).toBe(1500);
    expect(session.totalOutputTokens).toBe(300);
  });

  it('last-call snapshot reflects only the most recent call', () => {
    session.recordUsage(1000, 200);
    session.recordUsage(42, 7);
    expect(session.lastInputTokens).toBe(42);
    expect(session.lastOutputTokens).toBe(7);
  });

  it('starts at zero before any calls', () => {
    expect(session.totalInputTokens).toBe(0);
    expect(session.totalOutputTokens).toBe(0);
    expect(session.lastInputTokens).toBe(0);
    expect(session.lastOutputTokens).toBe(0);
  });
});

// ── reset ─────────────────────────────────────────────────────────────────────

describe('reset()', () => {
  it('zeroes all counters', () => {
    session.recordUsage(999, 888);
    session.reset();
    expect(session.totalInputTokens).toBe(0);
    expect(session.totalOutputTokens).toBe(0);
    expect(session.lastInputTokens).toBe(0);
    expect(session.lastOutputTokens).toBe(0);
  });
});

// ── estimateCost ──────────────────────────────────────────────────────────────

describe('estimateCost()', () => {
  it('returns 0 for an unknown model with no provider default', () => {
    session.recordUsage(1_000_000, 1_000_000);
    const cost = session.estimateCost('unknown-provider', 'gpt-X-turbo-ultra');
    expect(cost).toBe(0);
  });

  it('computes correct cost for claude-sonnet-4-6 ($3/$15 per 1M)', () => {
    // 1M input + 1M output → $3 + $15 = $18
    session.recordUsage(1_000_000, 1_000_000);
    const cost = session.estimateCost('anthropic', 'claude-sonnet-4-6');
    expect(cost).toBeCloseTo(18.0, 5);
  });

  it('computes correct cost for gpt-4o-mini ($0.15/$0.60 per 1M)', () => {
    // 2M input + 1M output → $0.30 + $0.60 = $0.90
    session.recordUsage(2_000_000, 1_000_000);
    const cost = session.estimateCost('openai', 'gpt-4o-mini');
    expect(cost).toBeCloseTo(0.90, 5);
  });

  it('uses provider default when model is not in the table', () => {
    // anthropic default: $3/$15 per 1M
    session.recordUsage(1_000_000, 0);
    const cost = session.estimateCost('anthropic', 'claude-future-model');
    expect(cost).toBeCloseTo(3.0, 5);
  });

  it('accumulates across multiple recordUsage calls', () => {
    session.recordUsage(500_000, 100_000);
    session.recordUsage(500_000, 100_000);
    // Total: 1M in + 200k out for claude-sonnet-4-6
    // $3.00 + $15 * 0.2 = $3.00 + $3.00 = $6.00
    const cost = session.estimateCost('anthropic', 'claude-sonnet-4-6');
    expect(cost).toBeCloseTo(6.0, 5);
  });
});

// ── getLastCallCost ───────────────────────────────────────────────────────────

describe('getLastCallCost()', () => {
  it('returns 0 before any usage', () => {
    const cost = session.getLastCallCost('anthropic', 'claude-sonnet-4-6');
    expect(cost).toBe(0);
  });

  it('returns cost for only the last call (not cumulative)', () => {
    session.recordUsage(1_000_000, 0);  // first call
    session.recordUsage(100_000, 0);    // second call — last
    // Only second call: 100k input at $3/1M = $0.30
    const cost = session.getLastCallCost('anthropic', 'claude-sonnet-4-6');
    expect(cost).toBeCloseTo(0.3, 5);
  });

  it('returns 0 for unknown provider/model', () => {
    session.recordUsage(1_000_000, 1_000_000);
    const cost = session.getLastCallCost('martian', 'gpt-infinity');
    expect(cost).toBe(0);
  });

  it('uses gemini-1.5-flash pricing ($0.075/$0.30 per 1M)', () => {
    // 1M input + 1M output → $0.075 + $0.30 = $0.375
    session.recordUsage(1_000_000, 1_000_000);
    const cost = session.getLastCallCost('google', 'gemini-1.5-flash');
    expect(cost).toBeCloseTo(0.375, 5);
  });
});
