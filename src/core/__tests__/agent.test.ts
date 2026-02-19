import {beforeEach, describe, expect, it, vi} from 'vitest';
import {AgentCore} from '../agent';
import {LLMProvider} from '../../types/provider';
import {Tool} from '../../types/tools';

class MockProvider implements LLMProvider {
  name = 'MockProvider';
  blockingResponse = vi.fn();
  streamResponse = vi.fn();
}

class MockTool implements Tool {
  name = 'test_tool';
  description = 'A test tool';
  isSafe = true;
  parameters = {type: 'object', properties: {}};
  execute = vi.fn();
}

describe('AgentCore', () => {
  let provider: MockProvider;
  let agent: AgentCore;
  let tool: MockTool;

  beforeEach(() => {
    provider = new MockProvider();
    tool = new MockTool();
    agent = new AgentCore(provider, {name: 'Test Project'}, [], undefined);
    agent.registerTool(tool);
  });

  it('should add system prompt on initialization', () => {
    const messages = agent.getMessages();
    expect(messages[0].role).toBe('system');
    expect(messages[0].content).toContain('Test Project');
  });

  it('should handle simple chat response', async () => {
    provider.blockingResponse.mockResolvedValue({
      content: 'Hello there!',
    });

    const response = await agent.chat('Hi');
    expect(response).toBe('Hello there!');
    expect(agent.getMessages()).toContainEqual({role: 'user', content: 'Hi'});
    expect(agent.getMessages()).toContainEqual({role: 'assistant', content: 'Hello there!'});
  });

  it('should handle tool calls', async () => {
    provider.blockingResponse
      .mockResolvedValueOnce({
        content: null,
        toolCalls: [{id: '1', name: 'test_tool', arguments: {arg: 'val'}}],
      })
      .mockResolvedValueOnce({
        content: 'Tool executed successfully',
      });

    tool.execute.mockResolvedValue('Tool Result');

    const response = await agent.chat('Run tool');

    expect(tool.execute).toHaveBeenCalledWith({arg: 'val'});
    expect(response).toBe('Tool executed successfully');
    expect(agent.getMessages()).toContainEqual(
      expect.objectContaining({
        role: 'tool',
        content: 'Tool Result',
        name: 'test_tool',
      }),
    );
  });

  it('should handle streaming chat', async () => {
    provider.blockingResponse.mockResolvedValue({
      content: 'Final response',
    });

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
    expect(agent.getMessages()).toContainEqual({role: 'assistant', content: 'Hello world!'});
  });

  it('should handle tool calls before streaming', async () => {
    provider.blockingResponse
      .mockResolvedValueOnce({
        content: null,
        toolCalls: [{id: '1', name: 'test_tool', arguments: {}}],
      })
      .mockResolvedValueOnce({
        content: 'Response after tool',
      });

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
    expect(agent.getMessages()).toContainEqual({role: 'assistant', content: 'Streamed content'});
  });
});
