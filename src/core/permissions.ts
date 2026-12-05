/**
 * Granular permission system — allow/deny/ask rules.
 *
 * Rules are loaded from:
 *   1. ~/.config/pistachio/permissions.json (global)
 *   2. .agent/permissions.json (project-level)
 *
 * Syntax: "Tool" (every call) or "Tool(pattern)", with aliases such as Bash, Read, Edit.
 *   - Shell: `*` matches anything; "npm test:*" means `npm test` with or without arguments.
 *   - Paths/URLs: `*` stays within one path segment, `**` spans segments.
 *
 * Evaluation order: deny → ask → allow; no match → the tool's isSafe decides.
 * Shell commands are judged per part (chains, pipes, newlines, subshells, $( )): a deny or
 * ask rule matching any part wins, and allow rules only auto-approve when every part is
 * allowed (by a rule, an "always" answer, or READ_ONLY_COMMAND) and the command contains
 * nothing the splitter can't vouch for (background &, redirection, subshells, substitutions).
 * Anything else is asked.
 */

import { readFileSync, existsSync } from 'fs';
import * as path from 'path';
import { logger } from './logger.js';
import { globToRegExp } from './file-utils.js';
import { splitChainedCommands } from '../sandbox/bash-parser.js';

export type PermissionDecision = 'allow' | 'deny' | 'ask';

export interface PermissionsConfig {
  allow?: string[];
  deny?: string[];
  ask?: string[];
}

const SHELL_TOOL = 'run_shell_command';
const FETCH_TOOL = 'web_fetch';

const hostOf = (url?: string): string | undefined => {
  try {
    return new URL(url ?? '').host || undefined;
  } catch {
    return undefined;
  }
};

/** Friendly aliases → actual tool names. */
const TOOL_ALIASES: Record<string, string> = {
  Bash: SHELL_TOOL,
  Shell: SHELL_TOOL,
  Read: 'read_file',
  Write: 'write_file',
  Edit: 'edit_file',
  Search: 'search_files',
  Find: 'find_files',
  Fetch: 'web_fetch',
  WebSearch: 'web_search',
};

/**
 * Shell commands that only read workspace state, approved without asking (deny and ask
 * rules still apply). git's --output writes a file and --no-index reads any file.
 */
const READ_ONLY_COMMAND =
  /^(?:pwd|cd|ls|git (?:status|diff|log|show))(?:\s(?!.*--(?:output|no-index)).*)?$/s;

interface Rule {
  tool: string;
  /** Matches the whole argument (a path, a URL, or one part of a shell command). No pattern = every call. */
  exact?: RegExp;
  /** Shell only: the pattern appearing anywhere in the command, at a command boundary. */
  anywhere?: RegExp;
}

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function parseRule(pattern: string): Rule {
  const match = pattern.match(/^(\w+)(?:\((.+)\))?$/s);
  if (!match) return { tool: pattern };
  const tool = TOOL_ALIASES[match[1]] ?? match[1];
  const arg = match[2];
  if (!arg) return { tool };
  if (tool !== SHELL_TOOL) return { tool, exact: globToRegExp(arg) };

  // Commands aren't paths, so `*` spans anything (including `/`).
  const body = arg.endsWith(':*')
    ? `${escapeRegex(arg.slice(0, -2))}(?:\\s.*)?`
    : arg.split('*').map(escapeRegex).join('.*');
  return {
    tool,
    exact: new RegExp(`^${body}$`, 's'),
    anywhere: new RegExp(`(?:^|[\\s;&|(\`$])${body}(?=$|[\\s;&|)\`])`, 's'),
  };
}

/**
 * The parts of a shell command (split on ; && || | and newlines), or null when it holds
 * something the splitter can't vouch for: subshells, $( ) or backticks, a background &,
 * or redirection other than 2>&1. Such commands are never auto-approved.
 */
