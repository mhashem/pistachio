import * as fs from 'fs/promises';
import * as path from 'path';
import { Tool } from '../types/tools.js';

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

export class WriteFileTool implements Tool {
  name = 'write_file';
  description =
    'Write (or overwrite) a file in the workspace. For small targeted changes prefer patch_file to avoid rewriting the entire file.';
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

/**
 * Surgical find-and-replace — preferred over write_file for targeted edits.
 *
 * Fails if old_content is not found (prevents silent no-ops) or appears more
 * than once (prevents ambiguous replacement). Always read the file first to
 * confirm the exact text before calling this tool.
 */
export class PatchFileTool implements Tool {
  name = 'patch_file';
  description =
    'Apply a surgical find-and-replace to a file. old_content must match the existing text EXACTLY (including whitespace and newlines). The operation fails if old_content is not found or appears more than once. Preferred over write_file for targeted edits since it preserves surrounding code.';
  isSafe = false;
  parameters = {
    type: 'object',
    properties: {
      path: { type: 'string', description: 'Path to the file to patch.' },
      old_content: {
        type: 'string',
        description: 'The exact text to find and replace. Must match character-for-character.',
      },
      new_content: {
        type: 'string',
        description: 'The replacement text.',
      },
    },
    required: ['path', 'old_content', 'new_content'],
  };

  confirmMessage = (args: any) => {
    const lines = String(args.old_content ?? '').split('\n').length;
    return `Agent wants to patch "${args.path}" — replacing ~${lines} line${lines !== 1 ? 's' : ''}`;
  };

  async execute({
    path: filePath,
    old_content,
    new_content,
  }: {
    path: string;
    old_content: string;
    new_content: string;
  }): Promise<string> {
    const validatedPath = validatePath(filePath);
    const content = await fs.readFile(validatedPath, 'utf-8');

    if (!content.includes(old_content)) {
      return (
        `Error: old_content not found in "${filePath}". ` +
        `The file may have changed since you last read it — read it again before patching.`
      );
    }

    const occurrences = content.split(old_content).length - 1;
    if (occurrences > 1) {
      return (
        `Error: old_content appears ${occurrences} times in "${filePath}". ` +
        `Provide more surrounding context to make the match unique.`
      );
    }

    await fs.mkdir(path.dirname(validatedPath), { recursive: true });
    await fs.writeFile(validatedPath, content.replace(old_content, new_content), 'utf-8');
    return `Successfully patched "${filePath}"`;
  }
}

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
        description:
          'Content string to diff against path_a. Mutually exclusive with path_b.',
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
    edits: Array<{ old_string: string; new_string: string }>;
  }): Promise<string> {
    const validatedPath = validatePath(filePath);
    let content = await fs.readFile(validatedPath, 'utf-8');

    // Apply edits sequentially; fail-fast on first mismatch (before writing)
    for (let i = 0; i < edits.length; i++) {
      const { old_string, new_string } = edits[i];
      if (!content.includes(old_string)) {
        throw new Error(
          `Edit ${i + 1}/${edits.length}: old_string not found in "${filePath}".\n` +
            `Expected:\n${old_string.slice(0, 200)}`,
        );
      }
      content = content.replace(old_string, new_string);
    }

    await fs.mkdir(path.dirname(validatedPath), { recursive: true });
    await fs.writeFile(validatedPath, content, 'utf-8');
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
