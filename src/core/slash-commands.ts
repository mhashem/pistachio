/**
 * Slash-command registry and menu helpers.
 *
 * Extracted from cli.ts so the filter / trigger logic can be unit-tested
 * independently of terminal I/O.
 */

export interface SlashCommand {
  readonly name: string;
  readonly description: string;
}

/** All available in-session slash commands, in display order. */
export const SLASH_COMMANDS: ReadonlyArray<SlashCommand> = [
  { name: '/agents', description: 'List available agent profiles (built-in + custom)' },
  { name: '/branch', description: 'Save or load a conversation branch point' },
  { name: '/clear', description: 'Clear the terminal' },
  { name: '/commit', description: 'Auto-commit staged changes with AI-generated message' },
  { name: '/context', description: 'Show context window usage breakdown' },
  { name: '/compact', description: 'Summarise history to free context window' },
  { name: '/copy', description: 'Copy last response to clipboard (/copy code for code blocks)' },
  { name: '/diff', description: 'Show git diff of uncommitted changes' },
  { name: '/effort', description: 'Show or set effort level (quick, balanced, thorough)' },
  { name: '/export', description: 'Save session to .agent/sessions/' },
  { name: '/help', description: 'Show available commands' },
  { name: '/init', description: 'Scaffold .agent/ directory for the current project' },
  { name: '/history', description: 'Show conversation history' },
  { name: '/memory', description: 'Inspect memory (clear, topics)' },
  { name: '/plan', description: 'Toggle plan mode (read-only exploration)' },
  { name: '/plans', description: 'List previous plan files' },
  { name: '/redo', description: 'Redo previously undone file changes' },
  { name: '/restore', description: 'Restore workspace to a previous git checkpoint' },
  { name: '/resume', description: 'Load a previous session' },
  { name: '/rewind', description: 'List snapshots or rewind to a specific checkpoint' },
  { name: '/sessions', description: 'List recent sessions (SQLite)' },
  { name: '/settings', description: 'Change provider, model, or preferences' },
  { name: '/skill', description: 'Invoke a skill (/skill <name> [args])' },
  { name: '/skills', description: 'List available skills' },
  { name: '/undo', description: "Undo last turn's file changes" },
  { name: '/vim', description: 'Toggle vim-style keybindings in input prompt' },
];

/** Visual width of the widest command name — used to align descriptions. */
export const CMD_NAME_WIDTH = Math.max(...SLASH_COMMANDS.map((c) => c.name.length));

/**
 * Returns the subset of commands whose name starts with `prefix`
 * (case-insensitive).
 *
 * @param commands - source list to filter (defaults to SLASH_COMMANDS)
 * @param prefix   - the text the user has typed so far (e.g. "/cl")
 */
export function filterSlashCommands(
  commands: ReadonlyArray<SlashCommand>,
  prefix: string,
): SlashCommand[] {
  return commands.filter((cmd) => cmd.name.startsWith(prefix.toLowerCase())) as SlashCommand[];
}

/**
 * Returns true when the buffer content and line-count should trigger the
 * slash-command menu.
 *
 * Conditions:
 *   • Single line (no Shift+Enter newlines in buffer)
 *   • Starts with "/"
 *   • No spaces (once the user adds a space the menu is no longer relevant)
 */
export function shouldShowSlashMenu(text: string, lineCount: number): boolean {
  return lineCount === 1 && text.startsWith('/') && !text.includes(' ');
}
