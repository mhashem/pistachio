import * as fs from 'fs/promises';
import * as path from 'path';
import { Tool } from '../types/tools.js';

const MEMORY_FILE = path.join('.agent', 'memory.md');
const MEMORY_DIR = path.join('.agent', 'memory');
const ARCHIVE_DIR = path.join('.agent', 'memory', 'archive');
const MAX_MEMORY_LINES = 200;

function resolveMemoryPath(): string {
  return path.resolve(process.cwd(), MEMORY_FILE);
}

function resolveTopicPath(topic: string): string {
  return path.resolve(process.cwd(), MEMORY_DIR, `${topic}.md`);
}

/**
 * T2-5: Archive excess lines when memory.md exceeds MAX_MEMORY_LINES.
 */
async function enforceLineCap(memPath: string): Promise<void> {
  try {
    const content = await fs.readFile(memPath, 'utf-8');
    const lines = content.split('\n');
    if (lines.length <= MAX_MEMORY_LINES) return;

    const archiveDir = path.resolve(process.cwd(), ARCHIVE_DIR);
    await fs.mkdir(archiveDir, { recursive: true });

    const excess = lines.slice(0, lines.length - MAX_MEMORY_LINES);
    const kept = lines.slice(lines.length - MAX_MEMORY_LINES);

    const date = new Date().toISOString().slice(0, 10);
    const archivePath = path.join(archiveDir, `${date}.md`);

    // Append to archive file for today
    let existing = '';
    try {
      existing = await fs.readFile(archivePath, 'utf-8');
    } catch {
      /* first archive today */
    }
    await fs.writeFile(archivePath, existing + excess.join('\n') + '\n', 'utf-8');

    // Rewrite memory.md with kept lines
    await fs.writeFile(memPath, kept.join('\n'), 'utf-8');
  } catch {
    // Archive enforcement is best-effort
  }
}

export class MemoryReadTool implements Tool {
  name = 'memory_read';
  description =
    'Read project memory — persistent notes that survive across sessions. ' +
    'Contains project-specific commands, environment quirks, architecture decisions, ' +
    'and other facts accumulated over time. Call this at the start of complex tasks. ' +
    'Use the optional "topic" param to read a specific topic file.';
  isSafe = true;
  parameters = {
    type: 'object',
    properties: {
      topic: {
        type: 'string',
        description:
          'Optional topic name to read from .agent/memory/{topic}.md instead of main memory.',
      },
    },
    required: [],
  };

  async execute({ topic }: { topic?: string } = {}): Promise<string> {
    try {
      const filePath = topic ? resolveTopicPath(topic) : resolveMemoryPath();
      const content = await fs.readFile(filePath, 'utf-8');
      return (
        content.trim() || (topic ? `(topic "${topic}" is empty)` : '(project memory is empty)')
      );
    } catch {
      return topic
        ? `(no topic memory for "${topic}" — use memory_write with topic to create)`
        : '(no project memory yet — use memory_write to add notes)';
    }
  }
}

export class MemoryWriteTool implements Tool {
  name = 'memory_write';
  description =
    'Append a note to project memory — persistent across all sessions. ' +
    'Use this to record: local dev commands, environment variables, architecture decisions, ' +
    'recurring patterns, or any fact the agent should remember next time. ' +
    'Content is APPENDED with a date header; existing memory is never overwritten. ' +
    'Use the optional "topic" param to write to .agent/memory/{topic}.md for detail. ' +
    'Use the optional "effectiveness" param to rate how useful a previous memory was (helpful/harmful/neutral).';
  isSafe = true;
  parameters = {
    type: 'object',
    properties: {
      content: {
        type: 'string',
        description:
          'The fact, note, or command to remember. Be concise and specific. Markdown is supported.',
      },
      topic: {
        type: 'string',
        description:
          'Optional topic name — writes to .agent/memory/{topic}.md instead of main memory.',
      },
      effectiveness: {
        type: 'string',
        enum: ['helpful', 'harmful', 'neutral'],
        description:
          'G6: Rate a previous memory entry. helpful = worked well, harmful = caused issues, neutral = no impact.',
      },
    },
    required: ['content'],
  };

  async execute({
    content,
    topic,
    effectiveness,
  }: {
    content: string;
    topic?: string;
    effectiveness?: 'helpful' | 'harmful' | 'neutral';
  }): Promise<string> {
    const filePath = topic ? resolveTopicPath(topic) : resolveMemoryPath();
    await fs.mkdir(path.dirname(filePath), { recursive: true });

    let existing = '';
    try {
      existing = await fs.readFile(filePath, 'utf-8');
    } catch {
      // First write — start fresh
    }

    const date = new Date().toISOString().slice(0, 10); // YYYY-MM-DD
    // G6: Tag entries with effectiveness score for adaptive curation
    const tag = effectiveness ? ` [${effectiveness}]` : '';
    const entry = `\n## ${date}${tag}\n\n${content.trim()}\n`;
    const updated = existing + entry;
    await fs.writeFile(filePath, updated, 'utf-8');

    // T2-5: Enforce 200-line cap on main memory (not topic files)
    if (!topic) {
      await enforceLineCap(filePath);
    }

    const target = topic ? `Topic "${topic}"` : 'Memory';
    return `${target} updated (${updated.length} chars total).\n\n${content.trim()}`;
  }
}
