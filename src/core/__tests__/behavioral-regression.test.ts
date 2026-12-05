/**
 * Behavioral regression tests — edge cases, error recovery, and regression guards.
 *
 * Guards against regressions in retry behavior, streaming edge cases, tool profile blocking,
 * and snapshot handling.
 */
import { describe, expect, it, vi } from 'vitest';
import type { LanguageModel } from 'ai';
import { MockLanguageModelV3, simulateReadableStream } from 'ai/test';
import { AgentCoreV2 } from '../agent.js';
import { makeRepairFn } from '../llm-stream.js';
import { isToolAllowed, EXPLORE_PROFILE } from '../agent-profiles.js';

vi.mock('../logger.js', () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

vi.mock('../session.js', () => ({
  session: {
    recordUsage: vi.fn(),
    checkBudget: vi.fn(),
    getLastCallCost: vi.fn().mockReturnValue(0),
    estimateCost: vi.fn().mockReturnValue(0),
    lastInputTokens: 0,
    lastOutputTokens: 0,
  },
}));

vi.mock('../model-registry.js', () => ({
  getModelCapabilities: vi.fn().mockReturnValue({
    contextWindow: 128_000,
    maxOutputTokens: 4096,
    inputPrice: 0,
    outputPrice: 0,
  }),
  selectCompactionModel: vi.fn(),
  providerKey: (provider: string) => provider,
  isOllamaCloudModel: () => false,
}));

vi.mock('../telemetry/spans.js', () => ({
  traceAgentTurn: vi.fn((_name: string, _turn: number, fn: () => any) => fn()),
  traceLLMCall: vi.fn((_method: string, _turn: number, fn: () => any) => fn()),
}));

// ── Helpers ──────────────────────────────────────────────────────────────────

function createTextModel(responses: string[]): LanguageModel {
  let callIndex = 0;
  return new MockLanguageModelV3({
    doGenerate: async () => {
      const text = responses[callIndex++] || 'default response';
      return {
        content: [{ type: 'text', text }],
        finishReason: { unified: 'stop', raw: undefined },
        usage: { inputTokens: 10, outputTokens: 5 },
        warnings: [],
      } as any;
    },
    doStream: async () => {
      const text = responses[callIndex++] || 'default response';
      return {
        stream: simulateReadableStream({
          chunks: [
            { type: 'text-start' as const, id: 't' },
            { type: 'text-delta' as const, id: 't', delta: text },
            { type: 'text-end' as const, id: 't' },
            {
              type: 'finish' as const,
              finishReason: { unified: 'stop' as const, raw: undefined },
              usage: { inputTokens: 10, outputTokens: 5 },
            },
          ] as any[],
          chunkDelayInMs: 5,
        }),
        warnings: [],
      } as any;
    },
  }) as LanguageModel;
}

// ── Empty Content Fallback ──────────────────────────────────────────────────

describe('Empty content fallback', () => {
  it('returns fallback message when model produces empty content array', async () => {
    const model = new MockLanguageModelV3({
      doGenerate: async () =>
        ({
          content: [],
          finishReason: { unified: 'stop', raw: undefined },
          usage: { inputTokens: 5, outputTokens: 0 },
          warnings: [],
        }) as any,
    }) as LanguageModel;

    const agent = new AgentCoreV2(model, { name: 'Test' }, [], {});
    const response = await agent.chat('Empty trigger');
    expect(response).toBe("I'm not sure how to respond to that.");
  });
});

// ── Streaming Edge Cases ────────────────────────────────────────────────────

describe('Streaming edge cases', () => {
  it('streaming empty chunks still yields complete response', async () => {
    const model = createTextModel(['']);
    const agent = new AgentCoreV2(model, { name: 'Test' }, [], {});

    let collected = '';
    for await (const chunk of agent.streamChat('Hello')) {
      collected += chunk;
    }
    // May be empty string; the point is it doesn't throw
    expect(typeof collected).toBe('string');
  });

  it('streaming with content yields full text', async () => {
    const model = createTextModel(['Streamed response']);
    const agent = new AgentCoreV2(model, { name: 'Test' }, [], {});

    let collected = '';
    for await (const chunk of agent.streamChat('Test')) {
      collected += chunk;
    }
    expect(collected).toBe('Streamed response');
  });
});

// ── Profile Tool Blocking ───────────────────────────────────────────────────

describe('Profile tool blocking', () => {
  it('EXPLORE_PROFILE blocks write_file', () => {
    expect(isToolAllowed(EXPLORE_PROFILE, 'write_file')).toBe(false);
  });

  it('EXPLORE_PROFILE blocks edit_file', () => {
    expect(isToolAllowed(EXPLORE_PROFILE, 'edit_file')).toBe(false);
  });

  it('EXPLORE_PROFILE blocks run_shell_command', () => {
    expect(isToolAllowed(EXPLORE_PROFILE, 'run_shell_command')).toBe(false);
  });

  it('EXPLORE_PROFILE allows read_file', () => {
    expect(isToolAllowed(EXPLORE_PROFILE, 'read_file')).toBe(true);
  });

  it('EXPLORE_PROFILE allows search_files', () => {
    expect(isToolAllowed(EXPLORE_PROFILE, 'search_files')).toBe(true);
  });

  it('EXPLORE_PROFILE allows list_directory', () => {
    expect(isToolAllowed(EXPLORE_PROFILE, 'list_directory')).toBe(true);
  });
});

// ── makeRepairFn Recovery ───────────────────────────────────────────────────

describe('makeRepairFn recovery', () => {
  it('normalizes UPPER_CASE tool name', async () => {
    const { tool } = await import('ai');
    const { jsonSchema } = await import('ai');

    const tools = {
      read_file: tool({
        description: 'read',
        inputSchema: jsonSchema({ type: 'object', properties: {}, required: [] }) as any,
        execute: async () => 'ok',
      }) as any,
    };

    const repair = makeRepairFn(tools);
    const result = await repair({
      toolCall: { toolCallId: 'c1', toolName: 'READ_FILE', args: '{}' },
      error: { message: 'No such tool' },
      tools,
    });

    expect(result).not.toBeNull();
    expect(result.toolName).toBe('read_file');
  });

  it('returns null when tool does not exist and no invalid handler', async () => {
    const { tool } = await import('ai');
    const { jsonSchema } = await import('ai');

    const tools = {
      read_file: tool({
        description: 'read',
        inputSchema: jsonSchema({ type: 'object', properties: {}, required: [] }) as any,
        execute: async () => 'ok',
      }) as any,
    };

    const repair = makeRepairFn(tools);
    const result = await repair({
      toolCall: { toolCallId: 'c1', toolName: 'ghost_tool', args: '{}' },
      error: { message: 'No such tool' },
      tools,
    });

    expect(result).toBeNull();
  });
});

// ── injectSyntheticContext ──────────────────────────────────────────────────

describe('injectSyntheticContext', () => {
  it('adds a user message to history', async () => {
    const model = createTextModel(['Response']);
    const agent = new AgentCoreV2(model, { name: 'Test' }, [], {});

    await agent.chat('Initial message');
    agent.injectSyntheticContext('SYSTEM NOTICE: You are stuck.');

    const messages = agent.getMessages();
    const syntheticMsg = messages.find((m) => m.content.includes('SYSTEM NOTICE'));
    expect(syntheticMsg).toBeDefined();
    expect(syntheticMsg!.role).toBe('user');
  });
});
