/**
 * @module adapter/output
 * @description Truncation of oversized tool output.
 */
import { config } from '../../core/config.js';
import { logger } from '../../core/logger.js';

const DEFAULT_MAX_TOOL_TOKENS = 5_000;
const HEAD_RATIO = 0.6;
const TAIL_RATIO = 0.3;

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
