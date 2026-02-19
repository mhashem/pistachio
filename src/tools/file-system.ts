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
  description = 'Write content to a file in the workspace.';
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
