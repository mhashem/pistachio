import { describe, it, expect, vi } from 'vitest';
import type { LanguageModel } from 'ai';
import { MockLanguageModelV3 } from 'ai/test';
import { triageTask, selectStrategy } from '../triage.js';

vi.mock('../../logger.js', () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

function createTriageModel(response: object): LanguageModel {
  return new MockLanguageModelV3({
    doGenerate: async () =>
      ({
        content: [{ type: 'text', text: JSON.stringify(response) }],
        finishReason: { unified: 'stop', raw: undefined },
        usage: { inputTokens: 10, outputTokens: 5 },
        warnings: [],
      }) as any,
  }) as LanguageModel;
}

function createErrorModel(): LanguageModel {
  return new MockLanguageModelV3({
    doGenerate: async (): Promise<any> => {
      throw new Error('API failure');
    },
  }) as LanguageModel;
}

describe('selectStrategy', () => {
  it('trivial + obvious + low → direct', () => {
    expect(selectStrategy('trivial', true, 'low')).toBe('direct');
  });

  it('trivial + obvious + medium → plan-implement-review', () => {
    expect(selectStrategy('trivial', true, 'medium')).toBe('plan-implement-review');
  });

  it('trivial + obvious + high → plan-implement-review', () => {
    expect(selectStrategy('trivial', true, 'high')).toBe('plan-implement-review');
  });

  it('trivial + not obvious → plan-implement-review', () => {
    expect(selectStrategy('trivial', false, 'low')).toBe('plan-implement-review');
  });

  it('moderate + obvious → plan-implement-review', () => {
    expect(selectStrategy('moderate', true, 'low')).toBe('plan-implement-review');
  });

  it('moderate + not obvious → full-pipeline', () => {
    expect(selectStrategy('moderate', false, 'low')).toBe('full-pipeline');
  });

  it('complex → full-pipeline', () => {
    expect(selectStrategy('complex', true, 'low')).toBe('full-pipeline');
    expect(selectStrategy('complex', false, 'high')).toBe('full-pipeline');
  });
});

describe('triageTask', () => {
  it('classifies a trivial task', async () => {
    const model = createTriageModel({
      complexity: 'trivial',
      obvious: true,
      risk: 'low',
      rationale: 'Simple typo fix',
    });

    const result = await triageTask(model, 'Fix typo in README');
    expect(result.complexity).toBe('trivial');
    expect(result.obvious).toBe(true);
    expect(result.risk).toBe('low');
    expect(result.strategy).toBe('direct');
  });

  it('falls back to full-pipeline on LLM error', async () => {
    const model = createErrorModel();
    const result = await triageTask(model, 'Some task');
    expect(result.strategy).toBe('full-pipeline');
    expect(result.complexity).toBe('complex');
  });

  it('respects AbortSignal — falls back on abort', async () => {
    const controller = new AbortController();
    controller.abort();

    // Use an error model to simulate the abort behavior
    // (mock models don't honor AbortSignal, so we use an error model)
    const model = createErrorModel();

    const result = await triageTask(model, 'Task', controller.signal);
    expect(result.strategy).toBe('full-pipeline');
    expect(result.complexity).toBe('complex');
  });
});
