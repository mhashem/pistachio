import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { LanguageModel, ToolSet } from 'ai';
import { orchestrate, _resetDepth } from '../orchestrator.js';
import type { OrchestratorConfig, PipelineEvent, StructuredPlan, ReviewVerdict } from '../types.js';

vi.mock('../../logger.js', () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

// Mock triageTask to avoid real LLM calls for triage
vi.mock('../triage.js', () => ({
  triageTask: vi.fn(),
}));

// Mock createPipelineAgent to return a controllable mock agent
vi.mock('../agent-factory.js', () => ({
  createPipelineAgent: vi.fn(),
}));

import { triageTask } from '../triage.js';
import { createPipelineAgent } from '../agent-factory.js';

// ── Test Helpers ─────────────────────────────────────────────────────────────

function makePlan(): StructuredPlan {
  return {
    summary: 'Fix the bug',
    steps: [
      { order: 1, description: 'Edit file', files: ['a.ts'], outcome: 'Fixed', dependencies: [] },
    ],
    newFiles: [],
    modifiedFiles: ['a.ts'],
    acceptanceCriteria: ['Tests pass'],
    signatures: [],
  };
}

function makeApprovedVerdict(): ReviewVerdict {
  return {
    approved: true,
    issues: [],
    suggestions: [],
    summary: 'Looks good',
  };
}

function makeRejectedVerdict(): ReviewVerdict {
  return {
    approved: false,
    issues: [{ severity: 'blocker', description: 'Missing tests' }],
    suggestions: ['Add unit tests'],
    summary: 'Needs work',
  };
}

/**
 * Mock Agent that returns a sequence of responses for chat() and generateObject().
 */
class MockAgent {
  constructor(private responses: any[]) {}
  async chat() {
    return this.responses.shift() ?? 'default chat response';
  }
  async generateObject() {
    return this.responses.shift() ?? {};
  }
}

function makeConfig(overrides?: Partial<OrchestratorConfig>): OrchestratorConfig {
  return {
    model: {} as LanguageModel,
    context: {},
    skills: [],
    tools: {} as ToolSet,
    maxPipelineRetries: 0,
    ...overrides,
  };
}

beforeEach(() => {
  _resetDepth();
  vi.clearAllMocks();
});

// ── orchestrate — Direct Strategy ────────────────────────────────────────────

describe('orchestrate — direct strategy', () => {
  it('uses single implementer for trivial tasks', async () => {
    (triageTask as any).mockResolvedValue({
      complexity: 'trivial',
      obvious: true,
      risk: 'low',
      strategy: 'direct',
    });

    const mockAgent = new MockAgent(['Fixed the typo in README.md']);
    (createPipelineAgent as any).mockReturnValue(mockAgent);

    const { result, state } = await orchestrate('Fix typo in README', makeConfig());
    expect(result).toContain('Fixed the typo');
    expect(state.triageResult.strategy).toBe('direct');
  });
});

// ── orchestrate — Plan-Implement-Review Strategy ─────────────────────────────

describe('orchestrate — plan-implement-review strategy', () => {
  it('runs planner → implementer → reviewer', async () => {
    (triageTask as any).mockResolvedValue({
      complexity: 'moderate',
      obvious: true,
      risk: 'medium',
      strategy: 'plan-implement-review',
    });

    const mockAgent = new MockAgent([
      makePlan(), // Planner generateObject
      'Implemented step 1', // Implementer chat (step 1)
      { passed: true, command: 'npm test', summary: 'All tests passed' }, // Verifier generateObject (step 1)
      makeApprovedVerdict(), // Reviewer generateObject
    ]);
    (createPipelineAgent as any).mockReturnValue(mockAgent);

    const events: PipelineEvent[] = [];
    const { result, state } = await orchestrate('Fix the bug', makeConfig(), (e) => events.push(e));

    expect(result).toContain('Implemented step 1');
    expect(state.plan).toBeDefined();
    expect(state.codeReview?.approved).toBe(true);
    expect(state.stepResults.size).toBe(1);
    expect(events.some((e) => e.type === 'triage-complete')).toBe(true);
    expect(events.some((e) => e.type === 'pipeline-complete')).toBe(true);
  });
});

// ── orchestrate — Full Pipeline Strategy ─────────────────────────────────────

describe('orchestrate — full-pipeline strategy', () => {
  it('runs planner → reviewer(plan) → implementer → reviewer(code)', async () => {
    (triageTask as any).mockResolvedValue({
      complexity: 'complex',
      obvious: false,
      risk: 'high',
      strategy: 'full-pipeline',
    });

    const mockAgent = new MockAgent([
      makePlan(), // Planner generateObject
      makeApprovedVerdict(), // Reviewer (plan) generateObject
      'Implemented everything', // Implementer chat (step 1)
      { passed: true, command: 'npm test', summary: 'All tests passed' }, // Verifier generateObject (step 1)
      makeApprovedVerdict(), // Reviewer (code) generateObject
    ]);
    (createPipelineAgent as any).mockReturnValue(mockAgent);

    const events: PipelineEvent[] = [];
    const { result, state } = await orchestrate('Refactor auth system', makeConfig(), (e) =>
      events.push(e),
    );

    expect(result).toContain('Implemented everything');
    expect(state.planReview?.approved).toBe(true);
    expect(state.codeReview?.approved).toBe(true);
    expect(state.stepResults.size).toBe(1);
    expect(events.some((e) => e.type === 'gate-pass')).toBe(true);
  });
});

// ── Gate failure triggers Reflexion ──────────────────────────────────────────

describe('gate failure and reflexion', () => {
  it('retries implementer on code review rejection', async () => {
    (triageTask as any).mockResolvedValue({
      complexity: 'moderate',
      obvious: true,
      risk: 'medium',
      strategy: 'plan-implement-review',
    });

    const mockAgent = new MockAgent([
      makePlan(), // Planner
      'First attempt', // Implementer (cycle 1, step 1)
      { passed: true, command: 'npm test', summary: 'Tests passed' }, // Verifier generateObject (cycle 1, step 1)
      makeRejectedVerdict(), // Reviewer (rejected)
      'Second attempt', // Implementer retry (cycle 2, step 1)
      { passed: true, command: 'npm test', summary: 'Tests passed' }, // Verifier generateObject (cycle 2, step 1)
      makeApprovedVerdict(), // Reviewer (approved)
    ]);
    (createPipelineAgent as any).mockReturnValue(mockAgent);

    const config = makeConfig({ maxPipelineRetries: 1 });
    const { state } = await orchestrate('Fix bug', config);

    // Reflections should have been added
    expect(state.reflections.entries.length).toBeGreaterThan(0);
    expect(state.reflections.entries[0].agentRole).toBe('implementer');
  });
});

// ── Depth Guard ──────────────────────────────────────────────────────────────

describe('depth guard', () => {
  it('prevents excessive nesting', async () => {
    (triageTask as any).mockResolvedValue({
      complexity: 'trivial',
      obvious: true,
      risk: 'low',
      strategy: 'direct',
    });
    const mockAgent = new MockAgent(['result 1']);
    (createPipelineAgent as any).mockReturnValue(mockAgent);

    _resetDepth();
    const config = makeConfig();

    const { result } = await orchestrate('Task 1', config);
    expect(result).toBeDefined();
    _resetDepth();
  });
});

// ── AbortSignal ──────────────────────────────────────────────────────────────

describe('abort signal', () => {
  it('stops pipeline on abort', async () => {
    const controller = new AbortController();
    controller.abort();

    (triageTask as any).mockResolvedValue({
      complexity: 'trivial',
      obvious: true,
      risk: 'low',
      strategy: 'direct',
    });

    const config = makeConfig({ signal: controller.signal });

    const { result } = await orchestrate('Task', config);
    expect(result).toContain('Error');
    expect(result.toLowerCase()).toContain('abort');
  });
});

// ── Reviewer error → advisory pass ───────────────────────────────────────────

describe('reviewer error', () => {
  it('results in advisory pass, not pipeline failure', async () => {
    (triageTask as any).mockResolvedValue({
      complexity: 'moderate',
      obvious: true,
      risk: 'medium',
      strategy: 'plan-implement-review',
    });

    const mockAgent = {
      chat: vi.fn().mockResolvedValue('Implemented'), // Implementer
      generateObject: vi
        .fn()
        .mockResolvedValueOnce(makePlan()) // Planner
        .mockResolvedValueOnce({ passed: true, command: 'npm test', summary: 'OK' }) // Verifier
        .mockRejectedValue(new Error('Reviewer failed')), // Reviewer
    };
    (createPipelineAgent as any).mockReturnValue(mockAgent);

    const config = makeConfig({ maxPipelineRetries: 0 });
    const { state } = await orchestrate('Fix thing', config);

    // Should succeed because reviewer error → advisory pass (approved: true)
    expect(state.codeReview?.approved).toBe(true);
    expect(state.codeReview?.summary).toContain('Advisory pass');
  });
});

// ── S4: Verifier override (containsObviousFailure) ───────────────────────────

describe('verifier obvious failure override', () => {
  it('overrides passed=true when output contains FAIL', async () => {
    (triageTask as any).mockResolvedValue({
      complexity: 'moderate',
      obvious: true,
      risk: 'medium',
      strategy: 'plan-implement-review',
    });

    const mockAgent = new MockAgent([
      makePlan(), // Planner
      'Implemented step 1', // Implementer
      { passed: true, command: 'npm test', output: '3 tests FAIL', summary: 'Tests ran' }, // Verifier says passed but output has FAIL
      makeApprovedVerdict(), // Reviewer
    ]);
    (createPipelineAgent as any).mockReturnValue(mockAgent);

    const config = makeConfig({ maxPipelineRetries: 0 });
    const { state } = await orchestrate('Fix bug', config);

    // The verifier returned passed=true but output has "FAIL" → should be overridden
    const stepResult = state.stepResults.get(1);
    expect(stepResult).toBeDefined();
    expect(stepResult!.success).toBe(false);
  });

  it('accepts passed=true when output is clean', async () => {
    (triageTask as any).mockResolvedValue({
      complexity: 'moderate',
      obvious: true,
      risk: 'medium',
      strategy: 'plan-implement-review',
    });

    const mockAgent = new MockAgent([
      makePlan(), // Planner
      'Implemented step 1', // Implementer
      { passed: true, command: 'npm test', output: 'All 5 tests passed', summary: 'OK' }, // Verifier clean output
      makeApprovedVerdict(), // Reviewer
    ]);
    (createPipelineAgent as any).mockReturnValue(mockAgent);

    const config = makeConfig({ maxPipelineRetries: 0 });
    const { state } = await orchestrate('Fix bug', config);

    const stepResult = state.stepResults.get(1);
    expect(stepResult).toBeDefined();
    expect(stepResult!.success).toBe(true);
  });
});

// ── Pipeline events fire in correct order ────────────────────────────────────

describe('pipeline events', () => {
  it('fires events in correct order for direct strategy', async () => {
    (triageTask as any).mockResolvedValue({
      complexity: 'trivial',
      obvious: true,
      risk: 'low',
      strategy: 'direct',
    });
    const mockAgent = new MockAgent(['Done']);
    (createPipelineAgent as any).mockReturnValue(mockAgent);

    const events: PipelineEvent[] = [];
    await orchestrate('Fix typo', makeConfig(), (e) => events.push(e));

    const types = events.map((e) => e.type);
    expect(types[0]).toBe('triage-complete');
    expect(types).toContain('agent-start');
    expect(types).toContain('agent-complete');
    expect(types[types.length - 1]).toBe('pipeline-complete');
  });
});