function commandParts(command: string): string[] | null {
  const text = command.replace(/\s2>&1(?=\s|$)/g, '');
  if (/[`<>()]|(?<!&)&(?!&)/.test(text)) return null;
  return text.split('\n').flatMap((line) => splitChainedCommands(line).map((c) => c.text));
}

/** The argument rules are matched against, per tool. */
function primaryArg(toolName: string, args?: unknown): string | undefined {
  const a = (args ?? {}) as Record<string, unknown>;
  const value =
    toolName === SHELL_TOOL
      ? a.command
      : ['read_file', 'write_file', 'edit_file'].includes(toolName)
        ? a.path
        : toolName === 'web_fetch'
          ? a.url
          : toolName === 'search_files'
            ? a.pattern
            : undefined;
  return typeof value === 'string' ? value : undefined;
}

export class PermissionManager {
  private allowRules: Rule[];
  private denyRules: Rule[];
  private askRules: Rule[];
  /** "Always allow" answers given this session: whole tools, shell commands, fetched hosts. */
  private sessionTools = new Set<string>();
  private sessionCommands = new Set<string>();
  private sessionHosts = new Set<string>();

  /** Rules default to the global + project permissions.json files. */
  constructor(rules?: PermissionsConfig) {
    const config = rules ?? this.loadConfig();
    this.allowRules = (config.allow ?? []).map(parseRule);
    this.denyRules = (config.deny ?? []).map(parseRule);
    this.askRules = (config.ask ?? []).map(parseRule);

    const total = this.allowRules.length + this.denyRules.length + this.askRules.length;
    if (total > 0) {
      logger.info(
        `Permissions: ${this.allowRules.length} allow, ${this.denyRules.length} deny, ${this.askRules.length} ask rules`,
      );
    }
  }

  /**
   * Remember an "always allow" answer for this session. For shell commands that covers this
   * command (each part of a chain), for web_fetch this host; not every future call.
   */
  addSessionAllow(toolName: string, args?: unknown): void {
    const arg = primaryArg(toolName, args);
    if (toolName === SHELL_TOOL && arg !== undefined) {
      for (const part of commandParts(arg) ?? [arg.trim()]) this.sessionCommands.add(part);
    } else if (toolName === FETCH_TOOL) {
      const host = hostOf(arg);
      if (host) this.sessionHosts.add(host); // never "every URL"
    } else {
      this.sessionTools.add(toolName);
    }
    logger.info(`Session-scoped allow added for ${arg ?? toolName}`);
  }

  /**
   * Evaluate a tool call against permission rules.
   * Returns 'allow', 'deny', or 'ask'; undefined when no rule applies (use isSafe).
   */
  evaluate(toolName: string, args?: unknown): PermissionDecision | undefined {
    const arg = primaryArg(toolName, args);
    if (toolName === SHELL_TOOL && arg !== undefined) return this.evaluateShell(arg);

    const matches = (r: Rule) =>
      r.tool === toolName && (!r.exact || (arg !== undefined && r.exact.test(arg)));
    if (this.denyRules.some(matches)) return 'deny';
    if (this.sessionTools.has(toolName)) return 'allow';
    if (toolName === FETCH_TOOL && this.sessionHosts.has(hostOf(arg) ?? '')) return 'allow';
    if (this.askRules.some(matches)) return 'ask';
    if (this.allowRules.some(matches)) return 'allow';
    return undefined;
  }

  private evaluateShell(command: string): PermissionDecision | undefined {
    const shellRules = (rules: Rule[]) => rules.filter((r) => r.tool === SHELL_TOOL);
    const mentioned = (r: Rule) => !r.anywhere || r.anywhere.test(command);
    if (shellRules(this.denyRules).some(mentioned)) return 'deny';
    if (shellRules(this.askRules).some(mentioned)) return 'ask';

    const allow = shellRules(this.allowRules);
    if (allow.some((r) => !r.exact)) return 'allow'; // plain "Bash": every command
    if (this.sessionCommands.has(command.trim())) return 'allow';
    const parts = commandParts(command);
    const allowed = (part: string) =>
      READ_ONLY_COMMAND.test(part) ||
      this.sessionCommands.has(part) ||
      allow.some((r) => r.exact!.test(part));
    return parts && parts.length > 0 && parts.every(allowed) ? 'allow' : undefined;
  }

  private loadConfig(): PermissionsConfig {
    const files = [
      path.join(process.env.HOME || '~', '.config', 'pistachio', 'permissions.json'),
      path.join(process.cwd(), '.agent', 'permissions.json'),
    ].map((f) => this.loadFile(f));
    return {
      allow: files.flatMap((c) => c.allow ?? []),
      deny: files.flatMap((c) => c.deny ?? []),
      ask: files.flatMap((c) => c.ask ?? []),
    };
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
