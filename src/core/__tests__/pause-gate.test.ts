import { describe, it, expect } from 'vitest';
import { PauseGate } from '../pause-gate.js';

describe('PauseGate', () => {
  it('isPaused is initially false', () => {
    const gate = new PauseGate();
    expect(gate.isPaused).toBe(false);
  });

  it('waitIfPaused() resolves immediately when not paused', async () => {
    const gate = new PauseGate();
    // Should resolve without hanging
    await gate.waitIfPaused();
  });

  it('pause() sets isPaused to true', () => {
    const gate = new PauseGate();
    gate.pause();
    expect(gate.isPaused).toBe(true);
  });

  it('resume() sets isPaused to false', () => {
    const gate = new PauseGate();
    gate.pause();
    expect(gate.isPaused).toBe(true);
    gate.resume();
    expect(gate.isPaused).toBe(false);
  });

  it('waitIfPaused() blocks when paused (returns pending promise)', async () => {
    const gate = new PauseGate();
    gate.pause();

    let resolved = false;
    const waiting = gate.waitIfPaused().then(() => {
      resolved = true;
    });

    // Give the microtask queue a chance to flush
    await Promise.resolve();
    expect(resolved).toBe(false);

    // Clean up: resume so the promise resolves
    gate.resume();
    await waiting;
    expect(resolved).toBe(true);
  });

  it('resume() unblocks pending waitIfPaused() calls', async () => {
    const gate = new PauseGate();
    gate.pause();

    let resolved = false;
    const waiting = gate.waitIfPaused().then(() => {
      resolved = true;
    });

    // Still blocked
    await Promise.resolve();
    expect(resolved).toBe(false);

    // Resume should unblock
    gate.resume();
    await waiting;
    expect(resolved).toBe(true);
  });

  it('multiple waitIfPaused() calls all resolve on resume', async () => {
    const gate = new PauseGate();
    gate.pause();

    const results: number[] = [];
    const p1 = gate.waitIfPaused().then(() => results.push(1));
    const p2 = gate.waitIfPaused().then(() => results.push(2));
    const p3 = gate.waitIfPaused().then(() => results.push(3));

    // None should have resolved yet
    await Promise.resolve();
    expect(results).toEqual([]);

    gate.resume();
    await Promise.all([p1, p2, p3]);

    expect(results).toHaveLength(3);
    expect(results).toContain(1);
    expect(results).toContain(2);
    expect(results).toContain(3);
  });

  it('double pause is idempotent', () => {
    const gate = new PauseGate();
    gate.pause();
    gate.pause(); // second call should be a no-op
    expect(gate.isPaused).toBe(true);

    // Single resume should still work
    gate.resume();
    expect(gate.isPaused).toBe(false);
  });

  it('double resume is safe', () => {
    const gate = new PauseGate();
    gate.pause();
    gate.resume();
    gate.resume(); // second call should be a no-op
    expect(gate.isPaused).toBe(false);
  });

  it('resume without prior pause is a no-op', () => {
    const gate = new PauseGate();
    // Should not throw
    gate.resume();
    expect(gate.isPaused).toBe(false);
  });

  it('can be paused and resumed multiple cycles', async () => {
    const gate = new PauseGate();

    // Cycle 1
    gate.pause();
    expect(gate.isPaused).toBe(true);
    let resolved = false;
    const p1 = gate.waitIfPaused().then(() => {
      resolved = true;
    });
    await Promise.resolve();
    expect(resolved).toBe(false);
    gate.resume();
    await p1;
    expect(resolved).toBe(true);

    // Cycle 2
    gate.pause();
    expect(gate.isPaused).toBe(true);
    resolved = false;
    const p2 = gate.waitIfPaused().then(() => {
      resolved = true;
    });
    await Promise.resolve();
    expect(resolved).toBe(false);
    gate.resume();
    await p2;
    expect(resolved).toBe(true);
  });
});
