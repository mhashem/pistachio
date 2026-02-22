import * as fs from 'fs/promises';
import * as path from 'path';
import ignore from 'ignore';
import { Tool } from '../types/tools.js';

const MAX_SEARCH_RESULTS = 100;
const MAX_LINE_LENGTH = 300;
const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10 MB — skip larger files

const SEARCH_IGNORE = [
  'node_modules',
  '.git',
  'dist',
  '.DS_Store',
  '.agent/logs',
  '.agent/sessions',
];

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

/** Simpler, cleaner glob-to-regex used throughout. */
function makeGlob(pattern: string): RegExp {
  const escaped = pattern
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*\*/g, '\u0000') // placeholder for **
    .replace(/\*/g, '[^/]*')
    .replace(/\?/g, '[^/]')
    .replace(/\u0000/g, '.*'); // restore **
  return new RegExp(`^${escaped}$`);
}

async function loadIgnore(root: string): Promise<ReturnType<typeof ignore>> {
  const ig = ignore();
  ig.add(SEARCH_IGNORE);
  try {
    const gitignoreContent = await fs.readFile(path.join(root, '.gitignore'), 'utf-8');
    ig.add(gitignoreContent);
  } catch {
    // no .gitignore — fine
  }
  return ig;
}

// ---------------------------------------------------------------------------
// SearchFilesTool
// ---------------------------------------------------------------------------

export class SearchFilesTool implements Tool {
  name = 'search_files';
  description =
    'Search for a regex pattern across all files in the workspace. Returns matching lines with file path and line number (file:line:content). Use this to find function definitions, variable usages, TODO comments, error messages, etc. Much faster than reading every file manually.';
  isSafe = true;
  parameters = {
    type: 'object',
    properties: {
      pattern: {
        type: 'string',
        description: 'Search pattern (supports regular expressions). Use .* for wildcard.',
      },
      path: {
        type: 'string',
        description: 'Directory to search in (defaults to workspace root).',
      },
      file_pattern: {
        type: 'string',
        description: 'Optional glob to restrict which files are searched (e.g. "*.ts", "*.json").',
      },
      case_sensitive: {
        type: 'boolean',
        description: 'Case-sensitive search. Defaults to false.',
      },
      context_lines: {
        type: 'number',
        description:
          'Show N lines of context before and after each match (like grep -C). Defaults to 0.',
      },
      output_mode: {
        type: 'string',
        enum: ['content', 'files_only', 'count'],
        description:
          "Output format: 'content' (default) shows matching lines, 'files_only' shows only matching file paths, 'count' shows file paths with match counts.",
      },
      max_results: {
        type: 'number',
        description: 'Maximum number of results to return. Overrides the default limit of 100.',
      },
    },
    required: ['pattern'],
  };

