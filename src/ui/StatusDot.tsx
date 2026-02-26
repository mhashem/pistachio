/**
 * @component StatusDot
 * @part UI Primitives
 * @description A minimal colored dot used to indicate the status of a tool call or agent message.
 * Colors: Green (Success), Red (Error), Yellow (Running/Warning), Blue (Info).
 */
import React from 'react';
import { Text } from 'ink';
import { theme } from './theme.js';

export type StatusDotVariant = 'success' | 'error' | 'warning' | 'info';

const variantColorMap: Record<StatusDotVariant, 'green' | 'red' | 'yellow' | 'blue'> = {
  success: 'green',
  error: 'red',
  warning: 'yellow',
  info: 'blue',
};

interface StatusDotProps {
  variant?: StatusDotVariant;
  color?: 'green' | 'red' | 'yellow' | 'blue';
}

/** Colored ● status indicator used in tool call blocks and agent messages. */
export const StatusDot: React.FC<StatusDotProps> = ({ variant, color }) => {
  const resolved = variant ? variantColorMap[variant] : color ?? 'green';
  return <Text color={resolved}>{theme.icons.dot}</Text>;
};
