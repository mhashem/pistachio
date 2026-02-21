import React from 'react';
import { Box, Text } from 'ink';

interface ThoughtBlockProps {
  text: string;
  isExpanded: boolean;
  onToggle?: () => void;
}

/** Returns the first non-empty line of text, truncated to maxLen chars. */
function summary(text: string, maxLen = 60): string {
  const first = text.split('\n').find((l) => l.trim()) ?? text;
  return first.length > maxLen ? first.slice(0, maxLen) + '…' : first;
}

/**
 * Renders an agent thought/reasoning block.
 *
 * Collapsed (default): single dim line with a summary and [T] hint.
 * Expanded: bordered box with full reasoning text in magenta.
 *
 * Toggle is controlled by the parent via onToggle + isExpanded.
 * Used in the live area (state.thoughts) during a running turn.
 * Frozen thoughts in <Static> use the collapsed form without a toggle hint.
 */
export const ThoughtBlock: React.FC<ThoughtBlockProps> = ({ text, isExpanded, onToggle: _ }) => {
  if (isExpanded) {
    return (
      <Box
        flexDirection="column"
        borderStyle="round"
        borderColor="magenta"
        paddingX={1}
        marginY={1}
      >
        <Box>
          <Text bold color="magenta">
            ◆ Thinking
          </Text>
          <Text dimColor>{'  [T to collapse]'}</Text>
        </Box>
        <Text color="magenta" dimColor>
          {text}
        </Text>
      </Box>
    );
  }

  return (
    <Box>
      <Text dimColor>{` ◆ Thinking ▸ ${summary(text)}  `}</Text>
      <Text color="magenta">{'[T]'}</Text>
    </Box>
  );
};
