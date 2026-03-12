/**
 * Tool Filter — I4: Categorizes and filters tool schemas by execution context.
 *
 * In plan mode, only read/search/memory/agent/web/git/code-intel/plan tool schemas
 * are sent to the LLM, reducing token overhead per request.
 */

import type { ToolSet } from 'ai';

export type ToolCategory =
  | 'read'
  | 'write'
  | 'execute'
  | 'search'
  | 'web'
  | 'git'
  | 'agent'
  | 'memory'
  | 'code-intel'
  | 'plan'
  | 'other';

/** Map tool names to categories. */
const TOOL_CATEGORIES: Record<string, ToolCategory> = {
  // Read
  read_file: 'read',
  read_file_window: 'read',
  list_directory: 'read',
  get_file_info: 'read',
  diff_files: 'read',

  // Write
  write_file: 'write',
  edit_file: 'write',
  multi_edit: 'write',
  patch_file: 'write',
  create_directory: 'write',
  move_file: 'write',
  delete_file: 'write',

  // Execute
  run_shell_command: 'execute',

  // Search
  search_files: 'search',
  find_files: 'search',

  // Web
  web_fetch: 'web',
  web_search: 'web',

  // Git
  git_status: 'git',
  git_diff: 'git',
  git_log: 'git',
  git_show: 'git',
  git_commit: 'git',
  git_stash: 'git',

  // Agent
  task_agent: 'agent',

  // Memory
  memory_read: 'memory',
  memory_write: 'memory',
  todo_read: 'memory',
  todo_write: 'memory',

  // Code Intelligence
  get_symbol_definition: 'code-intel',
  find_references: 'code-intel',

  // Plan
  plan_enter: 'plan',
  plan_exit: 'plan',
  plan_advance: 'plan',
  think: 'plan',
  ask_user_clarification: 'plan',
};

/** Categories allowed in plan mode. */
const PLAN_MODE_CATEGORIES: Set<ToolCategory> = new Set([
  'read',
  'search',
  'memory',
  'agent',
  'web',
  'git',
  'code-intel',
  'plan',
]);

export interface FilterOptions {
  /** If true, restrict to plan-mode-safe tools only. */
  planMode?: boolean;
}

/**
 * Filter a ToolSet based on execution context.
 * Returns a new ToolSet with only the tools appropriate for the current mode.
 */
export function filterToolSchemas(tools: ToolSet, options: FilterOptions = {}): ToolSet {
  if (!options.planMode) return tools;

  const filtered: ToolSet = {};
  for (const [name, schema] of Object.entries(tools)) {
    const category = TOOL_CATEGORIES[name] ?? 'other';
    if (PLAN_MODE_CATEGORIES.has(category)) {
      filtered[name] = schema;
    }
    // Also allow write_file in plan mode (restricted to .agent/plans/ by plan mode logic)
    if (name === 'write_file') {
      filtered[name] = schema;
    }
  }
  return filtered;
}

/** Get the category of a tool by name. */
export function getToolCategory(name: string): ToolCategory {
  return TOOL_CATEGORIES[name] ?? 'other';
}
