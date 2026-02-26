/**
 * @component SessionHeader
 * @part Branding & Onboarding
 * @description A metadata block displayed immediately after the Banner.
 * Shows the current working directory and high-level provider configuration.
 */
import React from 'react';
import { Box, Text } from 'ink';

interface SessionHeaderProps {
  providerName: string;
  envVarCount: number;
}

export const SessionHeader: React.FC<SessionHeaderProps> = ({ providerName, envVarCount }) => {
  const cwd = process.cwd();
  const home = process.env.HOME ?? '';
  const displayCwd = cwd.startsWith(home) ? cwd.replace(home, '~') : cwd;

  return (
    <Box flexDirection="column">
      <Text dimColor>
        {' '}
        ℹ Workspace: <Text>{displayCwd}</Text>
      </Text>
      <Text dimColor>
        {' '}
        ℹ Provider: <Text>{providerName}</Text>
      </Text>
      {envVarCount > 0 && (
        <Text dimColor>
          {'  ℹ Env:       '}
          <Text>.env</Text>{' '}
          <Text dimColor>
            ({envVarCount} var{envVarCount !== 1 ? 's' : ''} loaded)
          </Text>
        </Text>
      )}
      <Text dimColor> ℹ /help for commands · Ctrl+C to exit</Text>
      <Text>{''}</Text>
    </Box>
  );
};
