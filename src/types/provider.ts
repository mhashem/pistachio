export type Role = 'system' | 'user' | 'assistant' | 'tool';

interface ToolCall {
  id: string;
  name: string;
  arguments: any;
}

export interface Message {
  role: Role;
  content: string;
  name?: string;
  tool_call_id?: string;
  /** Present on assistant messages that requested one or more tool calls. */
  tool_calls?: ToolCall[];
}
