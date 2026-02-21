/**
 * Hook system types — lifecycle event hooks for tool execution.
 */

export type HookEventType =
  | 'PreToolUse'
  | 'PostToolUse'
  | 'PreBash'
  | 'PostBash'
  | 'SessionStart'
  | 'Stop';

export interface HookCommand {
  type: 'command';
  command: string;
  timeout?: number; // ms, default 30000
}

export interface HookEntry {
  matcher?: string; // regex pattern; omit = match all
  hooks: HookCommand[];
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
}

/** Result of running a single hook command. */
export interface HookResult {
  exitCode: number;
  stdout: string;
  stderr: string;
  timedOut: boolean;
}

/** Aggregate result of running all hooks for one event. */
export interface HookEventResult {
  blocked: boolean;
  blockReason?: string; // stderr from the blocking hook
  results: HookResult[];
}
