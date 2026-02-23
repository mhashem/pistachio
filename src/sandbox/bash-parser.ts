/**
 * S47 — Bash command parser for safety analysis.
 *
 * Two-tier approach:
 *   1. Tree-sitter-bash AST (when WASM available) — precise, handles all edge cases
 *   2. Regex-based chain splitting (fallback) — covers 90%+ of real-world cases
 *
 * The parser extracts individual commands from complex shell expressions:
 * pipes (`|`), chains (`&&`, `||`, `;`), subshells (`(...)`), and
 * command substitutions (`$(...)`), enabling per-command destructive analysis.
 */

import { logger } from '../core/logger.js';

// ── Types ────────────────────────────────────────────────────────────────────

export interface ExtractedCommand {
  /** The raw text of this individual command (trimmed) */
  text: string;
  /** 1-based position in the chain */
  position: number;
  /** Total commands in the top-level chain */
  total: number;
  /** Connector to the next command: |, &&, ||, ;, or null for last */
  connector: string | null;
  /** Whether this command is inside a subshell, command substitution, or backticks */
  nested: boolean;
}

// ── Tree-sitter integration (optional) ───────────────────────────────────────

let tsParser: any = null;
let tsBashLang: any = null;
let tsAvailable: boolean | null = null;

/**
 * Try to initialize tree-sitter with bash grammar WASM.
 * The WASM file is searched in common locations.
 * Result is cached — only runs once.
 */
export async function initTreeSitter(wasmPath?: string): Promise<boolean> {
  if (tsAvailable !== null) return tsAvailable;

  try {
    const ParserMod: any = await import('web-tree-sitter');
    const Parser = ParserMod.default;
    await Parser.init();
    tsParser = new Parser();

    // Search for tree-sitter-bash.wasm
    const path = await import('path');
    const fs = await import('fs');

    const searchPaths = wasmPath
      ? [wasmPath]
      : [
          path.resolve('node_modules/tree-sitter-bash/tree-sitter-bash.wasm'),
          path.resolve('wasm/tree-sitter-bash.wasm'),
          path.resolve('data/tree-sitter-bash.wasm'),
        ];

    let foundPath: string | null = null;
    for (const p of searchPaths) {
      if (fs.existsSync(p)) {
        foundPath = p;
        break;
      }
    }

    if (!foundPath) {
      logger.debug('tree-sitter-bash.wasm not found — using regex fallback');
      tsAvailable = false;
      return false;
    }

    tsBashLang = await Parser.Language.load(foundPath);
    tsParser.setLanguage(tsBashLang);
    tsAvailable = true;
    logger.debug('Tree-sitter bash parser initialized');
    return true;
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    logger.debug(`Tree-sitter bash init failed: ${msg}`);
    tsAvailable = false;
    return false;
  }
}

/**
 * Reset the tree-sitter availability cache (for testing).
 */
export function resetTreeSitterCache(): void {
  tsAvailable = null;
  tsParser = null;
  tsBashLang = null;
}

// ── Tree-sitter AST extraction ───────────────────────────────────────────────

/**
 * Extract commands from tree-sitter AST.
 * Walks the tree recursively to find all `command` nodes.
 */
function extractFromAST(node: any, nested: boolean = false): { text: string; nested: boolean }[] {
  const results: { text: string; nested: boolean }[] = [];

  const type: string = node.type;

  if (type === 'command' || type === 'declaration_command') {
    results.push({ text: node.text.trim(), nested });
    return results;
  }

  // Subshells and command substitutions — recurse with nested=true
  if (type === 'subshell' || type === 'command_substitution') {
    for (let i = 0; i < node.childCount; i++) {
      results.push(...extractFromAST(node.child(i), true));
    }
    return results;
  }

  // All other nodes — recurse with same nesting level
  for (let i = 0; i < node.childCount; i++) {
    results.push(...extractFromAST(node.child(i), nested));
  }

  return results;
}

/**
 * Parse a command string using tree-sitter and extract all individual commands.
 */
function parseWithTreeSitter(command: string): ExtractedCommand[] | null {
  if (!tsParser || !tsBashLang) return null;

  try {
    const tree = tsParser.parse(command);
    const raw = extractFromAST(tree.rootNode);

    if (raw.length === 0) return null;

    return raw.map((r, i) => ({
      text: r.text,
      position: i + 1,
      total: raw.length,
      connector: i < raw.length - 1 ? '&&' : null, // simplified; real connector from AST context
      nested: r.nested,
    }));
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    logger.debug(`Tree-sitter parse failed: ${msg}`);
    return null;
  }
}

