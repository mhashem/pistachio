import Anthropic from '@anthropic-ai/sdk';
import {LLMProvider, LLMResponse, Message, ToolCall, ToolDefinition} from '../types/provider.js';
import {logger} from '../core/logger.js';

export class ClaudeProvider implements LLMProvider {
  name = 'ClaudeProvider';
  private client: Anthropic;
  private model: string;

  constructor(apiKey: string, model = 'claude-opus-4-6') {
    this.client = new Anthropic({apiKey});
    this.model = model;
  }

  async blockingResponse(messages: Message[], tools?: ToolDefinition[]): Promise<LLMResponse> {
    const {system, history} = this.splitMessages(messages);
    logger.debug(`ClaudeProvider.blockingResponse: model=${this.model} messages=${history.length}`);

    const response = await this.client.messages.create({
      model: this.model,
      max_tokens: 8192,
      system: system ?? undefined,
      messages: history,
      tools: tools && tools.length > 0 ? this.mapTools(tools) : undefined,
    });

    return this.mapResponse(response);
  }

  async *streamResponse(messages: Message[], tools?: ToolDefinition[]): AsyncIterable<string> {
    const {system, history} = this.splitMessages(messages);
    logger.debug(`ClaudeProvider.streamResponse: model=${this.model} messages=${history.length}`);

    const stream = this.client.messages.stream({
      model: this.model,
      max_tokens: 8192,
      system: system ?? undefined,
      messages: history,
      tools: tools && tools.length > 0 ? this.mapTools(tools) : undefined,
    });

    for await (const event of stream) {
      if (
        event.type === 'content_block_delta' &&
        event.delta.type === 'text_delta'
      ) {
        yield event.delta.text;
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------

  private splitMessages(messages: Message[]): {
    system: string | null;
    history: Anthropic.MessageParam[];
  } {
    const systemMsg = messages.find((m) => m.role === 'system');
    const rest = messages.filter((m) => m.role !== 'system');
    return {
      system: systemMsg?.content ?? null,
      history: rest.map((m) => this.mapMessage(m)),
    };
  }

  private mapMessage(m: Message): Anthropic.MessageParam {
    if (m.role === 'tool') {
      return {
        role: 'user',
        content: [
          {
            type: 'tool_result',
            tool_use_id: m.tool_call_id ?? '',
            content: m.content,
          },
        ],
      };
    }
    return {
      role: m.role === 'assistant' ? 'assistant' : 'user',
      content: m.content,
    };
  }

  private mapTools(tools: ToolDefinition[]): Anthropic.Tool[] {
    return tools.map((t) => ({
      name: t.name,
      description: t.description,
      input_schema: {
        type: 'object' as const,
        ...(t.parameters as object),
      },
    }));
  }

  private mapResponse(response: Anthropic.Message): LLMResponse {
    let content: string | null = null;
    const toolCalls: ToolCall[] = [];

    for (const block of response.content) {
      if (block.type === 'text') {
        content = (content ?? '') + block.text;
      } else if (block.type === 'tool_use') {
        toolCalls.push({
          id: block.id,
          name: block.name,
          arguments: block.input,
        });
      }
    }

    return {content, toolCalls: toolCalls.length > 0 ? toolCalls : undefined};
  }
}
