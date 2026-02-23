/**
 * S48 — Plan tools tests.
 *
 * Tests plan_enter, plan_exit, and plan_advance tool behavior
 * including profile switching, file creation, and phase progression.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs/promises';
import * as path from 'path';
import { PlanEnterTool } from '../plan-enter.js';
import { PlanExitTool } from '../plan-exit.js';
import { PlanAdvanceTool } from '../plan-advance.js';
import {
  BUILD_PROFILE,
  PLAN_PROFILE,
  type AgentProfile,
} from '../../core/agent-profiles.js';
import type { PlanSession } from '../../core/plan-session.js';

// Use a temp dir for plan files
const tmpDir = path.join('/tmp', `pistachio-plan-test-${Date.now()}`);

function makeProfileRef(initial?: AgentProfile) {
  return { current: initial as AgentProfile | undefined };
}

function makePlanSessionRef(initial: PlanSession | null = null) {
  return { current: initial };
}

beforeEach(async () => {
  await fs.mkdir(path.join(tmpDir, '.agent', 'plans'), { recursive: true });
});

afterEach(async () => {
  try {
    await fs.rm(tmpDir, { recursive: true, force: true });
  } catch {
    // Cleanup best-effort
  }
});

// ── PlanEnterTool ────────────────────────────────────────────────────────────

describe('PlanEnterTool', () => {
  it('has name "plan_enter" and is safe', () => {
    const tool = new PlanEnterTool({
      profileRef: makeProfileRef(BUILD_PROFILE),
      planSessionRef: makePlanSessionRef(),
      planProfile: PLAN_PROFILE,
      projectRoot: tmpDir,
    });
    expect(tool.name).toBe('plan_enter');
    expect(tool.isSafe).toBe(true);
  });

  it('creates a plan file and switches to plan profile', async () => {
    const profileRef = makeProfileRef(BUILD_PROFILE);
    const planSessionRef = makePlanSessionRef();
    const tool = new PlanEnterTool({
      profileRef,
      planSessionRef,
      planProfile: PLAN_PROFILE,
      projectRoot: tmpDir,
    });

    const result = await tool.execute({ title: 'Add Authentication' });

    // Profile switched
    expect(profileRef.current).toBe(PLAN_PROFILE);

    // Plan session created
    expect(planSessionRef.current).not.toBeNull();
    expect(planSessionRef.current!.title).toBe('Add Authentication');
    expect(planSessionRef.current!.phase).toBe(1);

    // Plan file created
    const filePath = planSessionRef.current!.filePath;
    const content = await fs.readFile(filePath, 'utf-8');
    expect(content).toContain('# Plan: Add Authentication');
    expect(content).toContain('## Context');

    // Response includes workflow instructions
    expect(result).toContain('Phase 1');
    expect(result).toContain('Explore');
  });

  it('rejects if already in plan mode', async () => {
    const existingSession: PlanSession = {
      id: 'plan-existing',
      title: 'Existing Plan',
      filePath: '/tmp/existing.md',
      phase: 2,
      createdAt: new Date(),
    };
    const tool = new PlanEnterTool({
      profileRef: makeProfileRef(PLAN_PROFILE),
      planSessionRef: makePlanSessionRef(existingSession),
      planProfile: PLAN_PROFILE,
      projectRoot: tmpDir,
    });

    const result = await tool.execute({ title: 'New Plan' });
    expect(result).toContain('Already in plan mode');
    expect(result).toContain('Existing Plan');
  });
});

// ── PlanExitTool ─────────────────────────────────────────────────────────────

describe('PlanExitTool', () => {
  it('has name "plan_exit" and is safe', () => {
    const tool = new PlanExitTool({
      profileRef: makeProfileRef(PLAN_PROFILE),
      planSessionRef: makePlanSessionRef(),
      buildProfile: BUILD_PROFILE,
    });
    expect(tool.name).toBe('plan_exit');
    expect(tool.isSafe).toBe(true);
  });

  it('switches back to build profile and clears plan session', async () => {
    const planFile = path.join(tmpDir, '.agent', 'plans', 'test-exit.md');
    await fs.writeFile(planFile, '# Plan: Test Exit\n\n## Context\nSome context');

    const session: PlanSession = {
      id: 'plan-exit-test',
      title: 'Test Exit',
      filePath: planFile,
      phase: 5,
      createdAt: new Date(),
    };

    const profileRef = makeProfileRef(PLAN_PROFILE);
    const planSessionRef = makePlanSessionRef(session);

    const tool = new PlanExitTool({
      profileRef,
      planSessionRef,
      buildProfile: BUILD_PROFILE,
    });

    const result = await tool.execute({ summary: 'Three-step authentication implementation.' });

    expect(profileRef.current).toBe(BUILD_PROFILE);
    expect(planSessionRef.current).toBeNull();
    expect(result).toContain('Plan complete');
    expect(result).toContain('Test Exit');
    expect(result).toContain('Three-step authentication');
    expect(result).toContain('build mode');
  });

  it('returns error when not in plan mode', async () => {
    const tool = new PlanExitTool({
      profileRef: makeProfileRef(BUILD_PROFILE),
      planSessionRef: makePlanSessionRef(),
      buildProfile: BUILD_PROFILE,
    });

    const result = await tool.execute({ summary: 'test' });
    expect(result).toContain('Not currently in plan mode');
  });
});

// ── PlanAdvanceTool ──────────────────────────────────────────────────────────

describe('PlanAdvanceTool', () => {
  it('has name "plan_advance" and is safe', () => {
    const tool = new PlanAdvanceTool({ planSessionRef: makePlanSessionRef() });
    expect(tool.name).toBe('plan_advance');
    expect(tool.isSafe).toBe(true);
  });

  it('advances phase from 1 to 2', async () => {
    const session: PlanSession = {
      id: 'plan-adv',
      title: 'Test Advance',
      filePath: '/tmp/test.md',
      phase: 1,
      createdAt: new Date(),
    };
    const planSessionRef = makePlanSessionRef(session);
    const tool = new PlanAdvanceTool({ planSessionRef });

    const result = await tool.execute({ notes: 'Found 5 relevant files.' });

    expect(session.phase).toBe(2);
    expect(result).toContain('Phase 1');
    expect(result).toContain('complete');
    expect(result).toContain('Phase 2');
    expect(result).toContain('Design');
  });

  it('advances through all phases sequentially', async () => {
    const session: PlanSession = {
      id: 'plan-seq',
      title: 'Sequential Test',
      filePath: '/tmp/test.md',
      phase: 1,
      createdAt: new Date(),
    };
    const ref = makePlanSessionRef(session);
    const tool = new PlanAdvanceTool({ planSessionRef: ref });

    await tool.execute({}); // 1 → 2
    expect(session.phase).toBe(2);

    await tool.execute({}); // 2 → 3
    expect(session.phase).toBe(3);

    await tool.execute({}); // 3 → 4
    expect(session.phase).toBe(4);

    await tool.execute({}); // 4 → 5
    expect(session.phase).toBe(5);
  });

  it('cannot advance past phase 5', async () => {
    const session: PlanSession = {
      id: 'plan-max',
      title: 'Max Phase',
      filePath: '/tmp/test.md',
      phase: 5,
      createdAt: new Date(),
    };
    const tool = new PlanAdvanceTool({ planSessionRef: makePlanSessionRef(session) });

    const result = await tool.execute({});
    expect(result).toContain('Already at Phase 5');
    expect(session.phase).toBe(5);
  });

  it('returns error when not in plan mode', async () => {
    const tool = new PlanAdvanceTool({ planSessionRef: makePlanSessionRef() });

    const result = await tool.execute({});
    expect(result).toContain('Not currently in plan mode');
  });

  it('includes notes in response when provided', async () => {
    const session: PlanSession = {
      id: 'plan-notes',
      title: 'Notes Test',
      filePath: '/tmp/test.md',
      phase: 2,
      createdAt: new Date(),
    };
    const tool = new PlanAdvanceTool({ planSessionRef: makePlanSessionRef(session) });

    const result = await tool.execute({ notes: 'Drafted two approaches.' });
    expect(result).toContain('Drafted two approaches');
  });

  it('mentions plan_exit when reaching phase 5', async () => {
    const session: PlanSession = {
      id: 'plan-final',
      title: 'Final Phase',
      filePath: '/tmp/test.md',
      phase: 4,
      createdAt: new Date(),
    };
    const tool = new PlanAdvanceTool({ planSessionRef: makePlanSessionRef(session) });

    const result = await tool.execute({});
    expect(result).toContain('plan_exit');
    expect(result).toContain('final phase');
  });
});
