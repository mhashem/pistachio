import React from 'react';
import { Box, Text, useInput } from 'ink';
import { theme } from './theme.js';

interface HitlConfirmProps {
  toolName: string;
  message?: string;
  onResult: (confirmed: boolean) => void;
}

/**
 * Bordered approval dialog for unsafe tool execution.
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

  return (
    <Box
      flexDirection="column"
      borderStyle="round"
      borderColor={theme.colors.warning}
      paddingX={2}
      paddingY={1}
      marginY={1}
    >
      <Text color={theme.colors.warning} bold>
        {'approval required'}
      </Text>
      <Text>{''}</Text>
      <Text bold>{toolName}</Text>
      {message && <Text dimColor>{message}</Text>}
      <Text>{''}</Text>
      <Text>
        {'Allow? '}
        <Text dimColor>{'[y/N]'}</Text>
      </Text>
    </Box>
  );
};
