import React from 'react';
import { Box, Text } from 'ink';
import type { StatusDotVariant } from './StatusDot.js';
import { StatusDot } from './StatusDot.js';

// ---------------------------------------------------------------------------
// Generic tool block wrapper — composable by specialized blocks
// ---------------------------------------------------------------------------

interface ToolCallBlockProps {
  toolName: string;
  args?: string;
  variant?: StatusDotVariant;
  children?: React.ReactNode;
}

/**
 * Generic tool call block wrapper:
 *
 *   ● tool_name(arg)
 *     <children>
 *
 * Specialized blocks (BashBlock, UpdateBlock, ReadBlock) compose this
 * to get consistent header styling while providing custom body rendering.
 */
export const ToolCallBlock: React.FC<ToolCallBlockProps> = ({
  toolName,
  args,
  variant = 'success',
  children,
}) => (
  <Box flexDirection="column">
    {/* Header: ● tool_name(arg) */}
    <Box>
      <StatusDot variant={variant} />
      <Text bold>{`  ${toolName}`}</Text>
      {args && <Text dimColor>{`(${args})`}</Text>}
    </Box>

    {/* Body: rendered by specialized blocks */}
    {children && <Box flexDirection="column" marginLeft={4}>{children}</Box>}
  </Box>
);
