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

/** Verb-phrase label for a tool — used in spinner text and task tracker. */
export const getToolLabel = (ts: ToolStatusEntry): string => {
  const { name, args } = ts;
  if (!args) return name;
  switch (name) {
    case 'read_file':        return `Reading ${args.path}`;
    case 'write_file':       return `Writing ${args.path}`;
    case 'patch_file':       return `Patching ${args.path}`;
    case 'edit_file':        return `Editing ${args.path}`;
    case 'list_directory':   return `Listing ${args.path || '.'}`;
    case 'run_shell_command':return `Running: ${args.command}`;
    case 'web_fetch':        return `Fetching ${args.url}`;
    case 'search_files':     return `Searching for "${args.pattern}"`;
    case 'find_files':       return `Finding "${args.pattern}"`;
    case 'get_file_info':    return `Info: ${args.path}`;
    case 'create_directory': return `Creating ${args.path}`;
    case 'move_file':        return `Moving ${args.source}`;
    case 'delete_file':      return `Deleting ${args.path}`;
    case 'diff_files':       return `Diffing ${args.path_a}`;
    default:                 return name;
  }
};
