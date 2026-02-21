import React from 'react';
import { Text } from 'ink';
import { theme } from './theme.js';

interface StatusDotProps {
  color: 'green' | 'red' | 'yellow';
}

/** Colored ● status indicator used in tool call blocks and agent messages. */
export const StatusDot: React.FC<StatusDotProps> = ({ color }) => (
  <Text color={color}>{theme.icons.dot}</Text>
);
