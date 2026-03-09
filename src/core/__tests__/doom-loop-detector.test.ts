import { describe, it, expect } from 'vitest';
import { DoomLoopDetector } from '../doom-loop-detector.js';

describe('DoomLoopDetector', () => {
  it('starts at level 0 with no interruptions', () => {
    const d = new DoomLoopDetector();
    expect(d.getLevel()).toBe(0);
    expect(d.getContextInjection()).toBe('');
    expect(d.getConsecutiveCount()).toBe(0);
  });

  it('stays at level 0 after 1 interrupted turn', () => {
    const d = new DoomLoopDetector();
    d.recordTurn(true);
    expect(d.getLevel()).toBe(0);
    expect(d.getContextInjection()).toBe('');
  });

  it('escalates to level 1 after 2 interrupted turns', () => {
    const d = new DoomLoopDetector();
    d.recordTurn(true);
    d.recordTurn(true);
    expect(d.getLevel()).toBe(1);
    expect(d.getContextInjection()).toContain('WARNING');
  });

  it('escalates to level 2 after 3 interrupted turns', () => {
    const d = new DoomLoopDetector();
    d.recordTurn(true);
    d.recordTurn(true);
    d.recordTurn(true);
    expect(d.getLevel()).toBe(2);
    expect(d.getContextInjection()).toContain('STRATEGY CHANGE');
  });

  it('escalates to level 3 after 4+ interrupted turns', () => {
    const d = new DoomLoopDetector();
    for (let i = 0; i < 4; i++) d.recordTurn(true);
    expect(d.getLevel()).toBe(3);
    expect(d.getContextInjection()).toContain('DOOM LOOP');
  });

  it('resets on successful turn', () => {
    const d = new DoomLoopDetector();
    d.recordTurn(true);
    d.recordTurn(true);
    d.recordTurn(true);
    expect(d.getLevel()).toBe(2);
    d.recordTurn(false); // success
    expect(d.getLevel()).toBe(0);
    expect(d.getConsecutiveCount()).toBe(0);
  });

  it('stays at level 3 for more interruptions', () => {
    const d = new DoomLoopDetector();
    for (let i = 0; i < 10; i++) d.recordTurn(true);
    expect(d.getLevel()).toBe(3);
    expect(d.getConsecutiveCount()).toBe(10);
  });

  it('reset() clears state', () => {
    const d = new DoomLoopDetector();
    d.recordTurn(true);
    d.recordTurn(true);
    d.reset();
    expect(d.getConsecutiveCount()).toBe(0);
    expect(d.getLevel()).toBe(0);
  });
});
