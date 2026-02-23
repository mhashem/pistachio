/**
 * S51 — LSP-powered tools.
 *
 * Tools that leverage a running language server for type-aware code intelligence:
 * - lsp_diagnostics — Get errors/warnings for a file
 * - lsp_hover       — Get type info at a position
 * - lsp_definition  — Go to definition of a symbol
 * - lsp_references  — Find all references to a symbol
 */
import * as fs from 'fs/promises';
import * as path from 'path';
import type { Tool } from '../types/tools.js';
import type { LspClient, Diagnostic, Location, Position, Hover } from '../lsp/client.js';
import { SEVERITY_LABELS } from '../lsp/client.js';

// ── Shared helpers ──────────────────────────────────────────────────────────

function fileUri(filePath: string): string {
  const abs = path.isAbsolute(filePath) ? filePath : path.resolve(filePath);
  return `file://${abs}`;
}

function uriToPath(uri: string): string {
  return uri.replace('file://', '');
}

function formatPosition(pos: Position): string {
  return `${pos.line + 1}:${pos.character + 1}`;
}

function formatLocation(loc: Location, workspaceRoot: string): string {
  const absPath = uriToPath(loc.uri);
  const rel = path.relative(workspaceRoot, absPath);
  return `${rel}:${loc.range.start.line + 1}:${loc.range.start.character + 1}`;
}

function formatDiagnostic(d: Diagnostic): string {
  const severity = SEVERITY_LABELS[d.severity ?? 1] ?? 'unknown';
  const pos = formatPosition(d.range.start);
  const source = d.source ? ` [${d.source}]` : '';
  const code = d.code !== undefined ? ` (${d.code})` : '';
  return `${pos} ${severity}${source}${code}: ${d.message}`;
}

function formatHoverContents(contents: Hover['contents']): string {
  if (typeof contents === 'string') return contents;
  if (Array.isArray(contents)) {
    return contents.map((c) => (typeof c === 'string' ? c : c.value)).join('\n\n');
  }
  return contents.value;
}

/**
 * Ensure a file is open in the LSP client.
 * Reads the file content and opens it if not already open.
 */
async function ensureFileOpen(client: LspClient, filePath: string): Promise<string> {
  const uri = fileUri(filePath);
  const content = await fs.readFile(filePath, 'utf-8');
  await client.openFile(uri, content);
  return uri;
}

// ── Ref type for lazy LSP client ────────────────────────────────────────────

export interface LspClientRef {
  current: LspClient | null;
}

// ── LspDiagnosticsTool ──────────────────────────────────────────────────────

export class LspDiagnosticsTool implements Tool {
  name = 'lsp_diagnostics';
  description =
    'Get type errors, warnings, and other diagnostics for a file from the language server. ' +
    'More accurate than running `tsc --noEmit` because it uses the actual language server. ' +
    'Requires a running language server (auto-started if available).';
  isSafe = true;
  parameters = {
    type: 'object',
    properties: {
      path: {
        type: 'string',
        description: 'Path to the file to check for diagnostics.',
      },
    },
    required: ['path'],
  };

  constructor(
    private workspaceRoot: string,
    private lspRef: LspClientRef,
  ) {}

  async execute({ path: filePath }: { path: string }): Promise<string> {
    const client = this.lspRef.current;
    if (!client || !client.isRunning) {
      return 'No language server is running. Use `run_shell_command` with `tsc --noEmit` instead.';
    }

    const absPath = path.isAbsolute(filePath)
      ? filePath
      : path.resolve(this.workspaceRoot, filePath);

    try {
      const uri = await ensureFileOpen(client, absPath);
      const diagnostics = await client.diagnostics(uri);

      if (diagnostics.length === 0) {
        return `No diagnostics for ${path.relative(this.workspaceRoot, absPath)}.`;
      }

      const sorted = [...diagnostics].sort((a, b) => a.range.start.line - b.range.start.line);
      const relPath = path.relative(this.workspaceRoot, absPath);
      const lines = sorted.map((d) => formatDiagnostic(d));

      const errors = sorted.filter((d) => d.severity === 1).length;
      const warnings = sorted.filter((d) => d.severity === 2).length;
      const header = `${relPath}: ${diagnostics.length} diagnostic(s) — ${errors} error(s), ${warnings} warning(s)`;

      return `${header}\n\n${lines.join('\n')}`;
    } catch (err) {
      return `LSP diagnostics error: ${err instanceof Error ? err.message : String(err)}`;
    }
  }
}

// ── LspHoverTool ────────────────────────────────────────────────────────────

export class LspHoverTool implements Tool {
  name = 'lsp_hover';
  description =
    'Get type information and documentation for a symbol at a specific position in a file. ' +
    'Returns the type signature and any JSDoc/TSDoc attached to the symbol.';
  isSafe = true;
  parameters = {
    type: 'object',
    properties: {
      path: {
        type: 'string',
        description: 'Path to the file.',
      },
      line: {
        type: 'number',
        description: 'Line number (1-based).',
      },
      character: {
        type: 'number',
        description: 'Column number (1-based).',
      },
    },
    required: ['path', 'line', 'character'],
  };

  constructor(
    private workspaceRoot: string,
    private lspRef: LspClientRef,
  ) {}