// ── Regex-based chain splitting ──────────────────────────────────────────────

/**
 * Split a command string into individual commands by tracking quote/escape state.
 * Handles: ;  &&  ||  |  — while respecting quotes, escapes, and nesting.
 */
export function splitChainedCommands(command: string): ExtractedCommand[] {
  const segments: { text: string; connector: string | null }[] = [];

  let current = '';
  let inSingleQuote = false;
  let inDoubleQuote = false;
  let inBacktick = false;
  let parenDepth = 0;
  let braceDepth = 0;

  for (let i = 0; i < command.length; i++) {
    const ch = command[i];
    const next = i + 1 < command.length ? command[i + 1] : '';

    // Backslash escape — include the next char verbatim
    if (ch === '\\' && !inSingleQuote) {
      current += ch;
      if (i + 1 < command.length) {
        current += command[i + 1];
        i++;
      }
      continue;
    }

    // Quote state tracking
    if (ch === "'" && !inDoubleQuote && !inBacktick) {
      inSingleQuote = !inSingleQuote;
      current += ch;
      continue;
    }
    if (ch === '"' && !inSingleQuote && !inBacktick) {
      inDoubleQuote = !inDoubleQuote;
      current += ch;
      continue;
    }
    if (ch === '`' && !inSingleQuote && !inDoubleQuote) {
      inBacktick = !inBacktick;
      current += ch;
      continue;
    }

    // Inside quotes — consume verbatim
    if (inSingleQuote || inDoubleQuote || inBacktick) {
      current += ch;
      continue;
    }

    // Nesting depth tracking — handle $( as a unit to avoid double-incrementing
    if (ch === '$' && next === '(') {
      parenDepth++;
      current += '$(';
      i++; // skip the '(' — already consumed
      continue;
    }
    if (ch === '(') {
      parenDepth++;
      current += ch;
      continue;
    }
    if (ch === ')') {
      parenDepth = Math.max(0, parenDepth - 1);
      current += ch;
      continue;
    }
    if (ch === '{') {
      braceDepth++;
      current += ch;
      continue;
    }
    if (ch === '}') {
      braceDepth = Math.max(0, braceDepth - 1);
      current += ch;
      continue;
    }

    // Only split at the top level (not inside subshells/braces)
    if (parenDepth > 0 || braceDepth > 0) {
      current += ch;
      continue;
    }

    // Operator detection (order matters: && before &, || before |)
    if (ch === '&' && next === '&') {
      if (current.trim()) segments.push({ text: current.trim(), connector: '&&' });
      current = '';
      i++; // skip second &
      continue;
    }
    if (ch === '|' && next === '|') {
      if (current.trim()) segments.push({ text: current.trim(), connector: '||' });
      current = '';
      i++; // skip second |
      continue;
    }
    if (ch === '|') {
      if (current.trim()) segments.push({ text: current.trim(), connector: '|' });
      current = '';
      continue;
    }
    if (ch === ';') {
      if (current.trim()) segments.push({ text: current.trim(), connector: ';' });
      current = '';
      continue;
    }

    current += ch;
  }

  // Push the final segment
  const trimmed = current.trim();
  if (trimmed) {
    segments.push({ text: trimmed, connector: null });
  }

  // Assign positions
  return segments.map((s, i) => ({
    text: s.text,
    position: i + 1,
    total: segments.length,
    connector: s.connector,
    nested: false,
  }));
}

/**
 * Extract commands from nested constructs: $(...), `...`, and (...) subshells.
 * Uses parenthesis-aware extraction (not simple regex).
 */
export function extractNestedCommands(command: string): ExtractedCommand[] {
  const nested: ExtractedCommand[] = [];

  // Extract $(...) command substitutions with proper nesting
  let i = 0;
  while (i < command.length) {
    // Skip single-quoted strings entirely
    if (command[i] === "'") {
      i++;
      while (i < command.length && command[i] !== "'") i++;
      i++;
      continue;
    }

    // Skip escaped characters
    if (command[i] === '\\') {
      i += 2;
      continue;
    }

    // Match $( for command substitution
    if (command[i] === '$' && i + 1 < command.length && command[i + 1] === '(') {
      const inner = extractParenContent(command, i + 1);
      if (inner) {
        const innerCommands = splitChainedCommands(inner);
        for (const cmd of innerCommands) {
          nested.push({ ...cmd, nested: true });
        }
        // Also recurse for deeper nesting
        nested.push(...extractNestedCommands(inner));
        i += inner.length + 3; // $( + content + )
        continue;
      }
    }

    // Match backtick command substitution
    if (command[i] === '`') {
      const end = command.indexOf('`', i + 1);
      if (end !== -1) {
        const inner = command.slice(i + 1, end);
        const innerCommands = splitChainedCommands(inner);
        for (const cmd of innerCommands) {
          nested.push({ ...cmd, nested: true });
        }
        i = end + 1;
        continue;
      }
    }

    i++;
  }

  return nested;
}

