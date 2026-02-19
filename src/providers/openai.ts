import { LLMProvider, LLMResponse, Message, ToolCall, ToolDefinition } from '../types/provider.js';
import OpenAI from 'openai';

export class OpenAIProvider implements LLMProvider {
  name = 'OpenAIProvider';
  private client: OpenAI;
  private model: string;

  constructor(apiKey: string, model: string = 'gpt-4o') {
    this.client = new OpenAI({ apiKey });
    this.model = model;
  }

  async blockingResponse(messages: Message[], tools?: ToolDefinition[]): Promise<LLMResponse> {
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
      messages: messages.map(this.formatMessage),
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

    return { content, toolCalls };
  }

  async *streamResponse(messages: Message[], _tools?: ToolDefinition[]): AsyncIterable<string> {
    const stream = await this.client.chat.completions.create({
      model: this.model,
      messages: messages.map(this.formatMessage),
      stream: true,
    });

    for await (const chunk of stream) {
      const content = chunk.choices[0]?.delta?.content;
      if (content) yield content;
    }
  }

  // ---------------------------------------------------------------------------
  // Wire-format serialiser
  // OpenAI requires assistant messages that invoked tools to carry `tool_calls`
  // and `content: null`, not an empty string.
  // ---------------------------------------------------------------------------
  private formatMessage(m: Message): OpenAI.ChatCompletionMessageParam {
    if (m.role === 'tool') {
      return {
        role: 'tool',
        content: m.content,
        tool_call_id: m.tool_call_id!,
      };
    }

    if (m.role === 'assistant' && m.tool_calls && m.tool_calls.length > 0) {
      return {
        role: 'assistant',
        content: m.content || null,
        tool_calls: m.tool_calls.map((tc) => ({
          id: tc.id,
          type: 'function' as const,
          function: {
            name: tc.name,
            // OpenAI expects the arguments as a JSON string
            arguments: JSON.stringify(tc.arguments),
          },
        })),
      };
    }

    return {
      role: m.role as 'system' | 'user' | 'assistant',
      content: m.content,
      ...(m.name ? { name: m.name } : {}),
    };
  }
}
