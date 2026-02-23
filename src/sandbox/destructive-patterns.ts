/**
 * Destructive command detection — identifies dangerous shell commands
 * before they execute. Used to enhance HITL warnings and trigger
 * automatic git checkpoints.
 */

export interface DestructiveMatch {
  pattern: string;
  severity: 'critical' | 'warning';
  matchedText: string;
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
 * Format destructive matches into a human-readable warning string
 * suitable for prepending to HITL confirmation messages.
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
    return `  ${sev} ${m.pattern}: "${m.matchedText}"`;
  });

  return `${header}\n${lines.join('\n')}`;
}
