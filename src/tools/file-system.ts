import * as fs from 'fs/promises';
import * as path from 'path';
import { Tool } from '../types/tools.js';
import { applyEdits } from '../core/file-utils.js';
import { validateSyntax } from '../core/ast-utils.js';
import { config } from '../core/config.js';

/**
 * Paths (relative to workspace root) the agent must never read, write, or list.
 * These are internal runtime artefacts that should be invisible to the LLM.
 * Allowing access to logs in particular causes an infinite read-loop where the
 * agent reads the log, the read is recorded in the log, and the agent reads it
 * again — forever.
 */
const BLOCKED_RELATIVE_PATHS = [path.join('.agent', 'logs'), path.join('.agent', 'sessions')];

const validatePath = (targetPath: string): string => {
  const root = process.cwd();
  const resolvedPath = path.resolve(targetPath);
  const relative = path.relative(root, resolvedPath);

  if (relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new Error(`Access denied: "${targetPath}" is outside the workspace root.`);
  }

  for (const blocked of BLOCKED_RELATIVE_PATHS) {
    if (relative === blocked || relative.startsWith(blocked + path.sep)) {
      throw new Error(
        `Access denied: "${targetPath}" is an internal agent directory and cannot be accessed by tools.`,
      );
    }
  }

  return resolvedPath;
};

export class ReadFileTool implements Tool {
  name = 'read_file';
  description =
    'Read a file in the workspace. A file too large for one call comes back in pages that end ' +
    'with the line range shown and the offset to continue from.';
  isSafe = true;
  parameters = {
    type: 'object',
    properties: {
      path: { type: 'string', description: 'The path to the file to read.' },
      offset: { type: 'number', description: 'First line to read (1-indexed). Default 1.' },
      limit: { type: 'number', description: 'Maximum number of lines to read.' },
    },
    required: ['path'],
  };

  async execute({
    path: filePath,
    offset,
    limit,
  }: {
    path: string;
    offset?: number;
    limit?: number;
  }): Promise<string> {
    const content = await fs.readFile(validatePath(filePath), 'utf-8');
    // Leave room for the page note so output truncation never cuts the middle out of a page.
    const budget = (config.get('toolOutputMaxTokens') ?? 5_000) * 4 - 100;
    if (!offset && !limit && content.length <= budget) return content;

    const lines = content.split('\n');
    if (lines.at(-1) === '') lines.pop();
    const start = Math.max(1, Math.floor(offset ?? 1));
    if (start > lines.length) {
      return `Error: offset ${start} is past the end of the file (${lines.length} lines).`;
    }
    const last = Math.min(lines.length, limit ? start + Math.floor(limit) - 1 : lines.length);
    let end = start - 1; // last line included, 1-indexed
    for (let size = 0; end < last && size + lines[end].length + 1 <= budget; end++) {
      size += lines[end].length + 1;
    }
    end = Math.max(end, start); // a single over-long line still goes out, truncated downstream
    const more = end < lines.length ? ` Continue with offset=${end + 1}.` : '';
    return `${lines.slice(start - 1, end).join('\n')}\n\n[Lines ${start}–${end} of ${lines.length}.${more}]`;
  }
}

export class WriteFileTool implements Tool {
  name = 'write_file';
  description =
    'Write (or overwrite) a file in the workspace. Only use for new files — prefer edit_file for modifying existing files.';
  isSafe = false;
  parameters = {
    type: 'object',
    properties: {
      path: { type: 'string', description: 'The path to the file to write.' },
      content: { type: 'string', description: 'The content to write.' },
    },
    required: ['path', 'content'],
  };

  confirmMessage = (args: any) =>
    `Agent wants to write to "${args.path}". Content length: ${args.content?.length ?? 0} chars.`;

  async execute({ path: filePath, content }: { path: string; content: string }): Promise<string> {
    const validatedPath = validatePath(filePath);

    // Syntax validation before write
    const validation = await validateSyntax(filePath, content);
    if (!validation.valid) {
      throw new Error(`Syntax validation failed for "${filePath}":\n${validation.error}`);
    }

    await fs.mkdir(path.dirname(validatedPath), { recursive: true });
    await fs.writeFile(validatedPath, content, 'utf-8');
    return `Successfully wrote to ${filePath}`;
  }
}

export class ListDirectoryTool implements Tool {
  name = 'list_directory';
  description = 'List the files and directories in a workspace directory.';
  isSafe = true;
  parameters = {
    type: 'object',
    properties: {
      path: { type: 'string', description: 'The path to the directory to list.' },
    },
    required: ['path'],
  };

  async execute({ path: dirPath }: { path: string }): Promise<string[]> {
    const validatedPath = validatePath(dirPath);
    return await fs.readdir(validatedPath);
  }
}

/**
 * edit_file's changes: one as old_string/new_string, or several as `edits`. A flat call is what
 * models write most reliably; qwen3-coder's multi-line `edits` arrays broke Ollama's tool-call
 * parser on every attempt in the evals.
 */
export function editsOf(args: {
  old_string?: unknown;
  new_string?: unknown;
  edits?: unknown;
}): Array<{ old_string: string; new_string: string; line_hint?: number }> {
  return (args.edits ??
    (args.old_string === undefined
      ? undefined
      : [{ old_string: args.old_string, new_string: args.new_string }])) as never;
}

export class EditFileTool implements Tool {
  name = 'edit_file';
  description =
    'Replace text in a file: old_string, which must match exactly one place (indentation ' +
    'differences are tolerated), becomes new_string. For several changes to one file, pass ' +
    '`edits` instead; they apply in order, and if any fails the file is not modified.';
  isSafe = false;
  parameters = {
    type: 'object',
    properties: {
      path: { type: 'string', description: 'Path to the file to edit.' },
      old_string: {
        type: 'string',
        description: 'Exact text to replace. Include enough surrounding lines to make it unique.',
      },
      new_string: { type: 'string', description: 'Replacement text.' },
      edits: {
        type: 'array',
        description: 'Several changes, instead of old_string/new_string.',
        items: {
          type: 'object',
          properties: { old_string: { type: 'string' }, new_string: { type: 'string' } },
          required: ['old_string', 'new_string'],
        },
      },
    },
    required: ['path'],
  };

  confirmMessage = (args: any) =>
    `Agent wants to apply ${editsOf(args)?.length ?? 0} edit(s) to "${args.path}"`;

  async execute(args: {
    path: string;
    old_string?: string;
    new_string?: string;
    edits?: Array<{ old_string: string; new_string: string }>;
  }): Promise<string> {
    const filePath = args.path;
    const edits = editsOf(args);
    const validatedPath = validatePath(filePath);
    const content = await fs.readFile(validatedPath, 'utf-8');

    const updated = applyEdits(content, edits, filePath);

    // Syntax validation before write
    const validation = await validateSyntax(filePath, updated);
    if (!validation.valid) {
      throw new Error(
        `Syntax validation failed for "${filePath}" after applying edits:\n${validation.error}`,
      );
    }

    await fs.mkdir(path.dirname(validatedPath), { recursive: true });
    await fs.writeFile(validatedPath, updated, 'utf-8');
    return `Applied ${edits.length} edit(s) to "${filePath}"`;
  }
}
