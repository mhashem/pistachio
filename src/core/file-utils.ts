import * as fsSync from 'fs';
import * as path from 'path';

// ── G8: Stale-read detection ────────────────────────────────────────────────

/**
 * Tracks when files were last read by the agent.
 * Used to warn when editing a file that may have been modified externally since read.
 */
class StaleReadTracker {
  private readTimestamps = new Map<string, number>();

  /** Record that a file was read at the current time. */
  recordRead(filePath: string): void {
    const resolved = path.resolve(filePath);
    this.readTimestamps.set(resolved, Date.now());
  }

  /**
   * Check if a file has been modified since it was last read.
   * Returns null if not stale or not tracked. Returns warning message if stale.
   */
  checkStale(filePath: string): string | null {
    const resolved = path.resolve(filePath);
    const readTime = this.readTimestamps.get(resolved);
    if (!readTime) return null; // Never read — can't detect staleness

    try {
      const stat = fsSync.statSync(resolved);
      const mtime = stat.mtimeMs;
      if (mtime > readTime) {
        const elapsed = Math.round((mtime - readTime) / 1000);
        return `File "${path.basename(filePath)}" was modified ${elapsed}s after your last read. Re-read before editing to avoid overwriting changes.`;
      }
    } catch {
      // File may not exist — that's fine
    }
    return null;
  }

  /** Clear tracking for a file (e.g., after successful edit). */
  clear(filePath: string): void {
    this.readTimestamps.delete(path.resolve(filePath));
  }
}

/** Singleton stale-read tracker. */
export const staleReadTracker = new StaleReadTracker();

/**
 * Glob → RegExp for paths: `*` and `?` stay within one path segment, `**` spans segments,
 * and `**\/` also matches no directory at all (so `**\/*.json` matches `package.json`).
 */
export function globToRegExp(glob: string): RegExp {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const ch = glob[i];
    if (ch === '*' && glob[i + 1] === '*') {
      const crossesDirs = glob[i + 2] === '/';
      re += crossesDirs ? '(?:.*/)?' : '.*';
      i += crossesDirs ? 2 : 1;
    } else if (ch === '*') {
      re += '[^/]*';
    } else if (ch === '?') {
      re += '[^/]';
    } else {
      re += ch.replace(/[.+^${}()|[\]\\]/g, '\\$&');
    }
  }
  return new RegExp(`^${re}$`);
}

/**
 * Normalizes content for fuzzy matching (strips indentation and trailing whitespace).
 */
function normalize(text: string): string {
  return text
    .split('\n')
    .map((line) => line.trim())
    .join('\n')
    .trim();
}

/**
 * G9: Deep normalization — handles escape sequences and line endings.
 * Applied as a fallback when standard normalize fails.
 */
function deepNormalize(text: string): string {
  return text
    .replace(/\r\n/g, '\n') // Normalize line endings
    .replace(/\r/g, '\n')
    .replace(/\\n/g, '\n') // Unescape escaped newlines
    .replace(/\\t/g, '\t') // Unescape escaped tabs
    .replace(/\\"/g, '"') // Unescape escaped quotes
    .replace(/\\'/g, "'")
    .replace(/\t/g, '  ') // Normalize tabs to spaces
    .split('\n')
    .map((line) => line.trimEnd()) // Trim trailing whitespace only (preserve indentation structure)
    .join('\n')
    .trim();
}

/**
 * Detects the leading whitespace of a line.
 */
function detectIndentation(line: string): string {
  const match = line.match(/^(\s*)/);
  return match ? match[1] : '';
}

/**
 * Re-indents text to match a target indentation level.
 * Replaces the source indentation (detected from the first non-empty line) with targetIndent.
 */
function reindent(text: string, targetIndent: string): string {
  const lines = text.split('\n');
  if (lines.length === 0) return text;
  // Detect the indentation of the first non-empty line
  const firstNonEmpty = lines.find((l) => l.trim().length > 0);
  if (!firstNonEmpty) return text;
  const sourceIndent = detectIndentation(firstNonEmpty);
  return lines
    .map((line) => {
      if (line.trim().length === 0) return line;
      if (line.startsWith(sourceIndent)) {
        return targetIndent + line.slice(sourceIndent.length);
      }
      return line;
    })
    .join('\n');
}

/**
 * Applies a sequence of string replacements to content.
 *
 * Each old_string must match exactly one place: verbatim, or ignoring indentation and
 * trailing whitespace (searched near line_hint first when given). No match or more than
 * one match throws, so a stale or ambiguous old_string never edits the wrong code.
 */
export function applyEdits(
  content: string,
  edits: Array<{ old_string: string; new_string: string; line_hint?: number }>,
  filePath?: string,
): string {
  if (
    !Array.isArray(edits) ||
    edits.some((e) => typeof e?.old_string !== 'string' || typeof e?.new_string !== 'string')
  ) {
    throw new Error(
      'Pass old_string and new_string, or edits: [{"old_string": "...", "new_string": "..."}].',
    );
  }
  let updated = content;
  const where = filePath ? ` in "${filePath}"` : '';

  for (let i = 0; i < edits.length; i++) {
    const { old_string, new_string, line_hint } = edits[i];
    const label = `Edit ${i + 1}/${edits.length}`;
    const ambiguous = () =>
      new Error(
        `${label}: old_string matches more than one location${where}. Include more surrounding lines to make it unique.`,
      );

    // 1. Exact match. The replacer function keeps $&, $$ and $' in new_string literal.
    const at = updated.indexOf(old_string);
    if (at !== -1) {
      if (updated.indexOf(old_string, at + 1) !== -1) throw ambiguous();
      updated = updated.replace(old_string, () => new_string);
      continue;
    }

    // 2. Same lines ignoring whitespace (or escaped newlines/tabs), re-indented to fit.
    const lines = updated.split('\n');
    const count = old_string.split('\n').length;
    const findUnique = (norm: (s: string) => string, from = 0, to = lines.length): number => {
      const target = norm(old_string);
      let hit = -1;
      for (let s = Math.max(0, from); s <= Math.min(to, lines.length - count); s++) {
        if (norm(lines.slice(s, s + count).join('\n')) !== target) continue;
        if (hit !== -1) throw ambiguous();
        hit = s;
      }
      return hit;
    };

    let start =
      line_hint !== undefined ? findUnique(normalize, line_hint - 31, line_hint + 29) : -1;
    if (start === -1) start = findUnique(normalize);
    if (start === -1) start = findUnique(deepNormalize);
    if (start === -1) {
      throw new Error(
        `${label}: old_string not found${where} (exact or whitespace-insensitive match). Re-read the file and copy the text exactly.` +
          `\nExpected:\n${old_string.slice(0, 200)}`,
      );
    }
    lines.splice(start, count, reindent(new_string, detectIndentation(lines[start])));
    updated = lines.join('\n');
  }

  return updated;
}
