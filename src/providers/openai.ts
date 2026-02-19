import {LLMProvider, LLMResponse, Message, ToolCall, ToolDefinition} from '../types/provider';
import OpenAI from 'openai';

export class OpenAIProvider implements LLMProvider {
  name = 'OpenAIProvider';
  private client: OpenAI;
  private model: string;

  constructor(apiKey: string, model: string = 'gpt-4o') {
    this.client = new OpenAI({apiKey});
    this.model = model;
  }

  async blockingResponse(messages: Message[], tools?: ToolDefinition[]): Promise<LLMResponse> {
    const formattedMessages = messages.map((m) => {
      if (m.role === 'tool') {
        return {
          role: 'tool' as const,
          content: m.content,
          tool_call_id: m.tool_call_id!,
        };
      }
      return {
        role: m.role as 'system' | 'user' | 'assistant',
        content: m.content,
        ...(m.name ? {name: m.name} : {}),
      };
    });

    const toolSpecs =
      tools && tools.length > 0
        ? tools.map((t) => ({
          type: 'function' as const,
          function: {
            name: t.name,
            description: t.description,
            parameters: t.parameters,
          },
        }))
        : undefined;

    const response = await this.client.chat.completions.create({
      model: this.model,
      messages: formattedMessages,
      tools: toolSpecs,
    });

    const choice = response.choices[0];
    const content = choice.message.content;
    const toolCalls: ToolCall[] | undefined = choice.message.tool_calls
      ?.map((tc) => {
        if (tc.type === 'function') {
          return {
            id: tc.id,
            name: tc.function.name,
            arguments: JSON.parse(tc.function.arguments),
          };
        }
        return undefined;
      })
      .filter((tc): tc is ToolCall => tc !== undefined);

    return {
      content,
      toolCalls,
    };
  }

  async* streamResponse(messages: Message[], _tools?: ToolDefinition[]): AsyncIterable<string> {
    const formattedMessages = messages.map((m) => {
      if (m.role === 'tool') {
        return {
          role: 'tool' as const,
          content: m.content,
          tool_call_id: m.tool_call_id!,
        };
      }
      return {
        role: m.role as 'system' | 'user' | 'assistant',
        content: m.content,
        ...(m.name ? {name: m.name} : {}),
      };
    });

    const stream = await this.client.chat.completions.create({
      model: this.model,
      messages: formattedMessages,
      stream: true,
    });

    for await (const chunk of stream) {
      const content = chunk.choices[0]?.delta?.content;
      if (content) {
        yield content;
      }
    }
  }
}
