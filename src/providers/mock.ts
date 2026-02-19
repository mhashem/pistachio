import { LLMProvider, LLMResponse, Message, ToolDefinition } from '../types/provider';

export class MockProvider implements LLMProvider {
  name = 'MockProvider';

  async blockingResponse(messages: Message[], _tools?: ToolDefinition[]): Promise<LLMResponse> {
    const lastMessage = messages[messages.length - 1];
    const content = lastMessage ? lastMessage.content : '';
    return {
      content: `Mock response to: ${content}`,
    };
  }

  async *streamResponse(messages: Message[], _tools?: ToolDefinition[]): AsyncIterable<string> {
    const lastMessage = messages[messages.length - 1];
    const content = lastMessage ? lastMessage.content : '';
    const response = `Mock streaming response to: ${content}`;
    for (const char of response) {
      yield char;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  }
}
