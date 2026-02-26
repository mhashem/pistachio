/**
 * @component ThoughtBlock
 * @part Messaging System
 * @description Renders the agent's internal reasoning/thinking.
 * Can be toggled between a minimal "Thinking" line and a detailed, italicized "REASONING" box.
 * Supports live streaming tokens with a cursor indicator.
 */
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
        borderStyle="double"
        borderColor={theme.colors.primary}
        paddingX={2}
        marginY={1}
        width="100%"
      >
        <Box justifyContent="space-between" marginBottom={1} flexWrap="wrap">
          <Box gap={1} flexWrap="wrap">
            <Text color={theme.colors.primary} bold>
              {theme.icons.thinking} REASONING
            </Text>
            <Text dimColor color="gray">
              {tokenStr}
            </Text>
          </Box>
          <Text dimColor color="gray">
            press [T] to collapse
          </Text>
        </Box>
        <Box flexDirection="column">
          {text.split('\n\n').map((chunk, i) => (
            <Box key={i} marginBottom={1}>
              <Text italic dimColor color="gray">
                {chunk.trim() + (isLive && i === text.split('\n\n').length - 1 ? liveIndicator : '')}
              </Text>
            </Box>
          ))}
        </Box>
      </Box>
    );
  }

  return (
    <Box marginY={0.5}>
      <Text dimColor color="gray">
        {` ${theme.icons.thinking} ${summary(text)}${liveIndicator}  `}
      </Text>
      <Text dimColor color="cyan" bold italic>
        [T to expand thoughts]
      </Text>
      <Text dimColor color="gray">
        {`  ${tokenStr}`}
      </Text>
    </Box>
  );
};