  async execute({
    path: filePath,
    line,
    character,
  }: {
    path: string;
    line: number;
    character: number;
  }): Promise<string> {
    const client = this.lspRef.current;
    if (!client || !client.isRunning) {
      return 'No language server is running.';
    }

    const absPath = path.isAbsolute(filePath)
      ? filePath
      : path.resolve(this.workspaceRoot, filePath);

    try {
      const uri = await ensureFileOpen(client, absPath);
      // Convert from 1-based (user-facing) to 0-based (LSP)
      const position: Position = { line: line - 1, character: character - 1 };
      const hover = await client.hover(uri, position);

      if (!hover) {
        return `No type information at ${path.relative(this.workspaceRoot, absPath)}:${line}:${character}.`;
      }

      const contents = formatHoverContents(hover.contents);
      const relPath = path.relative(this.workspaceRoot, absPath);
      return `Type info at ${relPath}:${line}:${character}:\n\n${contents}`;
    } catch (err) {
      return `LSP hover error: ${err instanceof Error ? err.message : String(err)}`;
    }
  }
}

// ── LspDefinitionTool ───────────────────────────────────────────────────────

export class LspDefinitionTool implements Tool {
  name = 'lsp_definition';
  description =
    'Go to the definition of a symbol at a specific position. ' +
    'Returns the file path and line number where the symbol is defined. ' +
    'More accurate than grep-based search for cross-file navigation.';
  isSafe = true;
  parameters = {
    type: 'object',
    properties: {
      path: {
        type: 'string',
        description: 'Path to the file containing the symbol.',
      },
      line: {
        type: 'number',
        description: 'Line number (1-based).',
      },
      character: {
        type: 'number',
        description: 'Column number (1-based).',
      },
    },
    required: ['path', 'line', 'character'],
  };

  constructor(
    private workspaceRoot: string,
    private lspRef: LspClientRef,
  ) {}

  async execute({
    path: filePath,
    line,
    character,
  }: {
    path: string;
    line: number;
    character: number;
  }): Promise<string> {
    const client = this.lspRef.current;
    if (!client || !client.isRunning) {
      return 'No language server is running. Use `get_symbol_definition` as a fallback.';
    }

    const absPath = path.isAbsolute(filePath)
      ? filePath
      : path.resolve(this.workspaceRoot, filePath);

    try {
      const uri = await ensureFileOpen(client, absPath);
      const position: Position = { line: line - 1, character: character - 1 };
      const locations = await client.definition(uri, position);

      if (locations.length === 0) {
        return `No definition found at ${path.relative(this.workspaceRoot, absPath)}:${line}:${character}.`;
      }

      const results = locations.map((loc) => formatLocation(loc, this.workspaceRoot));
      const relPath = path.relative(this.workspaceRoot, absPath);

      if (results.length === 1) {
        return `Definition of symbol at ${relPath}:${line}:${character}:\n  → ${results[0]}`;
      }

      return `Definitions found for symbol at ${relPath}:${line}:${character}:\n${results.map((r) => `  → ${r}`).join('\n')}`;
    } catch (err) {
      return `LSP definition error: ${err instanceof Error ? err.message : String(err)}`;
    }
  }
}

// ── LspReferencesTool ───────────────────────────────────────────────────────

export class LspReferencesTool implements Tool {
  name = 'lsp_references';
  description =
    'Find all references to a symbol at a specific position across the workspace. ' +
    'Essential for safe refactoring — know every usage before renaming or removing.';
  isSafe = true;
  parameters = {
    type: 'object',
    properties: {
      path: {
        type: 'string',
        description: 'Path to the file containing the symbol.',
      },
      line: {
        type: 'number',
        description: 'Line number (1-based).',
      },
      character: {
        type: 'number',
        description: 'Column number (1-based).',
      },
      include_declaration: {
        type: 'boolean',
        description: 'Include the declaration itself in results. Default: true.',
      },
    },
    required: ['path', 'line', 'character'],
  };

  constructor(
    private workspaceRoot: string,
    private lspRef: LspClientRef,
  ) {}

  async execute({
    path: filePath,
    line,
    character,
    include_declaration = true,
  }: {
    path: string;
    line: number;
    character: number;
    include_declaration?: boolean;
  }): Promise<string> {
    const client = this.lspRef.current;
    if (!client || !client.isRunning) {
      return 'No language server is running. Use `find_references` as a fallback.';
    }

    const absPath = path.isAbsolute(filePath)
      ? filePath
      : path.resolve(this.workspaceRoot, filePath);

    try {
      const uri = await ensureFileOpen(client, absPath);
      const position: Position = { line: line - 1, character: character - 1 };
      const locations = await client.references(uri, position, include_declaration);

      if (locations.length === 0) {
        return `No references found for symbol at ${path.relative(this.workspaceRoot, absPath)}:${line}:${character}.`;
      }

      const results = locations.map((loc) => formatLocation(loc, this.workspaceRoot));
      const relPath = path.relative(this.workspaceRoot, absPath);

      return `${locations.length} reference(s) for symbol at ${relPath}:${line}:${character}:\n${results.map((r) => `  ${r}`).join('\n')}`;
    } catch (err) {
      return `LSP references error: ${err instanceof Error ? err.message : String(err)}`;
    }
  }
}
