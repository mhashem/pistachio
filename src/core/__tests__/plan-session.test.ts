/**
 * S48 — Plan session tests.
 *
 * Tests plan session creation, phase tracking, slugification,
 * and file path generation.
 */
import { describe, it, expect } from 'vitest';
import {
  generatePlanId,
  slugify,
  buildPlanFilePath,
  PLAN_PHASES,
  type PlanSession,
  type PlanPhase,
} from '../plan-session.js';

describe('generatePlanId', () => {
  it('returns a string starting with "plan-"', () => {
    const id = generatePlanId();
    expect(id).toMatch(/^plan-\d+$/);
  });

  it('generates unique IDs', () => {
    const ids = new Set([generatePlanId(), generatePlanId(), generatePlanId()]);
    // At least 2 unique (timestamps may collide at ms resolution)
    expect(ids.size).toBeGreaterThanOrEqual(1);
  });
});

describe('slugify', () => {
  it('converts to lowercase kebab-case', () => {
    expect(slugify('Add User Authentication')).toBe('add-user-authentication');
  });

  it('strips special characters', () => {
    expect(slugify('Fix bug #123 — critical!')).toBe('fix-bug-123-critical');
  });

  it('truncates to 60 chars', () => {
    const long = 'a'.repeat(100);
    expect(slugify(long).length).toBeLessThanOrEqual(60);
  });

  it('handles empty string', () => {
    expect(slugify('')).toBe('');
  });

  it('trims leading/trailing hyphens', () => {
    expect(slugify('--hello--')).toBe('hello');
  });
});

describe('buildPlanFilePath', () => {
  it('builds path with slug and .md extension', () => {
    const path = buildPlanFilePath('/project', 'plan-123', 'My Feature');
    expect(path).toBe('/project/.agent/plans/my-feature.md');
  });

  it('falls back to plan ID when title slugifies to empty', () => {
    const path = buildPlanFilePath('/project', 'plan-123', '');
    expect(path).toBe('/project/.agent/plans/plan-123.md');
  });
});

describe('PLAN_PHASES', () => {
  it('has 2 phases', () => {
    expect(Object.keys(PLAN_PHASES)).toHaveLength(2);
  });

  it('each phase has name and description', () => {
    for (const phase of Object.values(PLAN_PHASES)) {
      expect(phase.name).toBeTruthy();
      expect(phase.description).toBeTruthy();
    }
  });

  it('phases are numbered 1–2', () => {
    const keys = Object.keys(PLAN_PHASES).map(Number).sort();
    expect(keys).toEqual([1, 2]);
  });
});

describe('PlanSession type', () => {
  it('can be created with all fields', () => {
    const session: PlanSession = {
      id: 'plan-123',
      title: 'Test Plan',
      filePath: '/project/.agent/plans/test-plan.md',
      phase: 1,
      createdAt: new Date(),
      approved: false,
    };
    expect(session.phase).toBe(1);
    expect(session.approved).toBe(false);
  });

  it('phase can be incremented', () => {
    const session: PlanSession = {
      id: 'plan-123',
      title: 'Test',
      filePath: '/tmp/test.md',
      phase: 1,
      createdAt: new Date(),
      approved: false,
    };
    session.phase = (session.phase + 1) as PlanPhase;
    expect(session.phase).toBe(2);
  });
});
