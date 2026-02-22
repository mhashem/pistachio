import * as fs from 'fs/promises';
import * as path from 'path';
import { Tool } from '../types/tools.js';

const MEMORY_FILE = path.join('.agent', 'memory.md');

function resolveMemoryPath(): string {
  return path.resolve(process.cwd(), MEMORY_FILE);
}

export class MemoryReadTool implements Tool {
  name = 'memory_read';
  description =
    'Read project memory — persistent notes that survive across sessions. ' +
    'Contains project-specific commands, environment quirks, architecture decisions, ' +
    'and other facts accumulated over time. Call this at the start of complex tasks.';
  isSafe = true;
  parameters = {
    type: 'object',
    properties: {},
    required: [],
  };

  async execute(): Promise<string> {
    try {
      const content = await fs.readFile(resolveMemoryPath(), 'utf-8');
      return content.trim() || '(project memory is empty)';
    } catch {
      return '(no project memory yet — use memory_write to add notes)';
    }
  }
}

export class MemoryWriteTool implements Tool {
  name = 'memory_write';
  description =
    'Append a note to project memory — persistent across all sessions. ' +
    'Use this to record: local dev commands, environment variables, architecture decisions, ' +
    'recurring patterns, or any fact the agent should remember next time. ' +
    'Content is APPENDED with a date header; existing memory is never overwritten.';
  isSafe = true;
  parameters = {
    type: 'object',
    properties: {
      content: {
        type: 'string',
        description:
          'The fact, note, or command to remember. Be concise and specific. Markdown is supported.',
      },
    },
    required: ['content'],
  };

  async execute({ content }: { content: string }): Promise<string> {
    const memPath = resolveMemoryPath();
    await fs.mkdir(path.dirname(memPath), { recursive: true });

    let existing = '';
    try {
      existing = await fs.readFile(memPath, 'utf-8');
    } catch {
      // First write — start fresh
    }

    const date = new Date().toISOString().slice(0, 10); // YYYY-MM-DD
    const entry = `\n## ${date}\n\n${content.trim()}\n`;
    const updated = existing + entry;
    await fs.writeFile(memPath, updated, 'utf-8');

    return `Memory updated (${updated.length} chars total).\n\n${content.trim()}`;
  }
}
