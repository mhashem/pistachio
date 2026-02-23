/**
 * Shared tool display helpers used by App.tsx and ToolCallBlock.tsx.
 * Extracted so both components can import without circular deps.
 */
import type { ToolStatusEntry } from './helpers.js';

/**
 * Returns the primary path/command/pattern argument for a tool status.
 * Used in the 2-column tool status display: `● tool_name(arg)`.
 */
export const getArgSummary = (ts: ToolStatusEntry): string => {
  const { name, args } = ts;
  if (!args) return '';
  switch (name) {
    case 'read_file':
    case 'write_file':
    case 'patch_file':
    case 'edit_file':
    case 'delete_file':
    case 'get_file_info':
      return args.path ?? '';
    case 'diff_files':
      return args.path_a ?? '';
    case 'list_directory':
    case 'create_directory':
      return args.path ?? '.';
    case 'move_file':
      return `${args.source ?? ''} → ${args.destination ?? ''}`;
    case 'run_shell_command':
      return args.command ?? '';
    case 'web_fetch':
      return args.url ?? '';
    case 'search_files':
      return `"${args.pattern ?? ''}"`;
    case 'find_files':
      return args.pattern ?? '';
    default:
      return '';
  }
};

// ---------------------------------------------------------------------------
// Tool classification
// ---------------------------------------------------------------------------

export type ToolCategory = 'bash' | 'edit' | 'read' | 'search' | 'generic';

/** Classifies a tool name into a display category for specialized blocks. */
export const getToolCategory = (name: string): ToolCategory => {
  switch (name) {
    case 'run_shell_command':
      return 'bash';
    case 'edit_file':
    case 'write_file':
    case 'delete_file':
    case 'move_file':
      return 'edit';
    case 'read_file':
    case 'read_file_window':
    case 'web_fetch':
      return 'read';
    case 'search_files':
    case 'find_files':
      return 'search';
    default:
      return 'generic';
  }
};

/** Returns true if the command looks like a test runner invocation. */
export const isTestCommand = (cmd: string): boolean => {
  const lower = cmd.toLowerCase();
  return (
    lower.includes('vitest') ||
    lower.includes('jest') ||
    lower.includes('npm test') ||
    lower.includes('npm run test') ||
    lower.includes('npx test') ||
    lower.includes('mocha') ||
    lower.includes('pytest') ||
    lower.includes('cargo test') ||
    lower.includes('go test')
  );
};

/** Counts added/removed lines in unified diff output. */
export const parseDiffSummary = (output: string): { added: number; removed: number } => {
  let added = 0;
  let removed = 0;
  for (const line of output.split('\n')) {
    if (line.startsWith('+') && !line.startsWith('+++')) added++;
    else if (line.startsWith('-') && !line.startsWith('---')) removed++;
  }
  return { added, removed };
};

// ---------------------------------------------------------------------------
// StreamingChecklist task parsing
// ---------------------------------------------------------------------------

export interface ParsedTask {
  text: string;
  status: 'pending' | 'in_progress' | 'done';
}

/**
 * Parses task items from streamed text chunks.
 * Detects markdown checklist patterns: `- [ ] text`, `- [x] text`, `- text`, and numbered `1. text`.
 */
export const parseTasks = (chunks: string[]): ParsedTask[] => {
  const joined = chunks.join('');
  const lines = joined.split('\n');
  const tasks: ParsedTask[] = [];

  for (const line of lines) {
    const trimmed = line.trim();
    // - [x] Done item
    const doneMatch = trimmed.match(/^[-*]\s+\[x\]\s+(.+)/i);
    if (doneMatch) {
      tasks.push({ text: doneMatch[1], status: 'done' });
      continue;
    }
    // - [ ] Pending item
    const pendingMatch = trimmed.match(/^[-*]\s+\[\s?\]\s+(.+)/);
    if (pendingMatch) {
      tasks.push({ text: pendingMatch[1], status: 'pending' });
      continue;
    }
    // Numbered: 1. text (treat as pending)
    const numberedMatch = trimmed.match(/^\d+\.\s+(.+)/);
    if (numberedMatch && !trimmed.match(/^\d+\.\d/)) {
      tasks.push({ text: numberedMatch[1], status: 'pending' });
      continue;
    }
  }

  return tasks;
};

/** Verb-phrase label for a tool — used in spinner text and task tracker. */
export const getToolLabel = (ts: ToolStatusEntry): string => {
  const { name, args } = ts;
  if (!args) return name;
  switch (name) {
    case 'read_file':
      return `Reading ${args.path}`;
    case 'write_file':
      return `Writing ${args.path}`;
    case 'patch_file':
      return `Patching ${args.path}`;
    case 'edit_file':
      return `Editing ${args.path}`;
    case 'list_directory':
      return `Listing ${args.path || '.'}`;
    case 'run_shell_command':
      return `Running: ${args.command}`;
    case 'web_fetch':
      return `Fetching ${args.url}`;
    case 'search_files':
      return `Searching for "${args.pattern}"`;
    case 'find_files':
      return `Finding "${args.pattern}"`;
    case 'get_file_info':
      return `Info: ${args.path}`;
    case 'create_directory':
      return `Creating ${args.path}`;
    case 'move_file':
      return `Moving ${args.source}`;
    case 'delete_file':
      return `Deleting ${args.path}`;
    case 'diff_files':
      return `Diffing ${args.path_a}`;
    default:
      return name;
  }
};
