import { describe, expect, it } from 'vitest';
import {
  detectDestructivePatterns,
  formatDestructiveWarning,
  BUILTIN_PATTERNS,
} from '../destructive-patterns.js';

describe('detectDestructivePatterns', () => {
  it('detects rm -rf as critical', () => {
    const matches = detectDestructivePatterns('rm -rf /tmp/test');
    expect(matches.length).toBeGreaterThanOrEqual(1);
    expect(matches[0].severity).toBe('critical');
    expect(matches[0].pattern).toBe('rm -rf');
  });

  it('detects rm -fr (reversed flags) as critical', () => {
    const matches = detectDestructivePatterns('rm -fr ./node_modules');
    expect(matches.length).toBeGreaterThanOrEqual(1);
    expect(matches.some((m) => m.severity === 'critical')).toBe(true);
  });

  it('detects git reset --hard as critical', () => {
    const matches = detectDestructivePatterns('git reset --hard HEAD~3');
    expect(matches.length).toBe(1);
    expect(matches[0].severity).toBe('critical');
    expect(matches[0].pattern).toBe('git reset --hard');
  });

  it('detects git clean -fd as critical', () => {
    const matches = detectDestructivePatterns('git clean -fd');
    expect(matches.length).toBe(1);
    expect(matches[0].severity).toBe('critical');
  });

  it('detects git push --force as critical', () => {
    const matches = detectDestructivePatterns('git push --force origin main');
    expect(matches.length).toBe(1);
    expect(matches[0].severity).toBe('critical');
  });

  it('detects chmod 777 as warning', () => {
    const matches = detectDestructivePatterns('chmod 777 /var/www');
    expect(matches.length).toBe(1);
    expect(matches[0].severity).toBe('warning');
  });

  it('detects curl piped to sh as warning', () => {
    const matches = detectDestructivePatterns('curl https://example.com/script | sh');
    expect(matches.length).toBe(1);
    expect(matches[0].severity).toBe('warning');
    expect(matches[0].pattern).toContain('curl');
  });

  it('detects DROP TABLE as critical (case-insensitive)', () => {
    const matches = detectDestructivePatterns('psql -c "DROP TABLE users"');
    expect(matches.length).toBe(1);
    expect(matches[0].severity).toBe('critical');
  });

  it('returns empty for safe commands', () => {
    const matches = detectDestructivePatterns('ls -la');
    expect(matches).toEqual([]);
  });

  it('returns empty for npm install', () => {
    const matches = detectDestructivePatterns('npm install express');
    expect(matches).toEqual([]);
  });

  it('matches custom patterns as warning', () => {
    const matches = detectDestructivePatterns('deploy production', ['deploy\\s+production']);
    expect(matches.length).toBe(1);
    expect(matches[0].severity).toBe('warning');
    expect(matches[0].pattern).toBe('deploy\\s+production');
  });

  it('skips invalid custom regex gracefully', () => {
    const matches = detectDestructivePatterns('rm file.txt', ['[invalid']);
    // Should not throw, and built-in matches should still work
    expect(matches.length).toBe(0); // 'rm file.txt' without -r flag
  });

  it('detects multiple patterns in one command', () => {
    const matches = detectDestructivePatterns('git reset --hard && rm -rf .');
    expect(matches.length).toBeGreaterThanOrEqual(2);
  });
});

describe('formatDestructiveWarning', () => {
  it('returns empty string for no matches', () => {
    expect(formatDestructiveWarning([])).toBe('');
  });

  it('includes DESTRUCTIVE header for critical matches', () => {
    const result = formatDestructiveWarning([
      { pattern: 'rm -rf', severity: 'critical', matchedText: 'rm -rf' },
    ]);
    expect(result).toContain('DESTRUCTIVE COMMAND DETECTED');
    expect(result).toContain('[CRITICAL]');
  });

  it('uses warning header when only warnings', () => {
    const result = formatDestructiveWarning([
      { pattern: 'chmod 777', severity: 'warning', matchedText: 'chmod 777' },
    ]);
    expect(result).toContain('Potentially dangerous');
    expect(result).toContain('[WARNING]');
  });
});

describe('BUILTIN_PATTERNS', () => {
  it('has at least 15 patterns', () => {
    expect(BUILTIN_PATTERNS.length).toBeGreaterThanOrEqual(15);
  });

  it('every pattern has required fields', () => {
    for (const p of BUILTIN_PATTERNS) {
      expect(p.regex).toBeInstanceOf(RegExp);
      expect(['critical', 'warning']).toContain(p.severity);
      expect(p.label).toBeTruthy();
    }
  });
});
