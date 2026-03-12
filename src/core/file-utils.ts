import * as fs from 'fs/promises';
import * as fsSync from 'fs';
import * as path from 'path';
import { config } from './config.js';
import { logger } from './logger.js';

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
 * Computes Levenshtein-based similarity between two strings (0-1 range).
 * Includes a fast-reject for strings with very different lengths.
 */
function levenshteinSimilarity(a: string, b: string): number {
  if (a === b) return 1;
  const maxLen = Math.max(a.length, b.length);
  if (maxLen === 0) return 1;
  // Optimize: if strings are very different in length, fast-reject
  if (Math.abs(a.length - b.length) / maxLen > 0.3) return 0;

  const matrix: number[][] = [];
  for (let i = 0; i <= a.length; i++) {
    matrix[i] = [i];
    for (let j = 1; j <= b.length; j++) {
      if (i === 0) {
        matrix[i][j] = j;
      } else {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        matrix[i][j] = Math.min(
          matrix[i - 1][j] + 1,
          matrix[i][j - 1] + 1,
          matrix[i - 1][j - 1] + cost,
        );
      }
    }
  }
  return 1 - matrix[a.length][b.length] / maxLen;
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
 * Fails if any old_string is not found (even with fuzzy matching).
 *
 * Match strategy (tried in order):
 * 1. Exact substring match
 * 2. Normalize-based fuzzy match (optionally guided by line_hint)
 * 3. Levenshtein similarity fallback (>= 85% threshold)
 */
export function applyEdits(
  content: string,
  edits: Array<{ old_string: string; new_string: string; line_hint?: number }>,
  filePath?: string,
): string {
  let updated = content;

  for (let i = 0; i < edits.length; i++) {
    const { old_string, new_string, line_hint } = edits[i];

    // 1. Try exact match first
    if (updated.includes(old_string)) {
      updated = updated.replace(old_string, new_string);
      continue;
    }

    // 2. Fallback: Fuzzy match (ignore indentation/trailing whitespace)
    const normalizedOld = normalize(old_string);
    const lines = updated.split('\n');
    const oldLinesCount = old_string.split('\n').length;

    // Helper to try matching at a range of start positions
    const tryNormalizeMatch = (startFrom: number, endAt: number): number | null => {
      for (let s = startFrom; s <= endAt && s <= lines.length - oldLinesCount; s++) {
        if (s < 0) continue;
        const slice = lines.slice(s, s + oldLinesCount);
        const normalizedSlice = normalize(slice.join('\n'));
        if (normalizedSlice === normalizedOld) return s;
      }
      return null;
    };

    let found = false;

    // 2a. If line_hint provided, search ±30 lines around it first
    if (line_hint !== undefined) {
      const hintIdx = line_hint - 1; // Convert 1-indexed to 0-indexed
      const matchStart = tryNormalizeMatch(
        Math.max(0, hintIdx - 30),
        Math.min(lines.length - 1, hintIdx + 30),
      );
      if (matchStart !== null) {
        const matchedIndent = detectIndentation(lines[matchStart]);
        const reindented = reindent(new_string, matchedIndent);
        lines.splice(matchStart, oldLinesCount, reindented);
        updated = lines.join('\n');
        found = true;
      }
    }

    // 2b. Full-file normalize match
    if (!found) {
      const matchStart = tryNormalizeMatch(0, lines.length - oldLinesCount);
      if (matchStart !== null) {
        const matchedIndent = detectIndentation(lines[matchStart]);
        const reindented = reindent(new_string, matchedIndent);
        lines.splice(matchStart, oldLinesCount, reindented);
        updated = lines.join('\n');
        found = true;
      }
    }

    // 2c. G9: Deep normalization fallback (escape sequences, line endings)
    if (!found) {
      const deepOld = deepNormalize(old_string);
      for (let s = 0; s <= lines.length - oldLinesCount; s++) {
        const slice = lines.slice(s, s + oldLinesCount);
        const deepSlice = deepNormalize(slice.join('\n'));
        if (deepSlice === deepOld) {
          const matchedIndent = detectIndentation(lines[s]);
          const reindented = reindent(new_string, matchedIndent);
          lines.splice(s, oldLinesCount, reindented);
          updated = lines.join('\n');
          found = true;
          break;
        }
      }
    }

    // 3. Levenshtein fallback — line-by-line similarity > 85%
    if (!found) {
      let bestSimilarity = 0;
      let bestStart = -1;

      for (let start = 0; start <= lines.length - oldLinesCount; start++) {
        const slice = lines.slice(start, start + oldLinesCount).join('\n');
        const sim = levenshteinSimilarity(normalize(slice), normalizedOld);
        if (sim > bestSimilarity) {
          bestSimilarity = sim;
          bestStart = start;
        }
      }

      const threshold = config.get('editSimilarityThreshold') ?? 0.85;
      if (bestSimilarity >= threshold && bestStart >= 0) {
        const matchedIndent = detectIndentation(lines[bestStart]);
        const reindented = reindent(new_string, matchedIndent);
        lines.splice(bestStart, oldLinesCount, reindented);
        updated = lines.join('\n');
        found = true;
      }

      if (!found) {
        const pathInfo = filePath ? ` in "${filePath}"` : '';
        const similarityInfo =
          bestSimilarity > 0
            ? `\nClosest match (${Math.round(bestSimilarity * 100)}% similar) at line ${bestStart + 1}:\n${lines
                .slice(bestStart, bestStart + Math.min(oldLinesCount, 5))
                .join('\n')
                .slice(0, 200)}`
            : '';
        throw new Error(
          `Edit ${i + 1}/${edits.length}: old_string not found${pathInfo} (exact, fuzzy, or similarity match).` +
            `\nExpected:\n${old_string.slice(0, 200)}${similarityInfo}`,
        );
      }
    }
  }

  return updated;
}
