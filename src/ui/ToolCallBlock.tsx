/**
 * @component ToolCallBlock
 * @part Tool Execution
 * @description The foundational wrapper for all tool-related UI.
 * Provides a consistent header with status dot, tool name, and arguments.
 */
import React from 'react';
import { Box, Text } from 'ink';
import type { StatusDotVariant } from './StatusDot.js';
import { theme } from './theme.js';

// ---------------------------------------------------------------------------
// Generic tool block wrapper — composable by specialized blocks
// ---------------------------------------------------------------------------

interface ToolCallBlockProps {
  toolName: string;
  args?: string;
  variant?: StatusDotVariant;
  durationMs?: number;
  children?: React.ReactNode;
}

/**
 * Generic tool call block wrapper:
 *
 *   ● tool_name(arg) (1.2s)
 *     <children>
 *
 * Specialized blocks (BashBlock, UpdateBlock, ReadBlock) compose this
 * to get consistent header styling while providing custom body rendering.
 */
export const ToolCallBlock: React.FC<ToolCallBlockProps> = ({
  toolName,
  args,
  variant = 'success',
  durationMs,
  children,
}) => (
  <Box flexDirection="column" marginTop={1}>
    {/* Header: ⏺ tool_name(arg) (time) */}
    <Box>
      <Text color="white" bold>{theme.icons.intent} </Text>
      <Text bold>{`${toolName}`}</Text>
      {args && <Text dimColor color="gray">{`(${args})`}</Text>}
      {durationMs !== undefined && (
        <Text dimColor color="gray">{` (${(durationMs / 1000).toFixed(1)}s)`}</Text>
      )}
    </Box>

    {/* Body: rendered by specialized blocks */}
    {children && <Box flexDirection="column" marginLeft={3}>{children}</Box>}
  </Box>
);
