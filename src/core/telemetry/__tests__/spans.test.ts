import { describe, it, expect, vi } from 'vitest';

// Mock logger to avoid side effects
vi.mock('../../logger.js', () => ({
  logger: {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
}));

import { traceAgentTurn, traceLLMCall, traceToolExecution, tracePipelineStage } from '../spans.js';

/**
 * Since @opentelemetry packages are not installed, the tracer is null.
 * All span wrappers should act as no-op passthroughs — calling the
 * provided function directly and returning its result.
 */

describe('spans (no-op passthroughs)', () => {
  describe('traceAgentTurn', () => {
    it('calls the provided function and returns result', async () => {
      const fn = vi.fn().mockResolvedValue('turn-result');
      const result = await traceAgentTurn('implementer', 1, fn);
      expect(fn).toHaveBeenCalledOnce();
      expect(result).toBe('turn-result');
    });

    it('propagates errors from fn', async () => {
      const error = new Error('turn failed');
      await expect(
        traceAgentTurn('implementer', 1, async () => {
          throw error;
        }),
      ).rejects.toThrow('turn failed');
    });
  });

  describe('traceLLMCall', () => {
    it('calls the provided function and returns result', async () => {
      const fn = vi.fn().mockResolvedValue({ text: 'hello', tokens: 10 });
      const result = await traceLLMCall('openai', 'gpt-4o', 1, fn);
      expect(fn).toHaveBeenCalledOnce();
      expect(result).toEqual({ text: 'hello', tokens: 10 });
    });

    it('propagates errors from fn', async () => {
      await expect(
        traceLLMCall('openai', 'gpt-4o', 1, async () => {
          throw new Error('llm failed');
        }),
      ).rejects.toThrow('llm failed');
    });
  });

  describe('traceToolExecution', () => {
    it('calls the provided function and returns result', async () => {
      const fn = vi.fn().mockResolvedValue('tool-output');
      const result = await traceToolExecution('read_file', true, fn);
      expect(fn).toHaveBeenCalledOnce();
      expect(result).toBe('tool-output');
    });

    it('propagates errors from fn', async () => {
      await expect(
        traceToolExecution('run_shell_command', false, async () => {
          throw new Error('tool failed');
        }),
      ).rejects.toThrow('tool failed');
    });
  });

  describe('tracePipelineStage', () => {
    it('calls the provided function and returns result', async () => {
      const fn = vi.fn().mockResolvedValue({ plan: 'step1' });
      const result = await tracePipelineStage('planner', 'planner', fn);
      expect(fn).toHaveBeenCalledOnce();
      expect(result).toEqual({ plan: 'step1' });
    });

    it('propagates errors from fn', async () => {
      await expect(
        tracePipelineStage('reviewer', 'reviewer', async () => {
          throw new Error('review failed');
        }),
      ).rejects.toThrow('review failed');
    });
  });

  describe('generic behavior', () => {
    it('all span wrappers handle async functions that resolve with undefined', async () => {
      const result1 = await traceAgentTurn('assistant', 0, async () => undefined);
      const result2 = await traceLLMCall('anthropic', 'claude-3-opus', 0, async () => undefined);
      const result3 = await traceToolExecution('list_directory', true, async () => undefined);
      const result4 = await tracePipelineStage('verifier', 'verifier', async () => undefined);

      expect(result1).toBeUndefined();
      expect(result2).toBeUndefined();
      expect(result3).toBeUndefined();
      expect(result4).toBeUndefined();
    });
  });
});