  async execute({
    pattern,
    path: searchPath = '.',
    file_pattern,
    case_sensitive = false,
    context_lines = 0,
    output_mode = 'content',
    max_results,
  }: {
    pattern: string;
    path?: string;
    file_pattern?: string;
    case_sensitive?: boolean;
    context_lines?: number;
    output_mode?: 'content' | 'files_only' | 'count';
    max_results?: number;
  }): Promise<string> {
    const root = process.cwd();
    const basePath = path.resolve(searchPath);
    const resultLimit = max_results != null && max_results > 0 ? max_results : MAX_SEARCH_RESULTS;
    const ctxLines = Math.max(0, Math.floor(context_lines));

    // Build regex
    const flags = case_sensitive ? 'g' : 'gi';
    let regex: RegExp;
    try {
      regex = new RegExp(pattern, flags);
    } catch {
      return `Error: Invalid regex pattern "${pattern}". Use a valid regular expression.`;
    }

    const fileGlob = file_pattern ? makeGlob(file_pattern) : null;
    const ig = await loadIgnore(root);

    // Accumulators for different output modes
    const contentResults: string[] = [];
    const filesSet = new Set<string>();
    const fileCounts = new Map<string, number>();
    let truncated = false;

    const walk = async (dir: string): Promise<void> => {
      if (truncated) return;
      let entries;
      try {
        entries = await fs.readdir(dir, { withFileTypes: true });
      } catch {
        return;
      }

      for (const entry of entries) {
        if (truncated) return;
        const full = path.join(dir, entry.name);
        const rel = path.relative(root, full);

        if (ig.ignores(rel) || ig.ignores(rel + '/')) continue;

        if (entry.isDirectory()) {
          await walk(full);
        } else if (entry.isFile()) {
          if (fileGlob && !fileGlob.test(entry.name)) continue;

          let content: string;
          try {
            const stat = await fs.stat(full);
            if (stat.size > MAX_FILE_SIZE) continue;
            content = await fs.readFile(full, 'utf-8');
          } catch {
            continue; // binary or unreadable — skip
          }

          const lines = content.split('\n');

          if (output_mode === 'files_only') {
            // Just check if any line matches
            for (let ln = 0; ln < lines.length; ln++) {
              regex.lastIndex = 0;
              if (regex.test(lines[ln])) {
                filesSet.add(rel);
                if (filesSet.size >= resultLimit) {
                  truncated = true;
                }
                break; // one match is enough for files_only
              }
            }
          } else if (output_mode === 'count') {
            let count = 0;
            for (let ln = 0; ln < lines.length; ln++) {
              regex.lastIndex = 0;
              if (regex.test(lines[ln])) count++;
            }
            if (count > 0) {
              fileCounts.set(rel, count);
              if (fileCounts.size >= resultLimit) {
                truncated = true;
              }
            }
          } else {
            // output_mode === 'content' (default)
            // Collect matching line indices first for context grouping
            const matchIndices: number[] = [];
            for (let ln = 0; ln < lines.length; ln++) {
              regex.lastIndex = 0;
              if (regex.test(lines[ln])) {
                matchIndices.push(ln);
              }
            }

            if (matchIndices.length === 0) continue;

            if (ctxLines > 0) {
              // Build context groups — merge overlapping ranges
              const groups: { start: number; end: number; matchLines: Set<number> }[] = [];
              for (const idx of matchIndices) {
                const start = Math.max(0, idx - ctxLines);
                const end = Math.min(lines.length - 1, idx + ctxLines);
                const last = groups[groups.length - 1];
                if (last && start <= last.end + 1) {
                  // Merge with previous group
                  last.end = end;
                  last.matchLines.add(idx);
                } else {
                  groups.push({ start, end, matchLines: new Set([idx]) });
                }
              }

              for (let gi = 0; gi < groups.length; gi++) {
                if (truncated) break;
                const g = groups[gi];
                // Add separator between groups within the same file
                if (gi > 0) {
                  contentResults.push('--');
                }
                for (let ln = g.start; ln <= g.end; ln++) {
                  if (truncated) break;
                  const display =
                    lines[ln].length > MAX_LINE_LENGTH
                      ? lines[ln].slice(0, MAX_LINE_LENGTH) + '…'
                      : lines[ln];
                  const sep = g.matchLines.has(ln) ? ':' : '-';
                  contentResults.push(`${rel}${sep}${ln + 1}${sep}${display}`);
                  if (contentResults.length >= resultLimit) {
                    truncated = true;
                  }
                }
              }
            } else {
              // No context — original behavior
              for (const idx of matchIndices) {
                if (truncated) break;
                const display =
                  lines[idx].length > MAX_LINE_LENGTH
                    ? lines[idx].slice(0, MAX_LINE_LENGTH) + '…'
                    : lines[idx];
                contentResults.push(`${rel}:${idx + 1}:${display}`);
                if (contentResults.length >= resultLimit) {
                  truncated = true;
                }
              }
            }
          }
        }
      }
    };

    await walk(basePath);

    // Format output based on mode
    if (output_mode === 'files_only') {
      const fileList = [...filesSet];
      if (fileList.length === 0) return `No matches found for pattern: ${pattern}`;
      const header = truncated
        ? `First ${resultLimit} files (limit reached):\n`
        : `${fileList.length} file${fileList.length !== 1 ? 's' : ''} with matches:\n`;
      return header + fileList.join('\n');
    }

    if (output_mode === 'count') {
      const entries = [...fileCounts.entries()];
      if (entries.length === 0) return `No matches found for pattern: ${pattern}`;
      const totalMatches = entries.reduce((sum, [, c]) => sum + c, 0);
      const header = truncated
        ? `First ${resultLimit} files (limit reached), ${totalMatches} total matches:\n`
        : `${entries.length} file${entries.length !== 1 ? 's' : ''}, ${totalMatches} total match${totalMatches !== 1 ? 'es' : ''}:\n`;
      return header + entries.map(([f, c]) => `${f}:${c}`).join('\n');
    }

    // content mode
    if (contentResults.length === 0) return `No matches found for pattern: ${pattern}`;

    const header = truncated
      ? `First ${resultLimit} results (limit reached):\n`
      : `${contentResults.length} result${contentResults.length !== 1 ? 's' : ''} found:\n`;

    return header + contentResults.join('\n');
  }
}

// ---------------------------------------------------------------------------
// FindFilesTool
// ---------------------------------------------------------------------------

export class FindFilesTool implements Tool {
  name = 'find_files';
  description =
    'Find files in the workspace by name or glob pattern. Supports wildcards: * (any chars except /), ** (any path depth), ? (single char). Examples: "**/*.ts" finds all TypeScript files, "src/**/index.*" finds all index files in src.';
  isSafe = true;
  parameters = {
    type: 'object',
    properties: {
      pattern: {
        type: 'string',
        description:
          'Glob pattern to match against relative file paths (e.g. "**/*.ts", "src/*.json").',
      },
      path: {
        type: 'string',
        description: 'Directory to search in (defaults to workspace root).',
      },
    },
    required: ['pattern'],
  };

  async execute({
    pattern,
    path: searchPath = '.',
  }: {
    pattern: string;
    path?: string;
  }): Promise<string> {
    const root = process.cwd();
    const basePath = path.resolve(searchPath);
    const glob = makeGlob(pattern);
    const ig = await loadIgnore(root);

    const matches: string[] = [];
    const MAX_FIND_RESULTS = 500;

    const walk = async (dir: string): Promise<void> => {
      if (matches.length >= MAX_FIND_RESULTS) return;
      let entries;
      try {
        entries = await fs.readdir(dir, { withFileTypes: true });
      } catch {
        return;
      }

      for (const entry of entries) {
        if (matches.length >= MAX_FIND_RESULTS) return;
        const full = path.join(dir, entry.name);
        const rel = path.relative(root, full);

        if (ig.ignores(rel) || ig.ignores(rel + '/')) continue;

        if (entry.isDirectory()) {
          await walk(full);
        } else if (entry.isFile()) {
          if (glob.test(rel)) matches.push(rel);
        }
      }
    };

    await walk(basePath);

    if (matches.length === 0) return `No files found matching: ${pattern}`;

    const header =
      matches.length >= MAX_FIND_RESULTS
        ? `First ${MAX_FIND_RESULTS} matches (limit reached):\n`
        : `${matches.length} file${matches.length !== 1 ? 's' : ''} found:\n`;

    return header + matches.join('\n');
  }
}
