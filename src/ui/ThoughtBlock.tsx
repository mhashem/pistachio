import React from 'react';
import { Box, Text } from 'ink';
import { theme } from './theme.js';

interface ThoughtBlockProps {
  text: string;
  isExpanded: boolean;
  isLive?: boolean;       // true while reasoning tokens are actively streaming in
  tokenCount?: number;    // explicit count; if omitted, estimated from text length
  onToggle?: () => void;
}

/** Returns the first non-empty line of text, truncated to maxLen chars. */
function summary(text: string, maxLen = 58): string {
  const first = text.split('\n').find((l) => l.trim()) ?? text;
  return first.length > maxLen ? first.slice(0, maxLen) + '…' : first;
}

/** Format token count for display: 342 → "342 tokens", 1234 → "1.2k tokens" */
function formatTokens(n: number): string {
  if (n >= 1000) return `~${(n / 1000).toFixed(1)}k tokens`;
  return `~${n} tokens`;
}

/** Rough approximation: 1 token ≈ 4 chars. Only used when tokenCount is not provided. */
function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

/**
 * Renders an agent reasoning/thinking block.
 *
 * Collapsed (default): single dim line — icon · summary · token count · [T] hint
 * Expanded:            bordered box with full reasoning text
 * Live (streaming):    shows a trailing "▌" cursor while tokens are arriving
 *
 * Toggle is controlled by the parent via onToggle + isExpanded.
 * Used in two contexts:
 *   - Live area (state.liveReasoning) during a running turn  → isLive=true
 *   - Frozen thoughts in <Static> after the turn ends        → isLive=false, onToggle=undefined
 */
export const ThoughtBlock: React.FC<ThoughtBlockProps> = ({
  text,
  isExpanded,
  isLive = false,
  tokenCount,
  onToggle: _,
}) => {
  const tokens = tokenCount ?? estimateTokens(text);
  const tokenStr = formatTokens(tokens);
  const liveIndicator = isLive ? ' ▌' : '';

  if (isExpanded) {
    return (
      <Box
        flexDirection="column"
        borderStyle="round"
        borderColor={theme.colors.primary}
        paddingX={1}
        marginY={1}
      >
        <Box>
          <Text color={theme.colors.primary}>
            {`${theme.icons.thinking} thinking`}
          </Text>
          <Text dimColor>{`  ${tokenStr}`}</Text>
          {!isLive && <Text dimColor>{'  [T to collapse]'}</Text>}
          {isLive && <Text color={theme.colors.primary}>{'  [T to collapse]'}</Text>}
        </Box>
        <Text color={theme.colors.primary} dimColor>
          {text + liveIndicator}
        </Text>
      </Box>
    );
  }

  return (
    <Box>
      <Text dimColor>
        {` ${theme.icons.thinking} thinking ▸ ${summary(text)}${liveIndicator}  `}
      </Text>
      <Text dimColor>{tokenStr}</Text>
      {!isLive && <Text color={theme.colors.primary}>{'  [T]'}</Text>}
    </Box>
  );
};
