/**
 * Custom slash-command loader.
 *
 * Loads user-defined commands from `.agent/commands/*.md` files.
 * Each file becomes a slash command (e.g. `review.md` → `/review`).
 *
 * File format:
 * ```
 * ---
 * description: Review code for bugs and best practices
 * ---
 * Review the following code changes for:
 * - Security vulnerabilities
 * - Performance issues
 * $ARGUMENTS
 * ```
 *
 * The `$ARGUMENTS` placeholder is replaced with user input after the command name.
 */

import * as fs from 'fs/promises';
import * as path from 'path';
import { logger } from './logger.js';
import type { SlashCommand } from './slash-commands.js';

export interface CustomCommand extends SlashCommand {
  /** Full template content (with $ARGUMENTS placeholder). */
  template: string;
}

/**
 * Parse frontmatter from a markdown file.
 * Returns { meta, body } where meta contains key-value pairs.
 */
function parseFrontmatter(content: string): { meta: Record<string, string>; body: string } {
  const meta: Record<string, string> = {};

  if (!content.startsWith('---')) {
    return { meta, body: content };
  }

  const endIdx = content.indexOf('---', 3);
  if (endIdx === -1) {
    return { meta, body: content };
  }

  const frontmatter = content.slice(3, endIdx).trim();
  const body = content.slice(endIdx + 3).trim();

  for (const line of frontmatter.split('\n')) {
    const colonIdx = line.indexOf(':');
    if (colonIdx !== -1) {
      const key = line.slice(0, colonIdx).trim();
      const value = line.slice(colonIdx + 1).trim();
      meta[key] = value;
    }
  }

  return { meta, body };
}

/**
 * Load custom commands from `.agent/commands/` directory.
 * Returns an array of CustomCommand objects.
 */
export async function loadCustomCommands(workspaceRoot?: string): Promise<CustomCommand[]> {
  const root = workspaceRoot ?? process.cwd();
  const commandsDir = path.join(root, '.agent', 'commands');

  try {
    const entries = await fs.readdir(commandsDir, { withFileTypes: true });
    const commands: CustomCommand[] = [];

    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith('.md')) continue;

      const filePath = path.join(commandsDir, entry.name);
      const content = await fs.readFile(filePath, 'utf-8');
      const commandName = '/' + entry.name.replace(/\.md$/, '');

      const { meta, body } = parseFrontmatter(content);

      commands.push({
        name: commandName,
        description: meta.description || `Custom command: ${commandName}`,
        template: body,
      });
    }

    if (commands.length > 0) {
      logger.info(`Loaded ${commands.length} custom command(s) from .agent/commands/`);
    }

    return commands;
  } catch {
    // Directory doesn't exist — that's fine
    return [];
  }
}

/**
 * Expand a custom command template with user arguments.
 * Replaces `$ARGUMENTS` with the provided text.
 */
export function expandCommandTemplate(template: string, args: string): string {
  return template.replace(/\$ARGUMENTS/g, () => args || '');
}
