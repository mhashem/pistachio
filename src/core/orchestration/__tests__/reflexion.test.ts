import { describe, it, expect } from 'vitest';
import {
  createReflectionMemory,
  addReflection,
  reflectionFromReview,
  reflectionFromError,
  getReflectionsFor,
  formatReflectionsForPrompt,
} from '../reflexion.js';
import type { Reflection, ReviewVerdict } from '../types.js';

describe('createReflectionMemory', () => {
  it('creates empty memory with default max entries', () => {
    const mem = createReflectionMemory();
    expect(mem.entries).toEqual([]);
    expect(mem.maxEntries).toBe(10);
  });

  it('creates empty memory with custom max entries', () => {
    const mem = createReflectionMemory(5);
    expect(mem.maxEntries).toBe(5);
  });
});

describe('addReflection', () => {
  it('adds a reflection entry', () => {
    const mem = createReflectionMemory();
    const r: Reflection = {
      agentRole: 'planner',
      iteration: 1,
      timestamp: Date.now(),
      successes: ['Found all files'],
      failures: [],
      lessons: ['Check deeply'],
    };
    addReflection(mem, r);
    expect(mem.entries).toHaveLength(1);
    expect(mem.entries[0]).toBe(r);
  });

  it('evicts oldest entries when exceeding maxEntries (FIFO)', () => {
    const mem = createReflectionMemory(3);
    for (let i = 0; i < 5; i++) {
      addReflection(mem, {
        agentRole: 'planner',
        iteration: i,
        timestamp: i,
        successes: [],
        failures: [],
        lessons: [`lesson-${i}`],
      });
    }
    expect(mem.entries).toHaveLength(3);
    expect(mem.entries[0].iteration).toBe(2);
    expect(mem.entries[2].iteration).toBe(4);
  });
});

describe('reflectionFromReview', () => {
  it('extracts failures from blocker issues', () => {
    const verdict: ReviewVerdict = {
      approved: false,
      issues: [
        {
          severity: 'blocker',
          description: 'Missing error handling',
          location: 'agent.ts:42',
          suggestion: 'Add try-catch',
        },
        { severity: 'warning', description: 'Could improve naming' },
      ],
      suggestions: ['Add tests'],
      summary: 'Needs fixes',
    };

    const r = reflectionFromReview('implementer', 1, verdict);
    expect(r.agentRole).toBe('implementer');
    expect(r.iteration).toBe(1);
    expect(r.failures).toContain('Missing error handling (agent.ts:42)');
    expect(r.successes).toEqual([]);
    expect(r.reviewerFeedback).toBe('Needs fixes');
    expect(r.lessons).toContain('Add tests');
    expect(r.lessons).toContain('Add try-catch');
  });

  it('marks successes when approved', () => {
    const verdict: ReviewVerdict = {
      approved: true,
      issues: [],
      suggestions: [],
      summary: 'Looks good',
    };

    const r = reflectionFromReview('planner', 2, verdict);
    expect(r.successes).toContain('Review passed');
    expect(r.failures).toEqual([]);
  });
});

describe('reflectionFromError', () => {
  it('captures error in failures and lessons', () => {
    const r = reflectionFromError('implementer', 3, 'Connection timeout');
    expect(r.agentRole).toBe('implementer');
    expect(r.iteration).toBe(3);
    expect(r.failures).toContain('Connection timeout');
    expect(r.lessons).toContain('Avoid the error: Connection timeout');
    expect(r.successes).toEqual([]);
  });
});

describe('getReflectionsFor', () => {
  it('filters by role', () => {
    const mem = createReflectionMemory();
    addReflection(mem, {
      agentRole: 'planner',
      iteration: 1,
      timestamp: 1,
      successes: [],
      failures: [],
      lessons: [],
    });
    addReflection(mem, {
      agentRole: 'implementer',
      iteration: 1,
      timestamp: 2,
      successes: [],
      failures: [],
      lessons: [],
    });
    addReflection(mem, {
      agentRole: 'planner',
      iteration: 2,
      timestamp: 3,
      successes: [],
      failures: [],
      lessons: [],
    });

    const plannerReflections = getReflectionsFor(mem, 'planner');
    expect(plannerReflections).toHaveLength(2);
    expect(plannerReflections.every((r) => r.agentRole === 'planner')).toBe(true);
  });
});

describe('formatReflectionsForPrompt', () => {
  it('returns empty string when no reflections for role', () => {
    const mem = createReflectionMemory();
    expect(formatReflectionsForPrompt(mem, 'planner')).toBe('');
  });

  it('formats reflections as markdown', () => {
    const mem = createReflectionMemory();
    addReflection(mem, {
      agentRole: 'implementer',
      iteration: 1,
      timestamp: Date.now(),
      successes: [],
      failures: ['Missing import'],
      reviewerFeedback: 'Fix the import',
      lessons: ['Check imports first'],
    });

    const formatted = formatReflectionsForPrompt(mem, 'implementer');
    expect(formatted).toContain('## Reflection Memory');
    expect(formatted).toContain('### Iteration 1');
    expect(formatted).toContain('Missing import');
    expect(formatted).toContain('Fix the import');
    expect(formatted).toContain('Check imports first');
  });

  it('does not include reflections from other roles', () => {
    const mem = createReflectionMemory();
    addReflection(mem, {
      agentRole: 'planner',
      iteration: 1,
      timestamp: Date.now(),
      successes: ['Good plan'],
      failures: [],
      lessons: [],
    });

    expect(formatReflectionsForPrompt(mem, 'implementer')).toBe('');
  });
});
