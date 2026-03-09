import * as fs from 'fs/promises';
import * as path from 'path';
import { Tool } from '../types/tools.js';
import { applyEdits } from '../core/file-utils.js';
import { validateSyntax } from '../core/ast-utils.js';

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

// ---------------------------------------------------------------------------
// Existing tools
// ---------------------------------------------------------------------------

export class ReadFileTool implements Tool {
  name = 'read_file';
  description = 'Read the content of a file in the workspace.';
  isSafe = true;
  parameters = {
    type: 'object',
    properties: {
      path: { type: 'string', description: 'The path to the file to read.' },
    },
    required: ['path'],
  };

  async execute({ path: filePath }: { path: string }): Promise<string> {
    const validatedPath = validatePath(filePath);
    return await fs.readFile(validatedPath, 'utf-8');
  }
}

export class ReadFileWindowTool implements Tool {
  name = 'read_file_window';
  description =
    'Read a specific line range from a file. Use get_file_info first to check the total line count, ' +
    'then page through only the section you need. Lines are 1-indexed. ' +
    'Output includes a header showing the range and line numbers prefixed to each line.';
  isSafe = true;
  parameters = {
    type: 'object',
    properties: {
      path: { type: 'string', description: 'Path to the file to read.' },
      start_line: {
        type: 'number',
        description: 'First line to read (1-indexed, inclusive).',
      },
      end_line: {
        type: 'number',
        description: 'Last line to read (1-indexed, inclusive). Omit to read to end of file.',
      },
    },
    required: ['path', 'start_line'],
  };

