/**
 * Tool Filter — I4: in plan mode only read/search/research tool schemas are sent to the LLM,
 * reducing token overhead per request. The plan profile and plan gate enforce the same limits
 * at execution time.
 */

import type { ToolSet } from 'ai';

/** Tools offered in plan mode. */
const PLAN_MODE_TOOLS = new Set([
  'read_file',
  'list_directory',
  'search_files',
  'find_files',
  'web_fetch',
  'web_search',
  'task_agent',
  'memory_write',
  'todo_write',
  'ask_user_clarification',
  'lsp_diagnostics',
  'lsp_hover',
  'lsp_definition',
  'lsp_references',
  'write_file', // restricted to .agent/plans/ by the plan gate
]);

export interface FilterOptions {
  /** If true, restrict to plan-mode-safe tools only. */
  planMode?: boolean;
}

/** Returns the tools appropriate for the current mode. */
export function filterToolSchemas(tools: ToolSet, options: FilterOptions = {}): ToolSet {
  if (!options.planMode) return tools;
  return Object.fromEntries(Object.entries(tools).filter(([name]) => PLAN_MODE_TOOLS.has(name)));
}
