import * as fs from 'fs/promises';
import * as path from 'path';
import { Tool } from '../types/tools.js';
import { applyEdits } from '../core/file-utils.js';
import { validateSyntax } from '../core/ast-utils.js';

const validatePath = (targetPath: string): string => {
  const root = process.cwd();
  const resolvedPath = path.resolve(targetPath);
  const relative = path.relative(root, resolvedPath);

  if (relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new Error(`Access denied: "${targetPath}" is outside the workspace root.`);
  }
  return resolvedPath;
};

interface FileEdit {
  path: string;
  edits: Array<{ old_string: string; new_string: string }>;
}

/**
 * Multi-file batch edit tool — applies edits across multiple files atomically.
 * If any file edit fails, no files are written (full rollback).
 */
export class MultiEditTool implements Tool {
  name = 'multi_edit';
  description =
    'Apply edits across multiple files in one atomic operation. ' +
    'If any file edit fails, ALL changes are rolled back — no partial writes. ' +
    'Useful for coordinated refactors that must succeed or fail together.';
  isSafe = false;
  parameters = {
    type: 'object',
    properties: {
      files: {
        type: 'array',
        description: 'Array of file edits to apply atomically.',
        items: {
          type: 'object',
          properties: {
            path: { type: 'string', description: 'Path to the file to edit.' },
            edits: {
              type: 'array',
              description: 'Ordered list of find-and-replace operations for this file.',
              items: {
                type: 'object',
                properties: {
                  old_string: {
                    type: 'string',
                    description: 'Exact text to find.',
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
        },
      },
    },
    required: ['files'],
  };

  confirmMessage = (args: any) => {
    const files = args.files ?? [];
    const totalEdits = files.reduce((sum: number, f: any) => sum + (f.edits?.length ?? 0), 0);
    const paths = files.map((f: any) => f.path).join(', ');
    return `Agent wants to apply ${totalEdits} edit(s) across ${files.length} file(s): ${paths}`;
  };

  async execute({ files }: { files: FileEdit[] }): Promise<string> {
    if (!files || files.length === 0) {
      return 'No files specified for multi_edit.';
    }

    // Phase 1: Read all files and compute edits in memory
    const results: Array<{
      filePath: string;
      validatedPath: string;
      original: string;
      updated: string;
    }> = [];

    for (const file of files) {
      const validatedPath = validatePath(file.path);
      let original: string;
      try {
        original = await fs.readFile(validatedPath, 'utf-8');
      } catch {
        throw new Error(
          `multi_edit failed: could not read "${file.path}". No files were modified.`,
        );
      }

      let updated: string;
      try {
        updated = applyEdits(original, file.edits, file.path);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        throw new Error(`multi_edit failed on "${file.path}": ${msg}. No files were modified.`);
      }

      // Syntax validation
      const validation = await validateSyntax(file.path, updated);
      if (!validation.valid) {
        throw new Error(
          `multi_edit syntax validation failed for "${file.path}":\n${validation.error}\nNo files were modified.`,
        );
      }

      results.push({ filePath: file.path, validatedPath, original, updated });
    }

    // Phase 2: All edits succeeded in memory — write all files
    for (const { validatedPath, updated } of results) {
      await fs.mkdir(path.dirname(validatedPath), { recursive: true });
      await fs.writeFile(validatedPath, updated, 'utf-8');
    }

    const summary = results
      .map(
        (r) =>
          `  "${r.filePath}": ${files.find((f) => f.path === r.filePath)?.edits.length ?? 0} edit(s)`,
      )
      .join('\n');
    return `Successfully applied edits across ${results.length} file(s):\n${summary}`;
  }
}
