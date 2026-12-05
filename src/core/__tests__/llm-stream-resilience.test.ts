/**
 * Sprint 25 — LLM Resilience tests.
 *
 * Covers:
 *   - makeRepairFn: case normalization + 'invalid' handler routing
 *   - hasToolCalls: message inspection
 *   - isLiteLLMProxy: env var + provider ID detection
 *   - LLMStream.generate: failures are not retried as a whole turn + LiteLLM _noop injection
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LanguageModel, ToolSet } from 'ai';
import { jsonSchema, tool } from 'ai';
import { MockLanguageModelV3 } from 'ai/test';
import { hasToolCalls, isLiteLLMProxy, makeRepairFn, LLMStream } from '../llm-stream.js';

vi.mock('../logger.js', () => ({
  logger: {
    debug: vi.fn(),
    info: vi.fn(),
    error: vi.fn(),
    warn: vi.fn(),
  },
}));


// ── Shared base input ─────────────────────────────────────────────────────────

const baseInput = {
  system: 'You are a test agent.',
  messages: [{ role: 'user' as const, content: 'Hello' }],
  tools: {} as any,
  turn: 1,
};

// ── makeRepairFn ──────────────────────────────────────────────────────────────

describe('makeRepairFn', () => {
  function makeTool(name: string) {
    return tool({
      description: `tool ${name}`,
      inputSchema: jsonSchema({ type: 'object', properties: {}, required: [] }) as any,
      execute: async () => 'ok',
    });
  }

  it('normalizes UPPER_CASE tool name to lower_case when match exists', async () => {
    // Strategy 1: toolCall.toolName.toLowerCase() must equal the registered key.
    // e.g. 'READ_FILE'.toLowerCase() === 'read_file'
    const tools: ToolSet = { read_file: makeTool('read_file') as any };
    const repair = makeRepairFn(tools);

    const result = await repair({
      toolCall: { toolCallId: 'c1', toolName: 'READ_FILE', args: '{}' },
      error: { message: 'No such tool' },
      tools,
    });

    expect(result).not.toBeNull();
    expect(result.toolName).toBe('read_file');
    expect(result.toolCallId).toBe('c1');
  });

  it('does not remap when lowercase name is already exact', async () => {
    const tools: ToolSet = { read_file: makeTool('read_file') as any };
    const repair = makeRepairFn(tools);

    // 'read_file' lowercased is still 'read_file' — no case mismatch
    const result = await repair({
      toolCall: { toolCallId: 'c2', toolName: 'read_file', args: '{}' },
      error: { message: 'Invalid arguments' },
      tools,
    });

    // Should fall through to 'invalid' (since lowercase === original, Strategy 1 skipped)
    // If 'invalid' is in tools it routes there; if not, returns null.
    // Since tools here has no 'invalid', result is null.
    expect(result).toBeNull();
  });

  it('routes to invalid handler when tool genuinely does not exist', async () => {
    const invalidTool = makeTool('invalid');
    const tools: ToolSet = {
      read_file: makeTool('read_file') as any,
      invalid: invalidTool as any,
    };
    const repair = makeRepairFn(tools);

    const result = await repair({
      toolCall: { toolCallId: 'c3', toolName: 'ghost_tool', args: '{}' },
      error: { message: 'No such tool: ghost_tool' },
      tools,
    });

    expect(result).not.toBeNull();
    expect(result.toolName).toBe('invalid');
    // args must be JSON-parseable with { tool, error } fields
    const parsed = JSON.parse(result.args);
    expect(parsed.tool).toBe('ghost_tool');
    expect(parsed.error).toBe('No such tool: ghost_tool');
  });

  it('returns null when invalid handler not registered and no case match', async () => {
    const tools: ToolSet = { read_file: makeTool('read_file') as any };
    const repair = makeRepairFn(tools);

    const result = await repair({
      toolCall: { toolCallId: 'c4', toolName: 'ghost_tool', args: '{}' },
      error: { message: 'No such tool' },
      tools,
    });

    expect(result).toBeNull();
  });
});

// ── hasToolCalls ──────────────────────────────────────────────────────────────

describe('hasToolCalls', () => {
  it('returns false for plain user messages', () => {
    const messages = [{ role: 'user' as const, content: 'hello' }];
    expect(hasToolCalls(messages)).toBe(false);
  });

  it('returns true when a message contains a tool-call part', () => {
    const messages: any[] = [
      {
        role: 'assistant',
        content: [{ type: 'tool-call', toolCallId: 'x', toolName: 'read_file', args: '{}' }],
      },
    ];
    expect(hasToolCalls(messages)).toBe(true);
  });

  it('returns true when a message contains a tool-result part', () => {
    const messages: any[] = [
      {
        role: 'tool',
        content: [{ type: 'tool-result', toolCallId: 'x', toolName: 'read_file', result: 'data' }],
      },
    ];
    expect(hasToolCalls(messages)).toBe(true);
  });

  it('returns false for text-only assistant content array', () => {
    const messages: any[] = [
      {
        role: 'assistant',
        content: [{ type: 'text', text: 'hello' }],
      },
    ];
    expect(hasToolCalls(messages)).toBe(false);
  });
});

// ── isLiteLLMProxy ────────────────────────────────────────────────────────────

describe('isLiteLLMProxy', () => {
  afterEach(() => {
    delete process.env.LITELLM_PROXY;
  });

  it('returns true when providerId is "litellm"', () => {
    expect(isLiteLLMProxy('litellm')).toBe(true);
  });

  it('returns true when LITELLM_PROXY env var is "1"', () => {
    process.env.LITELLM_PROXY = '1';
    expect(isLiteLLMProxy('openai')).toBe(true);
  });

  it('returns false for normal providers', () => {
    expect(isLiteLLMProxy('anthropic')).toBe(false);
    expect(isLiteLLMProxy('openai')).toBe(false);
    expect(isLiteLLMProxy('unknown')).toBe(false);
  });
});

// ── LLMStream.generate failure handling ───────────────────────────────────────

// (No replay of earlier steps on failure: covered in agent.test.ts, where the loop lives.)
describe('LLMStream.generate — failures', () => {
  it('throws on non-retryable error without retrying', async () => {
    let callCount = 0;
    const model = new MockLanguageModelV3({
      doGenerate: async () => {
        callCount++;
        throw { status: 401 };
      },
    }) as LanguageModel;

    await expect(LLMStream.generate({ ...baseInput, model })).rejects.toMatchObject({
      status: 401,
    });
    expect(callCount).toBe(1);
  });
});

// ── LiteLLM _noop injection ───────────────────────────────────────────────────

describe('LLMStream.generate — LiteLLM _noop injection', () => {
  afterEach(() => {
    delete process.env.LITELLM_PROXY;
  });

  it('succeeds normally without _noop when no proxy env and no tool history', async () => {
    const model = new MockLanguageModelV3({
      doGenerate: async () =>
        ({
          content: [{ type: 'text', text: 'hello' }],
          finishReason: { unified: 'stop', raw: undefined },
          usage: { inputTokens: 10, outputTokens: 5 },
          warnings: [],
        }) as any,
    }) as LanguageModel;

    const result = await LLMStream.generate({ ...baseInput, model, tools: {} });
    expect(result.text).toBe('hello');
  });

  it('does not inject _noop when proxy set but tools are non-empty', async () => {
    process.env.LITELLM_PROXY = '1';

    const model = new MockLanguageModelV3({
      doGenerate: async () =>
        ({
          content: [{ type: 'text', text: 'done' }],
          finishReason: { unified: 'stop', raw: undefined },
          usage: { inputTokens: 10, outputTokens: 5 },
          warnings: [],
        }) as any,
    }) as LanguageModel;

    const existingTool = tool({
      description: 'existing',
      inputSchema: jsonSchema({ type: 'object', properties: {}, required: [] }) as any,
      execute: async () => 'result',
    });

    // Proxy detected + tools non-empty → no _noop injection, should succeed normally.
    const result = await LLMStream.generate({
      ...baseInput,
      model,
      tools: { existing_tool: existingTool as any },
    });
    expect(result.text).toBe('done');
  });
});
