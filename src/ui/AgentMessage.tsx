import React from 'react';
import { Box, Text } from 'ink';
import { StatusDot, type StatusDotVariant } from './StatusDot.js';
import { theme } from './theme.js';
import chalk from 'chalk';

interface AgentMessageProps {
  children: React.ReactNode;
  variant?: StatusDotVariant;
  label?: string;
}

/**
 * Agent message wrapper: StatusDot + label + content.
 * Replaces inline assistant rendering in App.tsx.
 */
export const AgentMessage: React.FC<AgentMessageProps> = ({
  children,
  variant = 'info',
  label = 'pistachio',
}) => (
  <Box flexDirection="column" marginTop={1}>
    <Text>{chalk.cyan(`${theme.icons.agent} ${label}`)}</Text>
    <Text>{''}</Text>
    {children}
  </Box>
);
