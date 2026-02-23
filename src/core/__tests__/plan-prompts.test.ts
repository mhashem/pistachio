/**
 * S48 — Plan prompts tests.
 *
 * Tests plan file stub generation, synthetic message building,
 * and plan enter response formatting.
 */
import { describe, it, expect } from 'vitest';
import {
  generatePlanFileStub,
  buildPlanSyntheticMessage,
  buildPlanEnterResponse,
} from '../plan-prompts.js';
import type { PlanSession } from '../plan-session.js';

function makeSession(overrides: Partial<PlanSession> = {}): PlanSession {
  return {
    id: 'plan-test',
    title: 'Test Plan',
    filePath: '/project/.agent/plans/test-plan.md',
    phase: 1,
    createdAt: new Date(),
    ...overrides,
  };
}

describe('generatePlanFileStub', () => {
  it('includes the title in header', () => {
    const stub = generatePlanFileStub('Add Authentication');
    expect(stub).toContain('# Plan: Add Authentication');
  });

  it('includes all required sections', () => {
    const stub = generatePlanFileStub('Test');
    expect(stub).toContain('## Context');
    expect(stub).toContain('## Analysis');
    expect(stub).toContain('## Approach');
    expect(stub).toContain('## Steps');
    expect(stub).toContain('## Risks');
    expect(stub).toContain('## Alternatives Considered');
  });

  it('includes creation date', () => {
    const stub = generatePlanFileStub('Test');
    const today = new Date().toISOString().split('T')[0];
    expect(stub).toContain(`Created: ${today}`);
  });

  it('marks status as Draft', () => {
    const stub = generatePlanFileStub('Test');
    expect(stub).toContain('Status: Draft');
  });
});

describe('buildPlanSyntheticMessage', () => {
  it('includes phase number and name', () => {
    const msg = buildPlanSyntheticMessage(makeSession({ phase: 1 }));
    expect(msg).toContain('Phase 1/5: Explore');
  });

  it('includes plan title', () => {
    const msg = buildPlanSyntheticMessage(makeSession({ title: 'My Feature' }));
    expect(msg).toContain('"My Feature"');
  });

  it('includes plan file path', () => {
    const msg = buildPlanSyntheticMessage(
      makeSession({ filePath: '/project/.agent/plans/my-feature.md' }),
    );
    expect(msg).toContain('/project/.agent/plans/my-feature.md');
  });

  it('marks current phase with arrow indicator', () => {
    const msg = buildPlanSyntheticMessage(makeSession({ phase: 2 }));
    expect(msg).toContain('► Phase 2: Design');
  });

  it('includes phase-specific instructions', () => {
    const msg1 = buildPlanSyntheticMessage(makeSession({ phase: 1 }));
    expect(msg1).toContain('EXPLORE');
    expect(msg1).toContain('task_agent');

    const msg4 = buildPlanSyntheticMessage(makeSession({ phase: 4 }));
    expect(msg4).toContain('WRITE');
    expect(msg4).toContain('Steps section');
  });

  it('reminds about read-only constraints', () => {
    const msg = buildPlanSyntheticMessage(makeSession());
    expect(msg).toContain('CANNOT modify source files');
  });

  it('mentions plan_advance and plan_exit', () => {
    const msg = buildPlanSyntheticMessage(makeSession());
    expect(msg).toContain('plan_advance');
    expect(msg).toContain('plan_exit');
  });
});

describe('buildPlanEnterResponse', () => {
  it('includes plan title', () => {
    const resp = buildPlanEnterResponse(makeSession({ title: 'Auth Feature' }));
    expect(resp).toContain('"Auth Feature"');
  });

  it('includes plan file path', () => {
    const resp = buildPlanEnterResponse(
      makeSession({ filePath: '/project/.agent/plans/auth-feature.md' }),
    );
    expect(resp).toContain('/project/.agent/plans/auth-feature.md');
  });

  it('lists all 5 phases', () => {
    const resp = buildPlanEnterResponse(makeSession());
    expect(resp).toContain('Phase 1: Explore');
    expect(resp).toContain('Phase 2: Design');
    expect(resp).toContain('Phase 3: Synthesize');
    expect(resp).toContain('Phase 4: Write');
    expect(resp).toContain('Phase 5: Exit');
  });

  it('indicates Phase 1 is active', () => {
    const resp = buildPlanEnterResponse(makeSession());
    expect(resp).toContain('currently in Phase 1');
  });
});
