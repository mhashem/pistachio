/**
 * Hook system types — lifecycle event hooks for tool execution.
 */

export type HookEventType =
  | 'PreToolUse'
  | 'PostToolUse'
  | 'PostToolUseFailure' // fires after tool errors
  | 'PreBash'
  | 'PostBash'
  | 'SessionStart'
  | 'SessionEnd' // fires when session terminates
  | 'UserPromptSubmit' // fires before processing user prompt
  | 'PreCompact' // fires before context compaction
  | 'PostCompact' // fires after context compaction completes
  | 'PreUndo' // fires before /undo (blocking)
  | 'PostUndo' // fires after /undo completes
  | 'SubagentStart' // fires when subagent spawns
  | 'SubagentStop' // fires when subagent finishes
  | 'Stop';

export interface HookCommand {
  type: 'command';
  command: string;
  timeout?: number; // ms, default 30000
  async?: boolean; // if true, fire-and-forget (don't await result)
}

export interface HookHttpCommand {
  type: 'http';
  url: string;
  method?: 'POST' | 'GET';
  headers?: Record<string, string>;
  timeout?: number; // ms, default 15000
  async?: boolean;
}

export interface HookPromptCommand {
  type: 'prompt';
  prompt: string; // template: {{tool_name}}, {{tool_input}}, {{shell_command}}
  timeout?: number; // ms, default 30000
  async?: boolean;
}

export type HookCommandUnion = HookCommand | HookHttpCommand | HookPromptCommand;

export interface HookEntry {
  matcher?: string; // regex pattern; omit = match all
  hooks: HookCommandUnion[];
}

export type HooksConfig = {
  hooks?: Partial<Record<HookEventType, HookEntry[]>>;
};

/** JSON payload sent to hook process via stdin. */
export interface HookStdinPayload {
  session_id: string;
  event: HookEventType;
  tool_name?: string;
  tool_input?: unknown;
  shell_command?: string;
  tool_output?: string; // for PostToolUse
  tool_error?: string; // for PostToolUseFailure
  user_prompt?: string; // for UserPromptSubmit
}

/** Result of running a single hook command. */
export interface HookResult {
  exitCode: number;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  updatedInput?: unknown; // if set, replaces tool args
}

/** Aggregate result of running all hooks for one event. */
export interface HookEventResult {
  blocked: boolean;
  blockReason?: string; // stderr from the blocking hook
  results: HookResult[];
  updatedInput?: unknown; // modified tool input from hooks
}