/**
 * Extract content within balanced parentheses starting at position `start`.
 * `command[start]` must be '('. Returns the content between parens, or null.
 */
function extractParenContent(command: string, start: number): string | null {
  if (command[start] !== '(') return null;

  let depth = 1;
  let i = start + 1;
  while (i < command.length && depth > 0) {
    if (command[i] === '\\') {
      i += 2;
      continue;
    }
    if (command[i] === '(') depth++;
    if (command[i] === ')') depth--;
    if (depth > 0) i++;
  }

  if (depth !== 0) return null;
  return command.slice(start + 1, i);
}

// ── Public API ───────────────────────────────────────────────────────────────

/**
 * Parse a shell command and extract all individual commands — both top-level
 * chain segments and commands inside subshells/command substitutions.
 *
 * Tries tree-sitter first (if initialized), falls back to regex splitter.
 */
export async function extractAllCommands(command: string): Promise<ExtractedCommand[]> {
  // Try tree-sitter first
  if (tsAvailable) {
    const tsResult = parseWithTreeSitter(command);
    if (tsResult && tsResult.length > 0) {
      return tsResult;
    }
    logger.debug('Tree-sitter parse returned empty — falling back to regex');
  }

  // Regex fallback (primary engine when tree-sitter unavailable)
  return extractAllCommandsSync(command);
}

/**
 * Synchronous version — uses regex splitter only. Suitable for hot paths
 * that cannot await tree-sitter initialization.
 */
export function extractAllCommandsSync(command: string): ExtractedCommand[] {
  const topLevel = splitChainedCommands(command);
  const nested = extractNestedCommands(command);

  // Combine, deduplicating by text
  const seen = new Set<string>();
  const all: ExtractedCommand[] = [];

  for (const cmd of topLevel) {
    if (!seen.has(cmd.text)) {
      seen.add(cmd.text);
      all.push(cmd);
    }
  }
  for (const cmd of nested) {
    if (!seen.has(cmd.text)) {
      seen.add(cmd.text);
      all.push(cmd);
    }
  }

  return all;
}

/**
 * Get the base command name from a command string.
 * Handles: `sudo rm`, `env VAR=x cmd`, `nice -n 5 cmd`, variable assignments.
 */
export function getCommandName(commandText: string): string {
  let text = commandText.trim();

  // Strip common prefixes iteratively (handles `sudo env VAR=x cmd`)
  let changed = true;
  while (changed) {
    changed = false;

    // Strip leading variable assignments (VAR=value ...)
    const varMatch = text.match(/^(\w+=\S*\s+)+/);
    if (varMatch) {
      text = text.slice(varMatch[0].length);
      changed = true;
    }

    // Strip env — consumes `env`, then any -flags and VAR=val args before the actual command
    const envMatch = text.match(/^env\b\s+((-\w+\s+)*(\w+=\S+\s+)*)/);
    if (envMatch) {
      text = text.slice(4).trimStart(); // strip 'env '
      // Now strip flags (-i, -u, etc.) and VAR=val arguments
      text = text.replace(/^((-\w+\s+)*(\w+=\S+\s+)*)/, '');
      changed = true;
      continue;
    }

    // Strip other simple prefixes (sudo, nice, nohup, time, etc.)
    const prefixes = ['sudo', 'nice', 'nohup', 'time', 'strace', 'xargs'];
    for (const prefix of prefixes) {
      const re = new RegExp(`^${prefix}\\b\\s+(-[\\w=]+\\s+)*`);
      if (re.test(text)) {
        text = text.replace(re, '');
        changed = true;
        break;
      }
    }
  }

  text = text.trim();

  // Extract the first word as the command name
  const match = text.match(/^([\w./-]+)/);
  return match ? match[1] : text.split(/\s/)[0] || '';
}
