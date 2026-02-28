import { describe, it, expect } from 'vitest';
import {
  buildPlannerPrompt,
  buildPlanReviewPrompt,
  buildCodeReviewPrompt,
  buildImplementerPrompt,
  buildRefinementPrompt,
} from '../prompts.js';
import { createReflectionMemory, addReflection } from '../reflexion.js';
import type { SharedState } from '../types.js';

function makeState(overrides?: Partial<SharedState>): SharedState {
  return {
    triageResult: {
      complexity: 'moderate',
      obvious: false,
      risk: 'medium',
      rationale: 'Test rationale',
      strategy: 'full-pipeline',
    },
    reflections: createReflectionMemory(),
    stepResults: new Map(),
    reasoningTraces: new Map([
      ['planner', []],
      ['reviewer', []],
      ['implementer', []],
    ]),
    userTask: 'Add authentication to the API',
    ...overrides,
  };
}

describe('buildPlannerPrompt', () => {
  it('includes Reasoning Protocol', () => {
    const prompt = buildPlannerPrompt(makeState(), 1);
    expect(prompt).toContain('## Reasoning Protocol');
    expect(prompt).toContain('Thought');
    expect(prompt).toContain('Action');
    expect(prompt).toContain('Observation');
    expect(prompt).toContain('Summary');
  });

  it('includes user task', () => {
    const prompt = buildPlannerPrompt(makeState(), 1);
    expect(prompt).toContain('Add authentication to the API');
  });

  it('includes triage context', () => {
    const prompt = buildPlannerPrompt(makeState(), 1);
    expect(prompt).toContain('moderate');
    expect(prompt).toContain('medium');
  });

  it('does not include reflections on first iteration', () => {
    const prompt = buildPlannerPrompt(makeState(), 1);
    expect(prompt).not.toContain('Reflection Memory');
    expect(prompt).not.toContain('retry iteration');
  });

  it('includes reflections on retry iterations', () => {
    const state = makeState();
    addReflection(state.reflections, {
      agentRole: 'planner',
      iteration: 1,
      timestamp: Date.now(),
      successes: [],
      failures: ['Missed edge case'],
      lessons: ['Consider edge cases'],
    });

    const prompt = buildPlannerPrompt(state, 2);
    expect(prompt).toContain('retry iteration 2');
    expect(prompt).toContain('Reflection Memory');
    expect(prompt).toContain('Missed edge case');
  });
});

describe('buildPlanReviewPrompt', () => {
  it('includes plan context when plan is present', () => {
    const state = makeState({
      plan: {
        summary: 'Add JWT auth',
        steps: [
          {
            order: 1,
            description: 'Install JWT lib',
            files: ['package.json'],
            outcome: 'JWT available',
            dependencies: [],
          },
        ],
        newFiles: ['src/auth.ts'],
        modifiedFiles: ['src/server.ts'],
        acceptanceCriteria: ['JWT tokens validated'],
        signatures: ['validateToken()'],
      },
    });

    const prompt = buildPlanReviewPrompt(state);
    expect(prompt).toContain('Senior Design Reviewer');
    expect(prompt).toContain('Add JWT auth');
    expect(prompt).toContain('Install JWT lib');
    expect(prompt).toContain('JSON');
  });
});

describe('buildCodeReviewPrompt', () => {
  it('includes implementation summary', () => {
    const state = makeState({
      implementationSummary: 'Added JWT validation middleware',
    });

    const prompt = buildCodeReviewPrompt(state);
    expect(prompt).toContain('Senior Code Reviewer');
    expect(prompt).toContain('Added JWT validation middleware');
  });
});

describe('buildImplementerPrompt', () => {
  it('includes plan when available', () => {
    const state = makeState({
      plan: {
        summary: 'Add auth',
        steps: [
          {
            order: 1,
            description: 'Create middleware',
            files: ['src/auth.ts'],
            outcome: 'Auth works',
            dependencies: [],
          },
        ],
        newFiles: ['src/auth.ts'],
        modifiedFiles: [],
        acceptanceCriteria: ['Middleware validates tokens'],
        signatures: [],
      },
    });

    const prompt = buildImplementerPrompt(state, state.plan!.steps[0], 1);
    expect(prompt).toContain('Software Engineer');
    expect(prompt).toContain('Add auth');
    expect(prompt).toContain('Create middleware');
  });
});

describe('buildRefinementPrompt', () => {
  it('includes original plan and reviewer feedback', () => {
    const state = makeState({
      plan: {
        summary: 'Add auth',
        steps: [
          {
            order: 1,
            description: 'Create middleware',
            files: ['src/auth.ts'],
            outcome: 'Auth works',
            dependencies: [],
          },
          {
            order: 2,
            description: 'Add tests',
            files: ['src/auth.test.ts'],
            outcome: 'Tests pass',
            dependencies: [1],
          },
        ],
        newFiles: ['src/auth.ts'],
        modifiedFiles: [],
        acceptanceCriteria: ['Middleware validates tokens'],
        signatures: [],
      },
    });

    const reviewFeedback = {
      approved: false,
      requiresReplan: true,
      issues: [
        {
          severity: 'blocker' as const,
          description: 'Missing error handling in middleware',
          location: 'src/auth.ts:15',
          suggestion: 'Add try-catch around token validation',
        },
      ],
      suggestions: ['Consider adding rate limiting'],
      summary: 'Needs error handling',
    };

    const prompt = buildRefinementPrompt(state, reviewFeedback);
    expect(prompt).toContain('Refinement Mode');
    expect(prompt).toContain('Add auth');
    expect(prompt).toContain('Missing error handling in middleware');
    expect(prompt).toContain('src/auth.ts:15');
    expect(prompt).toContain('Add try-catch');
    expect(prompt).toContain('Consider adding rate limiting');
    expect(prompt).toContain('changedSteps');
    expect(prompt).toContain('removedStepOrders');
  });
});
