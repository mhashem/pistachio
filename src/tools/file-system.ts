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
