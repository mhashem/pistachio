import React from 'react';
import { Box, Text, useInput } from 'ink';
import figures from 'figures';

interface HitlConfirmProps {
  toolName: string;
  message?: string;
  onResult: (confirmed: boolean) => void;
}

/**
 * Single-keypress y/N confirmation for unsafe tool execution.
 * Pressing 'y' confirms; 'n', Enter, or Escape denies.
 */
export const HitlConfirm: React.FC<HitlConfirmProps> = ({ toolName, message, onResult }) => {
  useInput((input, key) => {
    if (input === 'y' || input === 'Y') {
      onResult(true);
    } else if (input === 'n' || input === 'N' || key.return || key.escape) {
      onResult(false);
    }
  });

  const displayMessage = message ?? `Allow agent to run "${toolName}"?`;

  return (
    <Box flexDirection="column">
      <Text color="yellow">
        {' '}
        {figures.warning} {displayMessage} <Text dimColor>[y/N]</Text>
      </Text>
    </Box>
  );
};
