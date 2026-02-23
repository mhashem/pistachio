/**
 * Destructive command detection — identifies dangerous shell commands
 * before they execute. Used to enhance HITL warnings and trigger
 * automatic git checkpoints.
 *
 * S47: Upgraded to chain-aware analysis. Commands are split into individual
 * segments (pipes, &&, ||, ;, subshells) and each is classified independently.
 * This catches dangerous commands hidden in chains like `echo ok && rm -rf /`.
 */

import {
  extractAllCommandsSync,
  type ExtractedCommand,
} from './bash-parser.js';

export interface DestructiveMatch {
  pattern: string;
  severity: 'critical' | 'warning';
  matchedText: string;
  /** Which command in a chain triggered this (1-based). Undefined for legacy single-string mode. */
  chainPosition?: number;
  /** Total commands in the chain. Undefined for legacy single-string mode. */
  chainTotal?: number;
  /** Whether the dangerous command is inside a subshell / command substitution. */
  nested?: boolean;
}

interface PatternDef {
  regex: RegExp;
  severity: 'critical' | 'warning';
  label: string;
}

/**
 * Built-in patterns that cannot be disabled. Covers common destructive
 * shell commands across *nix and git.
 */
export const BUILTIN_PATTERNS: ReadonlyArray<PatternDef> = [
  // Filesystem destruction
  {
    regex: /\brm\s+(-[a-zA-Z]*r[a-zA-Z]*f|(-[a-zA-Z]*f[a-zA-Z]*r))\b/,
    severity: 'critical',
    label: 'rm -rf',
  },
  { regex: /\brm\s+-[a-zA-Z]*r\b/, severity: 'warning', label: 'recursive rm' },
  { regex: /\bsudo\s+rm\b/, severity: 'critical', label: 'sudo rm' },
  { regex: /\brm\s+(-[a-zA-Z]* )*\//, severity: 'critical', label: 'rm on root path' },

  // Git destructive
  { regex: /\bgit\s+reset\s+--hard\b/, severity: 'critical', label: 'git reset --hard' },
  { regex: /\bgit\s+clean\s+-[a-zA-Z]*f/, severity: 'critical', label: 'git clean -f' },
  {
    regex: /\bgit\s+push\s+(-[a-zA-Z]* )*--force\b/,
    severity: 'critical',
    label: 'git push --force',
  },
  { regex: /\bgit\s+push\s+-[a-zA-Z]*f\b/, severity: 'critical', label: 'git force push' },
  { regex: /\bgit\s+checkout\s+--?\s+\./, severity: 'warning', label: 'git checkout -- .' },
  { regex: /\bgit\s+stash\s+drop\b/, severity: 'warning', label: 'git stash drop' },

  // Disk/system level
  { regex: /\bmkfs\b/, severity: 'critical', label: 'mkfs (format disk)' },
  { regex: /\bdd\s+.*of=\//, severity: 'critical', label: 'dd to device' },
  { regex: /\bchmod\s+777\b/, severity: 'warning', label: 'chmod 777' },

  // Fork bomb / dangerous pipe
  { regex: /:\(\)\{\s*:\|:&\s*\};:/, severity: 'critical', label: 'fork bomb' },
  { regex: /\bcurl\s.*\|\s*(ba)?sh\b/, severity: 'warning', label: 'curl | sh (pipe to shell)' },
  { regex: /\bwget\s.*\|\s*(ba)?sh\b/, severity: 'warning', label: 'wget | sh (pipe to shell)' },

  // Database
  { regex: /\bDROP\s+(TABLE|DATABASE)\b/i, severity: 'critical', label: 'DROP TABLE/DATABASE' },
  { regex: /\bTRUNCATE\s+TABLE\b/i, severity: 'warning', label: 'TRUNCATE TABLE' },
];

/**
 * Test a shell command against built-in patterns and optional custom patterns.
 * Custom patterns are always severity: 'warning'.
 */
export function detectDestructivePatterns(
  command: string,
  customPatterns?: string[],
): DestructiveMatch[] {
  const matches: DestructiveMatch[] = [];

  for (const p of BUILTIN_PATTERNS) {
    const m = command.match(p.regex);
    if (m) {
      matches.push({
        pattern: p.label,
        severity: p.severity,
        matchedText: m[0],
      });
    }
  }

  if (customPatterns) {
    for (const pat of customPatterns) {
      try {
        const re = new RegExp(pat);
        const m = command.match(re);
        if (m) {
          matches.push({
            pattern: pat,
            severity: 'warning',
            matchedText: m[0],
          });
        }
      } catch {
        // Invalid regex — skip silently
      }
    }
  }

  return matches;
}

/**
 * S47: Chain-aware destructive command analysis.
 *
 * Two-pass approach:
 *   1. Run patterns against the full command string (catches cross-segment patterns
 *      like `curl ... | bash` that span pipes)
 *   2. Split into segments and classify each independently (catches hidden commands
 *      in chains like `echo "safe" && rm -rf /`)
 *
 * Results are deduplicated by matched text to avoid double-reporting.
 */
export function detectDestructivePatternsChainAware(
  command: string,
  customPatterns?: string[],
): DestructiveMatch[] {
  const commands = extractAllCommandsSync(command);

  // If only one command (no chains), delegate to simple detection
  if (commands.length <= 1) {
    return detectDestructivePatterns(command, customPatterns);
  }

  // Pass 1: full-string patterns (catches cross-segment patterns like curl | sh)
  const fullMatches = detectDestructivePatterns(command, customPatterns);

  // Pass 2: per-segment patterns with position info
  const segmentMatches: DestructiveMatch[] = [];
  for (const cmd of commands) {
    const cmdMatches = detectDestructivePatterns(cmd.text, customPatterns);
    for (const m of cmdMatches) {
      segmentMatches.push({
        ...m,
        chainPosition: cmd.position,
        chainTotal: cmd.total,
        nested: cmd.nested,
      });
    }
  }

  // Merge: deduplicate by matchedText, preferring segment matches (have position info)
  const seen = new Set<string>();
  const result: DestructiveMatch[] = [];

  for (const m of segmentMatches) {
    seen.add(m.matchedText);
    result.push(m);
  }
  for (const m of fullMatches) {
    if (!seen.has(m.matchedText)) {
      result.push(m);
    }
  }

  return result;
}

/**
 * Format destructive matches into a human-readable warning string
 * suitable for prepending to HITL confirmation messages.
 *
 * S47: Enhanced with chain position information.
 */
export function formatDestructiveWarning(matches: DestructiveMatch[]): string {
  if (matches.length === 0) return '';

  const hasCritical = matches.some((m) => m.severity === 'critical');
  const icon = hasCritical ? '🚨' : '⚠️';
  const header = hasCritical
    ? `${icon} DESTRUCTIVE COMMAND DETECTED`
    : `${icon} Potentially dangerous command`;

  const lines = matches.map((m) => {
    const sev = m.severity === 'critical' ? '[CRITICAL]' : '[WARNING]';
    const pos =
      m.chainPosition !== undefined && m.chainTotal !== undefined && m.chainTotal > 1
        ? ` in position ${m.chainPosition} of ${m.chainTotal}-command chain`
        : '';
    const nest = m.nested ? ' (inside subshell)' : '';
    return `  ${sev} ${m.pattern}: "${m.matchedText}"${pos}${nest}`;
  });

  return `${header}\n${lines.join('\n')}`;
}
