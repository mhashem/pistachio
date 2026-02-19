import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AgentCore } from '../agent.js';
import { LLMProvider } from '../../types/provider.js';
import { Tool } from '../../types/tools.js';

class MockProvider implements LLMProvider {
  name = 'MockProvider';
  blockingResponse = vi.fn();
  streamResponse = vi.fn();
}

class MockTool implements Tool {
  name = 'test_tool';
  description = 'A test tool';
  isSafe = true;
  parameters = { type: 'object', properties: {} };
  execute = vi.fn();
}

describe('AgentCore', () => {
  let provider: MockProvider;
  let agent: AgentCore;
  let tool: MockTool;

  beforeEach(() => {
    provider = new MockProvider();
    tool = new MockTool();
    agent = new AgentCore(provider, { name: 'Test Project' }, [], undefined);
    agent.registerTool(tool);
  });

  it('should add system prompt on initialization', () => {
    const messages = agent.getMessages();
    expect(messages[0].role).toBe('system');
    expect(messages[0].content).toContain('Test Project');
  });

  it('should handle simple chat response', async () => {
    provider.blockingResponse.mockResolvedValue({ content: 'Hello there!' });

    const response = await agent.chat('Hi');
    expect(response).toBe('Hello there!');
    expect(agent.getMessages()).toContainEqual({ role: 'user', content: 'Hi' });
    expect(agent.getMessages()).toContainEqual({ role: 'assistant', content: 'Hello there!' });
  });

  it('should persist assistant tool_calls message before tool results', async () => {
    provider.blockingResponse
      .mockResolvedValueOnce({
        content: null,
        toolCalls: [{ id: '1', name: 'test_tool', arguments: { arg: 'val' } }],
      })
      .mockResolvedValueOnce({ content: 'Tool executed successfully' });

    tool.execute.mockResolvedValue('Tool Result');

    await agent.chat('Run tool');

    const messages = agent.getMessages();

    // Find the assistant message that issued the tool call
    const assistantToolCallMsg = messages.find(
      (m) => m.role === 'assistant' && m.tool_calls && m.tool_calls.length > 0,
    );
    expect(assistantToolCallMsg).toBeDefined();
    expect(assistantToolCallMsg!.tool_calls![0]).toMatchObject({
      id: '1',
      name: 'test_tool',
      arguments: { arg: 'val' },
    });

    // The tool result must come AFTER the assistant tool_call message
    const assistantIdx = messages.indexOf(assistantToolCallMsg!);
    const toolResultMsg = messages.find((m) => m.role === 'tool');
    expect(toolResultMsg).toBeDefined();
    const toolIdx = messages.indexOf(toolResultMsg!);
    expect(toolIdx).toBeGreaterThan(assistantIdx);
  });

  it('should handle tool calls and return final response', async () => {
    provider.blockingResponse
      .mockResolvedValueOnce({
        content: null,
        toolCalls: [{ id: '1', name: 'test_tool', arguments: { arg: 'val' } }],
      })
      .mockResolvedValueOnce({ content: 'Tool executed successfully' });

    tool.execute.mockResolvedValue('Tool Result');

    const response = await agent.chat('Run tool');

    expect(tool.execute).toHaveBeenCalledWith({ arg: 'val' });
    expect(response).toBe('Tool executed successfully');
    expect(agent.getMessages()).toContainEqual(
      expect.objectContaining({ role: 'tool', content: 'Tool Result', name: 'test_tool' }),
    );
  });

  it('should handle streaming chat', async () => {
    provider.blockingResponse.mockResolvedValue({ content: 'Final response' });

    async function* mockStream() {
      yield 'Hello ';
      yield 'world!';
    }
    provider.streamResponse.mockReturnValue(mockStream());

    const chunks = [];
    for await (const chunk of agent.streamChat('Say hello')) {
      chunks.push(chunk);
    }

    expect(chunks.join('')).toBe('Hello world!');
    expect(agent.getMessages()).toContainEqual({ role: 'assistant', content: 'Hello world!' });
  });

  it('truncates tool output exceeding MAX_TOOL_OUTPUT', async () => {
    provider.blockingResponse
      .mockResolvedValueOnce({
        content: null,
        toolCalls: [{ id: '1', name: 'test_tool', arguments: {} }],
      })
      .mockResolvedValueOnce({ content: 'done' });

    // 21k chars of natural-language text — tokenises as ~5k BPE tokens (fast),
    // but is still above MAX_TOOL_OUTPUT (20k chars).
    const bigOutput = 'The quick brown fox jumped over the lazy dog.\n'.repeat(460);
    tool.execute.mockResolvedValue(bigOutput);

    await agent.chat('run big tool');

    const toolMsg = agent.getMessages().find((m) => m.role === 'tool');
    expect(toolMsg).toBeDefined();
    expect(toolMsg!.content.length).toBeLessThan(bigOutput.length);
    expect(toolMsg!.content).toContain('[Output truncated');
  }, 10_000);

  it('loadHistory replaces conversation keeping system prompt', () => {
    const extra: any[] = [
      { role: 'user', content: 'restored question' },
      { role: 'assistant', content: 'restored answer' },
    ];
    agent.loadHistory(extra);

    const msgs = agent.getMessages();
    expect(msgs[0].role).toBe('system');
    expect(msgs[1]).toMatchObject({ role: 'user', content: 'restored question' });
    expect(msgs[2]).toMatchObject({ role: 'assistant', content: 'restored answer' });
    expect(msgs.length).toBe(3);
  });

  it('breaks the tool-call loop after MAX_TOOL_ITERATIONS to prevent infinite hang', async () => {
    // Always return a new tool call — simulates the infinite-read-log scenario
    provider.blockingResponse.mockResolvedValue({
      content: null,
      toolCalls: [{ id: 'x', name: 'test_tool', arguments: {} }],
    });
    tool.execute.mockResolvedValue('result');

    // Should resolve (not hang) and return the fallback message
    const response = await agent.chat('trigger infinite loop');
    expect(response).toBeDefined();
    // Tool must have been called, but capped — not called indefinitely
    expect(tool.execute.mock.calls.length).toBeLessThanOrEqual(10);
  });

  it('should persist assistant tool_calls message before tool results in streamChat', async () => {
    provider.blockingResponse
      .mockResolvedValueOnce({
        content: null,
        toolCalls: [{ id: '1', name: 'test_tool', arguments: {} }],
      })
      .mockResolvedValueOnce({ content: 'Response after tool' });

    tool.execute.mockResolvedValue('Tool Done');

    async function* mockStream() {
      yield 'Streamed ';
      yield 'content';
    }
    provider.streamResponse.mockReturnValue(mockStream());

    const chunks = [];
    for await (const chunk of agent.streamChat('Run tool then stream')) {
      chunks.push(chunk);
    }

    expect(tool.execute).toHaveBeenCalled();
    expect(chunks.join('')).toBe('Streamed content');

    const messages = agent.getMessages();
    const assistantToolCallMsg = messages.find(
      (m) => m.role === 'assistant' && m.tool_calls && m.tool_calls.length > 0,
    );
    expect(assistantToolCallMsg).toBeDefined();

    const assistantIdx = messages.indexOf(assistantToolCallMsg!);
    const toolResultMsg = messages.find((m) => m.role === 'tool');
    expect(messages.indexOf(toolResultMsg!)).toBeGreaterThan(assistantIdx);
  });
});
