/**
 * Sprint 6 — Pipeline Scheduler tests.
 *
 * Covers:
 *   - Basic DAG execution with dependencies
 *   - Partial success reporting (P2.13)
 *   - Conditional/branching steps (P3.17)
 *   - Hierarchical sub-steps (P3.16)
 *   - Fail-fast vs continue-and-report modes
 *   - Skipped steps on dependency failure
 */
import { describe, expect, it, vi } from 'vitest';
import { PipelineScheduler } from '../scheduler.js';
import type { OrchestratorConfig, SharedState, PlanStep, VerifierVerdict } from '../types.js';
import type { LanguageModel, ToolSet } from 'ai';
import { createReflectionMemory } from '../reflexion.js';

vi.mock('../../logger.js', () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

function makeConfig(overrides?: Partial<OrchestratorConfig>): OrchestratorConfig {
  return {
    model: {} as LanguageModel,
    context: {},
    skills: [],
    tools: {} as ToolSet,
    ...overrides,
  };
}

function makeState(): SharedState {
  return {
    triageResult: {
      complexity: 'moderate',
      obvious: false,
      risk: 'medium',
      rationale: 'test',
      strategy: 'plan-implement-review',
    },
    reflections: createReflectionMemory(),
    stepResults: new Map(),
    reasoningTraces: new Map(),
    userTask: 'test task',
  };
}

function makeStep(order: number, deps: number[] = [], extras?: Partial<PlanStep>): PlanStep {
  return {
    order,
    description: `Step ${order}`,
    files: [`file${order}.ts`],
    outcome: `Step ${order} done`,
    dependencies: deps,
    ...extras,
  };
}

const passVerdict: VerifierVerdict = { passed: true, command: 'test', summary: 'OK' };
const failVerdict: VerifierVerdict = { passed: false, command: 'test', summary: 'Failed' };

describe('PipelineScheduler — basic execution', () => {
  it('executes single step successfully', async () => {
    const config = makeConfig();
    const state = makeState();
    const scheduler = new PipelineScheduler(config, state);

    const steps = [makeStep(1)];
    const result = await scheduler.execute(
      steps,
      async () => 'implemented',
      async () => passVerdict,
    );

    expect(result.success).toBe(true);
    expect(result.completedSteps).toBe(1);
    expect(result.totalSteps).toBe(1);
    expect(result.failedSteps).toHaveLength(0);
    expect(result.skippedSteps).toHaveLength(0);
  });

  it('respects dependencies — step 2 waits for step 1', async () => {
    const config = makeConfig();
    const state = makeState();
    const scheduler = new PipelineScheduler(config, state);

    const executionOrder: number[] = [];
    const steps = [makeStep(1), makeStep(2, [1])];

    const result = await scheduler.execute(
      steps,
      async (step) => {
        executionOrder.push(step.order);
        return `impl-${step.order}`;
      },
      async () => passVerdict,
    );

    expect(result.success).toBe(true);
    expect(executionOrder).toEqual([1, 2]);
  });

  it('executes independent steps in parallel', async () => {
    const config = makeConfig();
    const state = makeState();
    const scheduler = new PipelineScheduler(config, state);

    const startTimes: Record<number, number> = {};
    const steps = [makeStep(1), makeStep(2), makeStep(3, [1, 2])];

    await scheduler.execute(
      steps,
      async (step) => {
        startTimes[step.order] = Date.now();
        await new Promise((r) => setTimeout(r, 10));
        return `impl-${step.order}`;
      },
      async () => passVerdict,
    );

    // Steps 1 and 2 should start nearly simultaneously
    expect(Math.abs((startTimes[1] ?? 0) - (startTimes[2] ?? 0))).toBeLessThan(50);
    // Step 3 should start after both 1 and 2
    expect(startTimes[3]).toBeGreaterThan(startTimes[1]!);
  });
});

describe('PipelineScheduler — partial success (P2.13)', () => {
  it('reports partial success with summary', async () => {
    const config = makeConfig({ rollbackOnFailure: true }); // continue mode
    const state = makeState();
    const scheduler = new PipelineScheduler(config, state);

    let callCount = 0;
    const steps = [makeStep(1), makeStep(2), makeStep(3, [2])];

    const result = await scheduler.execute(
      steps,
      async () => 'implemented',
      async () => {
        callCount++;
        return callCount === 2 ? failVerdict : passVerdict;
      },
    );

    expect(result.success).toBe(false);
    expect(result.completedSteps).toBe(1); // step 1 passed
    expect(result.failedSteps).toContain(2); // step 2 failed
    expect(result.skippedSteps).toContain(3); // step 3 skipped (depends on 2)
    expect(result.summary).toContain('failed');
    expect(result.summary).toContain('skipped');
  });

  it('fail-fast mode stops on first failure', async () => {
    const config = makeConfig(); // no rollbackOnFailure = fail-fast
    const state = makeState();
    const scheduler = new PipelineScheduler(config, state);

    const executed: number[] = [];
    const steps = [makeStep(1), makeStep(2)]; // Independent steps

    const result = await scheduler.execute(
      steps,
      async (step) => {
        executed.push(step.order);
        return 'implemented';
      },
      async (step) => (step.order === 1 ? failVerdict : passVerdict),
    );

    expect(result.success).toBe(false);
    expect(result.failedSteps).toContain(1);
  });
});

describe('PipelineScheduler — conditional steps (P3.17)', () => {
  it('runs if-step-passed when condition step succeeded', async () => {
    const config = makeConfig({ rollbackOnFailure: true }); // continue mode
    const state = makeState();
    const scheduler = new PipelineScheduler(config, state);

    const executed: number[] = [];
    const steps = [
      makeStep(1),
      makeStep(2, [1], { condition: { type: 'if-step-passed', stepOrder: 1 } }),
    ];

    await scheduler.execute(
      steps,
      async (step) => {
        executed.push(step.order);
        return 'implemented';
      },
      async () => passVerdict,
    );

    expect(executed).toContain(2);
  });

  it('skips if-step-passed when condition step failed', async () => {
    const config = makeConfig({ rollbackOnFailure: true }); // continue mode
    const state = makeState();
    const scheduler = new PipelineScheduler(config, state);

    const executed: number[] = [];
    const steps = [
      makeStep(1),
      makeStep(2, [], { condition: { type: 'if-step-passed', stepOrder: 1 } }),
    ];

    await scheduler.execute(
      steps,
      async (step) => {
        executed.push(step.order);
        return 'implemented';
      },
      async () => failVerdict, // step 1 fails
    );

    // Step 2 should be skipped because step 1 failed (condition: if-step-passed)
    expect(executed).not.toContain(2);
  });

  it('runs if-step-failed when condition step failed', async () => {
    const config = makeConfig({ rollbackOnFailure: true }); // continue mode
    const state = makeState();
    const scheduler = new PipelineScheduler(config, state);

    const executed: number[] = [];
    const steps = [
      makeStep(1),
      makeStep(2, [], { condition: { type: 'if-step-failed', stepOrder: 1 } }),
    ];

    await scheduler.execute(
      steps,
      async (step) => {
        executed.push(step.order);
        return 'implemented';
      },
      async () => failVerdict, // step 1 fails
    );

    expect(executed).toContain(2); // Step 2 runs because step 1 failed
  });
});

describe('PipelineScheduler — hierarchical sub-steps (P3.16)', () => {
  it('flattens and executes sub-steps after parent', async () => {
    const config = makeConfig();
    const state = makeState();
    const scheduler = new PipelineScheduler(config, state);

    const executed: number[] = [];
    const steps: PlanStep[] = [
      makeStep(1, [], {
        subSteps: [makeStep(11), makeStep(12, [11])],
      }),
    ];

    const result = await scheduler.execute(
      steps,
      async (step) => {
        executed.push(step.order);
        return `impl-${step.order}`;
      },
      async () => passVerdict,
    );

    expect(result.success).toBe(true);
    // Parent (1) first, then sub-step 11, then sub-step 12
    expect(executed).toEqual([1, 11, 12]);
  });
});

describe('PipelineScheduler — SchedulerResult summary', () => {
  it('all steps pass → success summary', async () => {
    const config = makeConfig();
    const state = makeState();
    const scheduler = new PipelineScheduler(config, state);

    const result = await scheduler.execute(
      [makeStep(1)],
      async () => 'done',
      async () => passVerdict,
    );

    expect(result.summary).toContain('All 1 steps completed successfully');
  });
});
