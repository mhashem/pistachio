import * as fs from 'fs/promises';
import * as path from 'path';
import {Tool} from '../types/tools';

const validatePath = (targetPath: string) => {
  const root = process.cwd();
  const resolvedPath = path.resolve(targetPath);
  const relative = path.relative(root, resolvedPath);

  if (relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new Error(`Access denied: Path "${targetPath}" is outside the workspace root.`);
  }
  return resolvedPath;
};

export class ReadFileTool implements Tool {
  name = 'read_file';
  description = 'Read the content of a file.';
  isSafe = true;
  parameters = {
    type: 'object',
    properties: {
      path: {type: 'string', description: 'The path to the file to read.'},
    },
    required: ['path'],
  };

  async execute({path: filePath}: { path: string }): Promise<string> {
    const validatedPath = validatePath(filePath);
    return await fs.readFile(validatedPath, 'utf-8');
  }
}

export class WriteFileTool implements Tool {
  name = 'write_file';
  description = 'Write content to a file.';
  isSafe = false;
  confirmMessage = (args: any) =>
    `Agent wants to write to ${args.path}. Content length: ${args.content?.length || 0} chars.`;
  parameters = {
    type: 'object',
    properties: {
      path: {type: 'string', description: 'The path to the file to write.'},
      content: {type: 'string', description: 'The content to write.'},
    },
    required: ['path', 'content'],
  };

  async execute({path: filePath, content}: { path: string; content: string }): Promise<string> {
    const validatedPath = validatePath(filePath);
    await fs.writeFile(validatedPath, content, 'utf-8');
    return `Successfully wrote to ${filePath}`;
  }
}

export class ListDirectoryTool implements Tool {
  name = 'list_directory';
  description = 'List the files and directories in a directory.';
  isSafe = true;
  parameters = {
    type: 'object',
    properties: {
      path: {type: 'string', description: 'The path to the directory to list.'},
    },
    required: ['path'],
  };

  async execute({path: dirPath}: { path: string }): Promise<string[]> {
    const validatedPath = validatePath(dirPath);
    return await fs.readdir(validatedPath);
  }
}
