/**
 * @component AgentMessage
 * @part Messaging System
 * @description Renders a narrative message from the agent with a cyan "pistachio" prefix.
 * Used for general responses, summaries, and conversational output.
 *
 * @example
 * ✦ pistachio
 *
 * I've finished the refactoring. All tests are passing.
 */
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
