/**
 * @component AgentMessage
 * @part Messaging System
 * @description Renders a narrative or intent message from the agent.
 * Uses the high-density "⏺" icon for action summaries and conversational output.
 *
 * @example
 * ⏺ Let me start by exploring the codebase...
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
 * Agent message wrapper: Intent icon + label + content.
 */
export const AgentMessage: React.FC<AgentMessageProps> = ({
  children,
  variant = 'info',
  label = '',
}) => (
  <Box flexDirection="column" marginTop={1}>
    <Text>{chalk.white(`${theme.icons.intent} `)}<Text>{label || children}</Text></Text>
    {label && <Box marginTop={1}>{children}</Box>}
  </Box>
);
