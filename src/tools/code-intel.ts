/**
 * Code Intelligence tools — Sprint 27 (v0.8.1).
 *
 * get_symbol_definition — find where a function/class/etc is defined.
 * find_references       — find all usages of a symbol across the workspace.
 *
 * Both are safe (read-only) and require no HITL.
 */
import * as fs from 'fs/promises';
import * as path from 'path';
import type { Tool } from '../types/tools.js';
import type { CodebaseIndexer } from '../core/indexer/index.js';
import { SearchFilesTool } from './search.js';

// ── Helpers ───────────────────────────────────────────────────────────────────

/** Escape a string for use inside a RegExp literal. */
function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Read a line range from a file (1-based, inclusive).
 * Returns the matched lines as a string. Never throws.
 */
async function readFileLines(filePath: string, startLine: number, endLine: number): Promise<string> {
  try {
    const content = await fs.readFile(filePath, 'utf-8');
    const lines = content.split('\n');
    return lines.slice(startLine - 1, endLine).join('\n');
  } catch {
    return '(could not read file)';
  }
}

// ── GetSymbolDefinitionTool ───────────────────────────────────────────────────

const VALID_KINDS = new Set(['function', 'class', 'interface', 'type', 'method', 'variable', 'any']);

export class GetSymbolDefinitionTool implements Tool {
  name = 'get_symbol_definition';
  description =
    'Find where a function, class, interface, type, or method is defined. ' +
    'Returns the file path, line number, and up to 30 lines of context. ' +
    'Use this instead of search_files + read_file when you need a specific symbol definition.';
  isSafe = true;
  parameters = {
    type: 'object',
    properties: {
      symbol: {
        type: 'string',
        description: 'Symbol name to look up (exact or partial match).',
      },
      kind: {
        type: 'string',
        enum: ['function', 'class', 'interface', 'type', 'method', 'variable', 'any'],
        description: 'Narrow by declaration kind. Default: "any".',
      },
    },
    required: ['symbol'],
  };

  constructor(
    private workspaceRoot: string,
    private indexer: CodebaseIndexer,
    private workspaceFiles: string[],
  ) {}

  async execute({
    symbol,
    kind = 'any',
  }: {
    symbol: string;
    kind?: string;
  }): Promise<string> {
    if (!symbol.trim()) return 'Error: symbol must be a non-empty string.';
    const resolvedKind = VALID_KINDS.has(kind) ? kind : 'any';

    const fileMaps = await this.indexer.getFileMaps(this.workspaceRoot, this.workspaceFiles);

    const matches: Array<{ filePath: string; relPath: string; line: number; signature: string }> = [];

    for (const fm of fileMaps) {
      for (const sym of fm.symbols) {
        if (resolvedKind !== 'any' && sym.kind !== resolvedKind) continue;
        if (sym.name !== symbol && !sym.name.includes(symbol)) continue;
        matches.push({
          filePath: path.join(this.workspaceRoot, fm.path),
          relPath: fm.path,
          line: sym.line,
          signature: sym.signature,
        });
      }
    }

    if (matches.length === 0) {
      return `No definition found for "${symbol}"${resolvedKind !== 'any' ? ` (kind: ${resolvedKind})` : ''}.`;
    }

    const results: string[] = [];
    for (const match of matches.slice(0, 5)) {
      const context = await readFileLines(match.filePath, match.line, match.line + 29);
      results.push(
        `\`${match.relPath}\` line ${match.line}:\n\`\`\`\n${context}\n\`\`\``,
      );
    }

    const header =
      matches.length > 5
        ? `Found ${matches.length} matches (showing first 5):\n\n`
        : `Found ${matches.length} match${matches.length !== 1 ? 'es' : ''}:\n\n`;

    return header + results.join('\n\n---\n\n');
  }
}

// ── FindReferencesTool ────────────────────────────────────────────────────────

export class FindReferencesTool implements Tool {
  name = 'find_references';
  description =
    'Find all usages of a symbol across the workspace. ' +
    'Returns file paths and line numbers in file:line:content format. ' +
    'Less precise than an LSP but works without a language server.';
  isSafe = true;
  parameters = {
    type: 'object',
    properties: {
      symbol: {
        type: 'string',
        description: 'Symbol name to search for.',
      },
      whole_word: {
        type: 'boolean',
        description: 'Match whole word only. Default: true.',
      },
    },
    required: ['symbol'],
  };

  constructor(private workspaceRoot: string) {}

  async execute({
    symbol,
    whole_word = true,
  }: {
    symbol: string;
    whole_word?: boolean;
  }): Promise<string> {
    if (!symbol.trim()) return 'Error: symbol must be a non-empty string.';

    const escaped = escapeRegex(symbol);
    const pattern = whole_word ? `\\b${escaped}\\b` : escaped;

    const searcher = new SearchFilesTool();
    return searcher.execute({ pattern });
  }
}
