/**
 * @module adapter/output
 * @description Summarization and truncation of tool output.
 * Extracted from ai-sdk-adapter.ts.
 */
import { config } from '../../core/config.js';
import { logger } from '../../core/logger.js';

const DEFAULT_MAX_TOOL_TOKENS = 5_000;
const HEAD_RATIO = 0.6;
const TAIL_RATIO = 0.3;

/**
 * G1: Per-tool-type summarization at ingestion.
 */
export function summarizeToolResult(toolName: string, result: string): string | null {
  if (result.length <= 500) return null;

  const lines = result.split('\n').length;
  const chars = result.length;

  switch (toolName) {
    case 'read_file':
    case 'read_file_window':
      return `[Summary: Read file — ${lines} lines, ${chars.toLocaleString()} chars. Use read_file again to see full content.]`;

    case 'search_files': {
      const matchCount = (result.match(/^\d+:/gm) || []).length;
      return matchCount > 0
        ? `[Summary: Search completed — ${matchCount} matches found across ${chars.toLocaleString()} chars of output. Full results available if needed.]`
        : null;
    }

    case 'find_files': {
      const fileCount = result.split('\n').filter((l) => l.trim()).length;
      return `[Summary: Found ${fileCount} files. Full listing available if needed.]`;
    }

    case 'list_directory': {
      const itemCount = result.split('\n').filter((l) => l.trim()).length;
      return `[Summary: Listed ${itemCount} items. Full listing available if needed.]`;
    }

    case 'run_shell_command':
      if (lines > 50) return null;
      return null;

    default:
      return null;
  }
}

/**
 * Truncates tool output using head+tail strategy to preserve error messages.
 */
export function truncateToolOutput(raw: unknown, toolName: string): string {
  const str = typeof raw === 'string' ? raw : JSON.stringify(raw);
  const maxTokens = config.get('toolOutputMaxTokens') ?? DEFAULT_MAX_TOOL_TOKENS;
  const maxChars = maxTokens * 4;

  if (str.length <= maxChars) return str;

  const headChars = Math.floor(maxChars * HEAD_RATIO);
  const tailChars = Math.floor(maxChars * TAIL_RATIO);
  const omitted = str.length - headChars - tailChars;

  logger.debug(
    `Tool output truncated for ${toolName}: ${str.length} chars → head(${headChars}) + tail(${tailChars})`,
  );

  return (
    str.slice(0, headChars) +
    `\n\n[…truncated ${omitted.toLocaleString()} chars from middle…]\n\n` +
    str.slice(-tailChars)
  );
}
