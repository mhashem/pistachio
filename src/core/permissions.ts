/**
 * Granular permission system — allow/deny/ask rules with glob patterns.
 *
 * Rules are loaded from:
 *   1. ~/.config/pistachio/permissions.json (global)
 *   2. .agent/permissions.json (project-level)
 *
 * Evaluation order: deny → ask → allow (deny always wins).
 * If no rule matches, falls back to the tool's isSafe property.
 */

import { readFileSync, existsSync } from 'fs';
import * as path from 'path';
import { logger } from './logger.js';

export type PermissionDecision = 'allow' | 'deny' | 'ask';

export interface PermissionRule {
  /** Glob pattern: "ToolName" or "ToolName(pattern)" e.g. "Bash(npm test *)" */
  pattern: string;
}

export interface PermissionsConfig {
  allow?: string[];
  deny?: string[];
  ask?: string[];
}

/**
 * Converts a permission pattern like "Bash(npm test *)" into a regex.
 * - "Bash" matches tool name "run_shell_command" with any args
 * - "Bash(npm test *)" matches run_shell_command where command starts with "npm test"
 * - "*" matches any single segment, "**" matches anything
 */
function patternToRegex(pattern: string): RegExp {
  // Parse ToolName(argPattern)
  const match = pattern.match(/^(\w+)(?:\((.+)\))?$/);
  if (!match) {
    // Treat as literal tool name match
    return new RegExp(`^${escapeRegex(pattern)}$`);
  }

  const toolAlias = match[1];
  const argPattern = match[2];

  // Map aliases to actual tool names
  const toolName = TOOL_ALIASES[toolAlias] ?? toolAlias;
  const toolRegex = escapeRegex(toolName);

  if (!argPattern) {
    // Match tool name only (any args)
    return new RegExp(`^${toolRegex}$`);
  }

  // Convert glob to regex for arg matching
  const argRegex = argPattern
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*\*/g, '\u0000')
    .replace(/\*/g, '[^/]*')
    .replace(/\u0000/g, '.*');

  return new RegExp(`^${toolRegex}:${argRegex}$`);
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Friendly aliases → actual tool names. */
const TOOL_ALIASES: Record<string, string> = {
  Bash: 'run_shell_command',
  Read: 'read_file',
  Write: 'write_file',
  Edit: 'edit_file',
  Delete: 'delete_file',
  Move: 'move_file',
  Search: 'search_files',
  Find: 'find_files',
  Fetch: 'web_fetch',
  WebSearch: 'web_search',
  Shell: 'run_shell_command',
  Diff: 'diff_files',
  Git: 'git_commit', // most dangerous git op
};

/**
 * Builds the "match key" for a tool call: toolName or toolName:primaryArg.
 */
function buildMatchKey(toolName: string, args?: unknown): string {
  if (!args || typeof args !== 'object') return toolName;
  const a = args as Record<string, any>;

  // Extract primary argument for matching
  let primary = '';
  switch (toolName) {
    case 'run_shell_command':
      primary = a.command ?? '';
      break;
    case 'read_file':
    case 'write_file':
    case 'edit_file':
    case 'delete_file':
    case 'get_file_info':
      primary = a.path ?? '';
      break;
    case 'web_fetch':
      primary = a.url ?? '';
      break;
    case 'search_files':
      primary = a.pattern ?? '';
      break;
    default:
      return toolName;
  }

  return primary ? `${toolName}:${primary}` : toolName;
}

export class PermissionManager {
  private allowRules: RegExp[] = [];
  private denyRules: RegExp[] = [];
  private askRules: RegExp[] = [];
  /** Session-scoped allow rules — per-tool auto-approve for the current session. */
  private sessionAllowRules = new Set<string>();

  constructor() {
    this.loadConfig();
  }

  /**
   * Add a session-scoped allow rule for a specific tool.
   * All subsequent calls to this tool will be auto-approved for the session.
   */
  addSessionAllow(toolName: string): void {
    this.sessionAllowRules.add(toolName);
    logger.info(`Session-scoped allow added for tool: ${toolName}`);
  }

  /** Check if a tool has a session-scoped allow rule. */
  hasSessionAllow(toolName: string): boolean {
    return this.sessionAllowRules.has(toolName);
  }

  /** Clear all session-scoped allow rules. */
  clearSessionAllows(): void {
    this.sessionAllowRules.clear();
  }

  /**
   * Evaluate a tool call against permission rules.
   * Returns 'allow', 'deny', or 'ask'.
   * If no rule matches, returns undefined (use isSafe fallback).
   */
  evaluate(toolName: string, args?: unknown): PermissionDecision | undefined {
    const key = buildMatchKey(toolName, args);

    // Deny always wins
    for (const rule of this.denyRules) {
      if (rule.test(key) || rule.test(toolName)) return 'deny';
    }

    // Session-scoped allow — per-tool auto-approve
    if (this.sessionAllowRules.has(toolName)) return 'allow';

    // Then check ask
    for (const rule of this.askRules) {
      if (rule.test(key) || rule.test(toolName)) return 'ask';
    }

    // Then check allow
    for (const rule of this.allowRules) {
      if (rule.test(key) || rule.test(toolName)) return 'allow';
    }

    // No rule matched — fall back to isSafe
    return undefined;
  }

  /** Returns true if any permission rules are configured. */
  hasRules(): boolean {
    return this.allowRules.length > 0 || this.denyRules.length > 0 || this.askRules.length > 0;
  }

  private loadConfig(): void {
    const globalPath = path.join(
      process.env.HOME || '~',
      '.config',
      'pistachio',
      'permissions.json',
    );
    const projectPath = path.join(process.cwd(), '.agent', 'permissions.json');

    const globalConfig = this.loadFile(globalPath);
    const projectConfig = this.loadFile(projectPath);

    // Merge: global + project
    const allAllow = [...(globalConfig.allow ?? []), ...(projectConfig.allow ?? [])];
    const allDeny = [...(globalConfig.deny ?? []), ...(projectConfig.deny ?? [])];
    const allAsk = [...(globalConfig.ask ?? []), ...(projectConfig.ask ?? [])];

    this.allowRules = allAllow.map(patternToRegex);
    this.denyRules = allDeny.map(patternToRegex);
    this.askRules = allAsk.map(patternToRegex);

    const total = this.allowRules.length + this.denyRules.length + this.askRules.length;
    if (total > 0) {
      logger.info(
        `Permissions: ${this.allowRules.length} allow, ${this.denyRules.length} deny, ${this.askRules.length} ask rules`,
      );
    }
  }

  private loadFile(filePath: string): PermissionsConfig {
    try {
      if (!existsSync(filePath)) return {};
      const raw = readFileSync(filePath, 'utf-8');
      return JSON.parse(raw) as PermissionsConfig;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.warn(`Failed to load permissions at ${filePath}: ${msg}`);
      return {};
    }
  }
}
