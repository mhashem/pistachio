/**
 * ModifyPlanTool tests — Phase 3: Dynamic Plan Adaptation.
 *
 * Tests add_step, remove_step, modify_step actions, DAG validation
 * (circular dependency detection, orphan dependency rejection), and
 * error handling when no active orchestration is present.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock the logger to avoid file system side effects
vi.mock('../../core/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

import { ModifyPlanTool } from '../plan-modify.js';
import type {
  PlanStep,
  SharedState,
  StructuredPlan,
  TriageResult,
} from '../../core/orchestration/types.js';

// ── Helpers ───────────────────────────────────────────────────────────────────

function makeTriageResult(): TriageResult {
  return {
    complexity: 'moderate',
    obvious: false,
    risk: 'medium',
    rationale: 'test',
    strategy: 'plan-implement-review',
  };
}

function makePlan(steps: PlanStep[]): StructuredPlan {
  return {
    summary: 'Test plan',
    steps,
    newFiles: [],
    modifiedFiles: [],
    acceptanceCriteria: [],
    signatures: [],
  };
}

function makeSharedState(steps: PlanStep[]): SharedState {
  return {
    triageResult: makeTriageResult(),
    plan: makePlan(steps),
    stepResults: new Map(),
    reflections: { entries: [], maxEntries: 10 },
    reasoningTraces: new Map(),
    userTask: 'test task',
  };
}

function makeStep(order: number, deps: number[] = []): PlanStep {
  return {
    order,
    description: `Step ${order}`,
    files: [`file${order}.ts`],
    outcome: `Outcome for step ${order}`,
    dependencies: deps,
  };
}

// ── Tool metadata ─────────────────────────────────────────────────────────────

describe('ModifyPlanTool metadata', () => {
  it('has correct name and description', () => {
    const tool = new ModifyPlanTool({ current: null });
    expect(tool.name).toBe('modify_plan');
    expect(tool.description).toContain('Modify the active execution plan');
  });

  it('is not safe (requires HITL approval)', () => {
    const tool = new ModifyPlanTool({ current: null });
    expect(tool.isSafe).toBe(false);
  });

  it('has a confirmMessage function', () => {
    const tool = new ModifyPlanTool({ current: null });
    const msg = tool.confirmMessage!({
      action: 'add_step',
      step: { order: 5, description: 'Install deps' },
    });
    expect(msg).toContain('add_step');
    expect(msg).toContain('5');
    expect(msg).toContain('Install deps');
  });

  it('confirmMessage handles remove_step (no description)', () => {
    const tool = new ModifyPlanTool({ current: null });
    const msg = tool.confirmMessage!({
      action: 'remove_step',
      step: { order: 3 },
    });
    expect(msg).toContain('remove_step');
    expect(msg).toContain('3');
    expect(msg).toContain('(remove)');
  });

  it('defines required parameters: action and step', () => {
    const tool = new ModifyPlanTool({ current: null });
    expect(tool.parameters.required).toContain('action');
    expect(tool.parameters.required).toContain('step');
  });
});

// ── No active orchestration ───────────────────────────────────────────────────

describe('ModifyPlanTool — no active orchestration', () => {
  it('rejects when stateRef.current is null', async () => {
    const tool = new ModifyPlanTool({ current: null });
    const result = await tool.execute({
      action: 'add_step',
      step: { order: 1, description: 'Do something', outcome: 'Done' },
    });
    expect(result).toContain('Error');
    expect(result).toContain('No active plan');
  });

  it('rejects when state has no plan', async () => {
    const state = makeSharedState([]);
    state.plan = undefined;
    const tool = new ModifyPlanTool({ current: state });
    const result = await tool.execute({
      action: 'add_step',
      step: { order: 1, description: 'Do something', outcome: 'Done' },
    });
    expect(result).toContain('Error');
    expect(result).toContain('No active plan');
  });
});

// ── add_step ──────────────────────────────────────────────────────────────────

describe('ModifyPlanTool — add_step', () => {
  let stateRef: { current: SharedState | null };

  beforeEach(() => {
    stateRef = {
      current: makeSharedState([makeStep(1), makeStep(2, [1])]),
    };
  });

  it('adds a new step to the plan', async () => {
    const tool = new ModifyPlanTool(stateRef);
    const result = await tool.execute({
      action: 'add_step',
      step: {
        order: 3,
        description: 'Run tests',
        files: ['test.ts'],
        outcome: 'Tests pass',
        dependencies: [2],
      },
    });

    expect(result).toContain('Step 3 added');
    expect(result).toContain('Run tests');
    expect(stateRef.current!.plan!.steps).toHaveLength(3);

    const added = stateRef.current!.plan!.steps.find((s) => s.order === 3);
    expect(added).toBeDefined();
    expect(added!.description).toBe('Run tests');
    expect(added!.dependencies).toEqual([2]);
    expect(added!.files).toEqual(['test.ts']);
    expect(added!.outcome).toBe('Tests pass');
  });

  it('defaults files to empty array and dependencies to empty array', async () => {
    const tool = new ModifyPlanTool(stateRef);
    await tool.execute({
      action: 'add_step',
      step: {
        order: 4,
        description: 'Initialize config',
        outcome: 'Config ready',
      },
    });

    const added = stateRef.current!.plan!.steps.find((s) => s.order === 4);
    expect(added!.files).toEqual([]);
    expect(added!.dependencies).toEqual([]);
  });

  it('rejects when step order already exists', async () => {
    const tool = new ModifyPlanTool(stateRef);
    const result = await tool.execute({
      action: 'add_step',
      step: {
        order: 1, // Already exists
        description: 'Duplicate',
        outcome: 'Duplicate outcome',
      },
    });

    expect(result).toContain('Error');
    expect(result).toContain('already exists');
    // Plan should not have been modified
    expect(stateRef.current!.plan!.steps).toHaveLength(2);
  });

  it('rejects when description is missing', async () => {
    const tool = new ModifyPlanTool(stateRef);
    const result = await tool.execute({
      action: 'add_step',
      step: { order: 5, outcome: 'Something' } as any,
    });
    expect(result).toContain('Error');
    expect(result).toContain('description');
  });

  it('rejects when outcome is missing', async () => {
    const tool = new ModifyPlanTool(stateRef);
    const result = await tool.execute({
      action: 'add_step',
      step: { order: 5, description: 'Something' } as any,
    });
    expect(result).toContain('Error');
    expect(result).toContain('outcome');
  });

  it('rejects when dependency step does not exist', async () => {
    const tool = new ModifyPlanTool(stateRef);
    const result = await tool.execute({
      action: 'add_step',
      step: {
        order: 3,
        description: 'Depends on ghost',
        outcome: 'Ghost dep',
        dependencies: [99], // Step 99 doesn't exist
      },
    });
    expect(result).toContain('Error');
    expect(result).toContain('99');
    expect(result).toContain('does not exist');
  });

  it('rejects circular dependencies (self-referencing)', async () => {
    const tool = new ModifyPlanTool(stateRef);
    const result = await tool.execute({
      action: 'add_step',
      step: {
        order: 3,
        description: 'Self-dep',
        outcome: 'Circular',
        dependencies: [3], // Depends on itself
      },
    });
    expect(result).toContain('Error');
    // The step depends on itself, which is a cycle since step 3 depends on 3
    // But the validation first checks if dep exists — step 3 is not yet in the plan,
    // so it will fail with "does not exist" first.
    expect(result).toContain('does not exist');
  });

  it('rejects circular dependencies (transitive cycle)', async () => {
    // Build a plan: 1 -> 2 -> 3, then try to add step 3 depending on step 1
    // while step 1 depends on step 3 (cycle: 1 -> 3 -> 1)
    stateRef.current = makeSharedState([
      { order: 1, description: 'S1', files: [], outcome: 'O1', dependencies: [] },
      { order: 2, description: 'S2', files: [], outcome: 'O2', dependencies: [1] },
    ]);

    const tool = new ModifyPlanTool(stateRef);

    // First, add step 3 depending on step 2 — valid
    await tool.execute({
      action: 'add_step',
      step: { order: 3, description: 'S3', outcome: 'O3', dependencies: [2] },
    });
    expect(stateRef.current!.plan!.steps).toHaveLength(3);

    // Now modify step 1 to depend on step 3, creating cycle: 1 -> 3 -> 2 -> 1
    const result = await tool.execute({
      action: 'modify_step',
      step: { order: 1, dependencies: [3] },
    });
    expect(result).toContain('Error');
    expect(result).toContain('circular');
  });
});

// ── remove_step ───────────────────────────────────────────────────────────────

describe('ModifyPlanTool — remove_step', () => {
  let stateRef: { current: SharedState | null };

  beforeEach(() => {
    stateRef = {
      current: makeSharedState([makeStep(1), makeStep(2, [1]), makeStep(3, [2])]),
    };
  });

  it('removes a step with no dependents', async () => {
    const tool = new ModifyPlanTool(stateRef);
    const result = await tool.execute({
      action: 'remove_step',
      step: { order: 3 },
    });

    expect(result).toContain('Step 3 removed');
    expect(stateRef.current!.plan!.steps).toHaveLength(2);
    expect(stateRef.current!.plan!.steps.find((s) => s.order === 3)).toBeUndefined();
  });

  it('rejects removing a step that other steps depend on', async () => {
    const tool = new ModifyPlanTool(stateRef);
    // Step 2 is depended on by step 3
    const result = await tool.execute({
      action: 'remove_step',
      step: { order: 2 },
    });

    expect(result).toContain('Error');
    expect(result).toContain('Cannot remove step 2');
    expect(result).toContain('3');
    expect(result).toContain('depend on it');
    // Plan unchanged
    expect(stateRef.current!.plan!.steps).toHaveLength(3);
  });

  it('rejects removing a step that multiple steps depend on', async () => {
    // Add step 4 that also depends on step 1
    stateRef.current!.plan!.steps.push(makeStep(4, [1]));

    const tool = new ModifyPlanTool(stateRef);
    const result = await tool.execute({
      action: 'remove_step',
      step: { order: 1 },
    });

    expect(result).toContain('Error');
    expect(result).toContain('Cannot remove step 1');
    // Should mention both dependents
    expect(result).toContain('2');
    expect(result).toContain('4');
  });

  it('rejects removing a step that does not exist', async () => {
    const tool = new ModifyPlanTool(stateRef);
    const result = await tool.execute({
      action: 'remove_step',
      step: { order: 99 },
    });

    expect(result).toContain('Error');
    expect(result).toContain('not found');
  });

  it('can remove a step after its dependents are removed first', async () => {
    const tool = new ModifyPlanTool(stateRef);

    // Remove step 3 first (it depends on step 2)
    const r1 = await tool.execute({ action: 'remove_step', step: { order: 3 } });
    expect(r1).toContain('removed');

    // Now step 2 has no dependents, so we can remove it
    const r2 = await tool.execute({ action: 'remove_step', step: { order: 2 } });
    expect(r2).toContain('removed');

    expect(stateRef.current!.plan!.steps).toHaveLength(1);
    expect(stateRef.current!.plan!.steps[0].order).toBe(1);
  });
});

// ── modify_step ───────────────────────────────────────────────────────────────

describe('ModifyPlanTool — modify_step', () => {
  let stateRef: { current: SharedState | null };

  beforeEach(() => {
    stateRef = {
      current: makeSharedState([makeStep(1), makeStep(2, [1]), makeStep(3, [2])]),
    };
  });

  it('modifies description of an existing step', async () => {
    const tool = new ModifyPlanTool(stateRef);
    const result = await tool.execute({
      action: 'modify_step',
      step: { order: 2, description: 'Updated description' },
    });

    expect(result).toContain('Step 2 updated');
    const modified = stateRef.current!.plan!.steps.find((s) => s.order === 2);
    expect(modified!.description).toBe('Updated description');
    // Other fields should remain unchanged
    expect(modified!.dependencies).toEqual([1]);
  });

  it('modifies files of an existing step', async () => {
    const tool = new ModifyPlanTool(stateRef);
    await tool.execute({
      action: 'modify_step',
      step: { order: 1, files: ['new-file.ts', 'another.ts'] },
    });

    const modified = stateRef.current!.plan!.steps.find((s) => s.order === 1);
    expect(modified!.files).toEqual(['new-file.ts', 'another.ts']);
  });

  it('modifies outcome of an existing step', async () => {
    const tool = new ModifyPlanTool(stateRef);
    await tool.execute({
      action: 'modify_step',
      step: { order: 1, outcome: 'New outcome' },
    });

    const modified = stateRef.current!.plan!.steps.find((s) => s.order === 1);
    expect(modified!.outcome).toBe('New outcome');
  });

  it('modifies dependencies (valid new dependencies)', async () => {
    const tool = new ModifyPlanTool(stateRef);
    // Step 3 currently depends on [2]. Change to depend on [1] instead.
    const result = await tool.execute({
      action: 'modify_step',
      step: { order: 3, dependencies: [1] },
    });

    expect(result).toContain('updated');
    const modified = stateRef.current!.plan!.steps.find((s) => s.order === 3);
    expect(modified!.dependencies).toEqual([1]);
  });

  it('rejects when new dependency does not exist', async () => {
    const tool = new ModifyPlanTool(stateRef);
    const result = await tool.execute({
      action: 'modify_step',
      step: { order: 3, dependencies: [99] },
    });

    expect(result).toContain('Error');
    expect(result).toContain('99');
    expect(result).toContain('does not exist');
  });

  it('rejects when dependency change creates a cycle', async () => {
    const tool = new ModifyPlanTool(stateRef);
    // Step 1 has no deps. Make it depend on step 3, creating: 1 -> 3 -> 2 -> 1
    const result = await tool.execute({
      action: 'modify_step',
      step: { order: 1, dependencies: [3] },
    });

    expect(result).toContain('Error');
    expect(result).toContain('circular');
  });

  it('rejects modifying a step that does not exist', async () => {
    const tool = new ModifyPlanTool(stateRef);
    const result = await tool.execute({
      action: 'modify_step',
      step: { order: 42, description: 'Ghost step' },
    });

    expect(result).toContain('Error');
    expect(result).toContain('not found');
  });

  it('applies multiple field changes at once', async () => {
    const tool = new ModifyPlanTool(stateRef);
    await tool.execute({
      action: 'modify_step',
      step: {
        order: 2,
        description: 'New desc',
        files: ['a.ts', 'b.ts'],
        outcome: 'New outcome',
      },
    });

    const modified = stateRef.current!.plan!.steps.find((s) => s.order === 2);
    expect(modified!.description).toBe('New desc');
    expect(modified!.files).toEqual(['a.ts', 'b.ts']);
    expect(modified!.outcome).toBe('New outcome');
    // Dependencies unchanged since we didn't pass them
    expect(modified!.dependencies).toEqual([1]);
  });
});

// ── Unknown action ────────────────────────────────────────────────────────────

describe('ModifyPlanTool — unknown action', () => {
  it('returns an error for unknown actions', async () => {
    const stateRef = { current: makeSharedState([makeStep(1)]) };
    const tool = new ModifyPlanTool(stateRef);

    const result = await tool.execute({
      action: 'delete_all' as any,
      step: { order: 1 },
    });

    expect(result).toContain('Error');
    expect(result).toContain('Unknown action');
    expect(result).toContain('delete_all');
  });
});

// ── DAG validation edge cases ─────────────────────────────────────────────────

describe('ModifyPlanTool — DAG validation edge cases', () => {
  it('allows diamond dependencies (non-circular)', async () => {
    // DAG:  1 -> 3
    //       2 -> 3
    // This is NOT circular — step 3 has two independent parents.
    const stateRef = {
      current: makeSharedState([makeStep(1), makeStep(2)]),
    };
    const tool = new ModifyPlanTool(stateRef);

    const result = await tool.execute({
      action: 'add_step',
      step: {
        order: 3,
        description: 'Diamond child',
        outcome: 'Both parents done',
        dependencies: [1, 2],
      },
    });

    expect(result).toContain('Step 3 added');
    expect(stateRef.current!.plan!.steps).toHaveLength(3);
  });

  it('allows steps with no dependencies', async () => {
    const stateRef = {
      current: makeSharedState([makeStep(1)]),
    };
    const tool = new ModifyPlanTool(stateRef);

    const result = await tool.execute({
      action: 'add_step',
      step: {
        order: 2,
        description: 'Independent step',
        outcome: 'Done independently',
        dependencies: [],
      },
    });

    expect(result).toContain('Step 2 added');
  });

  it('allows linear chain without cycles', async () => {
    // Build 1 -> 2 -> 3 -> 4 — valid linear DAG
    const stateRef = {
      current: makeSharedState([makeStep(1)]),
    };
    const tool = new ModifyPlanTool(stateRef);

    await tool.execute({
      action: 'add_step',
      step: { order: 2, description: 'S2', outcome: 'O2', dependencies: [1] },
    });
    await tool.execute({
      action: 'add_step',
      step: { order: 3, description: 'S3', outcome: 'O3', dependencies: [2] },
    });
    const result = await tool.execute({
      action: 'add_step',
      step: { order: 4, description: 'S4', outcome: 'O4', dependencies: [3] },
    });

    expect(result).toContain('Step 4 added');
    expect(stateRef.current!.plan!.steps).toHaveLength(4);
  });
});