  async execute({
    path: filePath,
    start_line,
    end_line,
  }: {
    path: string;
    start_line: number;
    end_line?: number;
  }): Promise<string> {
    const validatedPath = validatePath(filePath);
    const content = await fs.readFile(validatedPath, 'utf-8');
    const lines = content.split('\n');
    const total = lines.length;

    const startIdx = Math.max(0, start_line - 1);
    const endIdx = end_line !== undefined ? Math.min(end_line, total) : total;

    if (startIdx >= total) {
      return `Error: start_line ${start_line} exceeds file length (${total} lines).`;
    }

    const slice = lines.slice(startIdx, endIdx);
    const header = `[Lines ${startIdx + 1}–${endIdx} of ${total}]`;
    const numbered = slice
      .map((l, i) => `${String(startIdx + i + 1).padStart(4, ' ')}: ${l}`)
      .join('\n');
    return `${header}\n${numbered}`;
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

// ---------------------------------------------------------------------------
// New tools
// ---------------------------------------------------------------------------

export class CreateDirectoryTool implements Tool {
  name = 'create_directory';
  description = 'Create a directory (and any missing parent directories) in the workspace.';
  isSafe = false;
  parameters = {
    type: 'object',
    properties: {
      path: { type: 'string', description: 'Directory path to create.' },
    },
    required: ['path'],
  };

  confirmMessage = (args: any) => `Agent wants to create directory "${args.path}"`;

  async execute({ path: dirPath }: { path: string }): Promise<string> {
    const validatedPath = validatePath(dirPath);
    await fs.mkdir(validatedPath, { recursive: true });
    return `Created directory "${dirPath}"`;
  }
}

export class MoveFileTool implements Tool {
  name = 'move_file';
  description =
    'Move or rename a file or directory within the workspace. Creates the destination parent directory if it does not exist.';
  isSafe = false;
  parameters = {
    type: 'object',
    properties: {
      source: { type: 'string', description: 'Current path of the file or directory.' },
      destination: { type: 'string', description: 'Target path after the move.' },
    },
    required: ['source', 'destination'],
  };

  confirmMessage = (args: any) => `Agent wants to move "${args.source}" → "${args.destination}"`;

  async execute({ source, destination }: { source: string; destination: string }): Promise<string> {
    const srcPath = validatePath(source);
    const destPath = validatePath(destination);
    await fs.mkdir(path.dirname(destPath), { recursive: true });
    await fs.rename(srcPath, destPath);
    return `Moved "${source}" → "${destination}"`;
  }
}

export class DeleteFileTool implements Tool {
  name = 'delete_file';
  description =
    'Delete a single file from the workspace. Refuses to delete directories — use the shell for that. This action cannot be undone.';
  isSafe = false;
  parameters = {
    type: 'object',
    properties: {
      path: { type: 'string', description: 'Path to the file to delete.' },
    },
    required: ['path'],
  };

  confirmMessage = (args: any) => `Agent wants to permanently DELETE "${args.path}"`;

  async execute({ path: filePath }: { path: string }): Promise<string> {
    const validatedPath = validatePath(filePath);
    const stat = await fs.stat(validatedPath);
    if (stat.isDirectory()) {
      return `Error: "${filePath}" is a directory. delete_file only deletes files. Use run_shell_command with "rm -rf" (with caution) for directories.`;
    }
    await fs.unlink(validatedPath);
    return `Deleted "${filePath}"`;
  }
}

export class DiffFilesTool implements Tool {
  name = 'diff_files';
  description =
    'Produce a unified diff between two files, or between a file and provided content. ' +
    'Use before applying edits to preview changes, or to compare two file versions. ' +
    'Returns standard unified diff format, or "(no differences)" if files are identical.';
  isSafe = true;
  parameters = {
    type: 'object',
    properties: {
      path_a: {
        type: 'string',
        description: 'First file path (required).',
      },
      path_b: {
        type: 'string',
        description: 'Second file path to compare against. Mutually exclusive with content_b.',
      },
      content_b: {
        type: 'string',
        description: 'Content string to diff against path_a. Mutually exclusive with path_b.',
      },
      context_lines: {
        type: 'number',
        description: 'Lines of context around each change (default 3).',
      },
    },
    required: ['path_a'],
  };

  async execute({
    path_a,
    path_b,
    content_b,
    context_lines = 3,
  }: {
    path_a: string;
    path_b?: string;
    content_b?: string;
    context_lines?: number;
  }): Promise<string> {
    const textA = await fs.readFile(validatePath(path_a), 'utf-8');
    const textB = path_b ? await fs.readFile(validatePath(path_b), 'utf-8') : (content_b ?? '');
    const label = path_b ?? '<content>';
    if (textA === textB) return '(no differences)';
    const { createPatch } = await import('diff');
    return createPatch(path_a, textA, textB, path_a, label, { context: context_lines });
  }
}

export class EditFileTool implements Tool {
  name = 'edit_file';
  description =
    'Apply multiple targeted string replacements to a file in one atomic operation. ' +
    'Edits are applied in order — each edit sees the result of previous ones. ' +
    'Fails with a clear error if any old_string is not found; the file is NOT modified on failure. ' +
    'Prefer this over multiple patch_file calls when making several changes to the same file.';
  isSafe = false;
  parameters = {
    type: 'object',
    properties: {
      path: { type: 'string', description: 'Path to the file to edit.' },
      edits: {
        type: 'array',
        description: 'Ordered list of find-and-replace operations.',
        items: {
          type: 'object',
          properties: {
            old_string: {
              type: 'string',
              description:
                'Exact text to find. Include enough surrounding context to make it unique in the file.',
            },
            new_string: {
              type: 'string',
              description: 'Replacement text.',
            },
            line_hint: {
              type: 'number',
              description:
                'Optional line number hint for faster matching. Search starts ±30 lines from this position.',
            },
          },
          required: ['old_string', 'new_string'],
        },
      },
    },
    required: ['path', 'edits'],
  };

  confirmMessage = (args: any) =>
    `Agent wants to apply ${args.edits?.length ?? 0} edit(s) to "${args.path}"`;

  async execute({
    path: filePath,
    edits,
  }: {
    path: string;
    edits: Array<{ old_string: string; new_string: string; line_hint?: number }>;
  }): Promise<string> {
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

export class GetFileInfoTool implements Tool {
  name = 'get_file_info';
  description =
    'Get metadata about a file or directory: type, size in bytes, line count (files only), and last-modified timestamp. Use this before reading a large file to decide whether to read it in full.';
  isSafe = true;
  parameters = {
    type: 'object',
    properties: {
      path: { type: 'string', description: 'Path to the file or directory.' },
    },
    required: ['path'],
  };

  async execute({ path: targetPath }: { path: string }): Promise<string> {
    const validatedPath = validatePath(targetPath);
    const stat = await fs.stat(validatedPath);

    let lines: number | null = null;
    if (stat.isFile()) {
      try {
        const content = await fs.readFile(validatedPath, 'utf-8');
        lines = content.split('\n').length;
      } catch {
        // binary or unreadable — leave null
      }
    }

    return JSON.stringify(
      {
        path: targetPath,
        type: stat.isDirectory() ? 'directory' : 'file',
        size: stat.size,
        lines,
        modified: stat.mtime.toISOString(),
      },
      null,
      2,
    );
  }
}
