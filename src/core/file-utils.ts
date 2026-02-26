import * as fs from 'fs/promises';
import * as path from 'path';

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
 * Applies a sequence of string replacements to content.
 * Fails if any old_string is not found (even with fuzzy matching).
 */
export function applyEdits(
  content: string,
  edits: Array<{ old_string: string; new_string: string }>,
  filePath?: string,
): string {
  let updated = content;

  for (let i = 0; i < edits.length; i++) {
    const { old_string, new_string } = edits[i];

    // 1. Try exact match first
    if (updated.includes(old_string)) {
      updated = updated.replace(old_string, new_string);
      continue;
    }

    // 2. Fallback: Fuzzy match (ignore indentation/trailing whitespace)
    const normalizedOld = normalize(old_string);
    const lines = updated.split('\n');
    const oldLinesCount = old_string.split('\n').length;

    let found = false;
    for (let start = 0; start <= lines.length - oldLinesCount; start++) {
      const slice = lines.slice(start, start + oldLinesCount);
      const normalizedSlice = normalize(slice.join('\n'));

      if (normalizedSlice === normalizedOld) {
        // Replace the original lines with new_string
        lines.splice(start, oldLinesCount, new_string);
        updated = lines.join('\n');
        found = true;
        break;
      }
    }

    if (found) continue;

    const pathInfo = filePath ? ` in "${filePath}"` : '';
    throw new Error(
      `Edit ${i + 1}/${edits.length}: old_string not found${pathInfo} (exact or fuzzy).\n` +
        `Expected:\n${old_string.slice(0, 200)}`,
    );
  }

  return updated;
}
