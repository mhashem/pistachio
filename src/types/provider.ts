export type Role = 'system' | 'user' | 'assistant' | 'tool';

export interface Message {
  role: Role;
  content: string;
  name?: string;
  tool_call_id?: string;
}

export interface ToolDefinition {
  name: string;
  description: string;
  parameters: Record<string, any>;
}

export interface LLMResponse {
  content: string | null;
  toolCalls?: ToolCall[];
}

export interface ToolCall {
  id: string;
  name: string;
  arguments: any;
}

export interface LLMProvider {
  name: string;

  blockingResponse(messages: Message[], tools?: ToolDefinition[]): Promise<LLMResponse>;

  streamResponse(messages: Message[], tools?: ToolDefinition[]): AsyncIterable<string>;
}
