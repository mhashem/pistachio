import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ClaudeProvider } from '../claude.js';

// We need a proper class-based mock so `new Anthropic()` works
const mockCreate = vi.fn();
const mockStream = vi.fn();

vi.mock('@anthropic-ai/sdk', () => {
  return {
    default: class MockAnthropic {
      messages = { create: mockCreate, stream: mockStream };
      constructor(_opts: unknown) {}
    },
  };
});

vi.mock('../../core/logger.js', () => ({
  logger: { debug: vi.fn(), info: vi.fn(), error: vi.fn(), warn: vi.fn() },
}));

describe('ClaudeProvider', () => {
  let provider: ClaudeProvider;

  beforeEach(() => {
    vi.clearAllMocks();
    provider = new ClaudeProvider('test-key', 'claude-opus-4-6');
  });

  it('returns text content from blockingResponse', async () => {
    mockCreate.mockResolvedValue({
      content: [{ type: 'text', text: 'Hello from Claude' }],
      stop_reason: 'end_turn',
    });

    const result = await provider.blockingResponse([{ role: 'user', content: 'Hi' }]);
    expect(result.content).toBe('Hello from Claude');
    expect(result.toolCalls).toBeUndefined();
  });

  it('maps tool_use blocks to ToolCalls', async () => {
    mockCreate.mockResolvedValue({
      content: [
        { type: 'tool_use', id: 'tu_1', name: 'read_file', input: { path: 'src/index.ts' } },
      ],
      stop_reason: 'tool_use',
    });

    const result = await provider.blockingResponse([{ role: 'user', content: 'Read a file' }]);
    expect(result.content).toBeNull();
    expect(result.toolCalls).toHaveLength(1);
    expect(result.toolCalls![0]).toMatchObject({
      id: 'tu_1',
      name: 'read_file',
      arguments: { path: 'src/index.ts' },
    });
  });

  it('separates system message from history', async () => {
    mockCreate.mockResolvedValue({
      content: [{ type: 'text', text: 'ok' }],
      stop_reason: 'end_turn',
    });

    await provider.blockingResponse([
      { role: 'system', content: 'You are an agent' },
      { role: 'user', content: 'Hello' },
    ]);

    const call = mockCreate.mock.calls[0][0];
    expect(call.system).toBe('You are an agent');
    expect(call.messages).toHaveLength(1);
    expect(call.messages[0].role).toBe('user');
  });

  it('streams text chunks via streamResponse', async () => {
    async function* fakeStream() {
      yield { type: 'content_block_delta', delta: { type: 'text_delta', text: 'Hello ' } };
      yield { type: 'content_block_delta', delta: { type: 'text_delta', text: 'world' } };
      yield { type: 'message_stop' };
    }
    mockStream.mockReturnValue(fakeStream());

    const chunks: string[] = [];
    for await (const chunk of provider.streamResponse([{ role: 'user', content: 'Hi' }])) {
      chunks.push(chunk);
    }
    expect(chunks.join('')).toBe('Hello world');
  });

  it('maps tool messages to user role with tool_result content', async () => {
    mockCreate.mockResolvedValue({
      content: [{ type: 'text', text: 'done' }],
      stop_reason: 'end_turn',
    });

    await provider.blockingResponse([
      { role: 'user', content: 'run it' },
      { role: 'tool', content: 'result', name: 'run_shell_command', tool_call_id: 'tc_1' },
    ]);

    const call = mockCreate.mock.calls[0][0];
    const toolMsg = call.messages[1];
    expect(toolMsg.role).toBe('user');
    expect(toolMsg.content[0]).toMatchObject({
      type: 'tool_result',
      tool_use_id: 'tc_1',
      content: 'result',
    });
  });
});
