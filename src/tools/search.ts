import * as fs from 'fs/promises';
import * as path from 'path';
import ignore from 'ignore';
import {Tool} from '../types/tools.js';

const MAX_SEARCH_RESULTS = 100;
const MAX_LINE_LENGTH = 300;
const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10 MB — skip larger files

const SEARCH_IGNORE = ['node_modules', '.git', 'dist', '.DS_Store', '.agent/logs', '.agent/sessions'];

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

/** Convert a simple glob pattern to a RegExp. Supports * ? ** */
function globToRegex(pattern: string): RegExp {
  let src = '';
  let i = 0;
  while (i < pattern.length) {
    const ch = pattern[i];
    if (ch === '*' && pattern[i + 1] === '*') {
      src += pattern[i + 2] === '/' ? '(?:[^/]+/)*)' : '.*';
      i += pattern[i + 2] === '/' ? 3 : 2;
      if (src.endsWith(')')) src = src.slice(0, -1); // tidy the optional group
      // simplified: ** → .*
      src = src.slice(0, -2) + '.*';
      i = i; // already advanced
    } else if (ch === '*') {
      src += '[^/]*';
      i++;
    } else if (ch === '?') {
      src += '[^/]';
      i++;
    } else if ('.+^${}()|[]\\'.includes(ch)) {
      src += '\\' + ch;
      i++;
    } else {
      src += ch;
      i++;
    }
  }
  return new RegExp(`^${src}$`);
}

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
    },
    required: ['pattern'],
  };

  async execute({
    pattern,
    path: searchPath = '.',
    file_pattern,
    case_sensitive = false,
  }: {
    pattern: string;
    path?: string;
    file_pattern?: string;
    case_sensitive?: boolean;
  }): Promise<string> {
    const root = process.cwd();
    const basePath = path.resolve(searchPath);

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

    const results: string[] = [];
    let truncated = false;

    const walk = async (dir: string): Promise<void> => {
      if (truncated) return;
      let entries;
      try {
        entries = await fs.readdir(dir, {withFileTypes: true});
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
          for (let ln = 0; ln < lines.length; ln++) {
            regex.lastIndex = 0;
            if (regex.test(lines[ln])) {
              const display =
                lines[ln].length > MAX_LINE_LENGTH
                  ? lines[ln].slice(0, MAX_LINE_LENGTH) + '…'
                  : lines[ln];
              results.push(`${rel}:${ln + 1}:${display}`);
              if (results.length >= MAX_SEARCH_RESULTS) {
                truncated = true;
                break;
              }
            }
          }
        }
      }
    };

    await walk(basePath);

    if (results.length === 0) return `No matches found for pattern: ${pattern}`;

    const header = truncated
      ? `First ${MAX_SEARCH_RESULTS} matches (result limit reached):\n`
      : `${results.length} match${results.length !== 1 ? 'es' : ''} found:\n`;

    return header + results.join('\n');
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
        description: 'Glob pattern to match against relative file paths (e.g. "**/*.ts", "src/*.json").',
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
        entries = await fs.readdir(dir, {withFileTypes: true});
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
