/**
 * @component Banner
 * @part Branding & Onboarding
 * @description The Pistachio splash screen displayed at the start of every session.
 * Displays the application name, version, active provider, and environment status.
 */
import React from 'react';
import { Box, Text } from 'ink';
import { VERSION } from './helpers.js';
import { theme } from './theme.js';
import chalk from 'chalk';
import { useTerminalSize } from './hooks/useTerminalSize.js';

interface BannerProps {
  providerName: string;
  envVarCount: number;
}

/**
 * High-impact ASCII banner inspired by Gemini CLI.
 */
export const Banner: React.FC<BannerProps> = ({ providerName, envVarCount }) => {
  const { columns } = useTerminalSize();
  const cwd = process.cwd();
  const home = process.env.HOME ?? '';
  const displayCwd = cwd.startsWith(home) ? cwd.replace(home, '~') : cwd;

  const envSuffix = envVarCount > 0 ? ` ${theme.icons.bullet} .env (${envVarCount}v)` : '';
  const contextLine = `${providerName} ${theme.icons.bullet} ${displayCwd}${envSuffix}`;

  // Slant font ASCII art for "PISTACHIO"
  const asciiArt = [
    '    ____  _     __             __    _     ',
    '   / __ \\(_)___/ /_____ ______/ /_  (_)___ ',
    '  / /_/ / / ___/ __/ __ `/ ___/ __ \\/ / __ \\',
    ' / ____/ (__  ) /_/ /_/ / /__/ / / / / /_/ /',
    '/_/   /_/____/\\__/\\__,_/\\___/_/ /_/_/\\____/ ',
  ];

  return (
    <Box flexDirection="column" marginTop={1} marginBottom={1}>
      {columns > 50 && (
        <Box flexDirection="column">
          {asciiArt.map((line, i) => (
            <Text key={i} color={theme.colors.brand} bold>
              {line}
            </Text>
          ))}
        </Box>
      )}
      
      <Box marginTop={1} flexWrap="wrap">
        <Text color="cyan" bold>{`  ${theme.icons.brand}  `}</Text>
        <Text italic>
          Hello! I'm your <Text color={theme.colors.brand} bold>Pistachio</Text> agent, ready to build and explore.
        </Text>
      </Box>

      <Box marginTop={0} marginLeft={5} flexWrap="wrap">
        <Text dimColor>{`v${VERSION} ${theme.icons.bullet} ${contextLine}`}</Text>
      </Box>
      
      <Box marginTop={1} marginLeft={2}>
        <Text dimColor>{'─'.repeat(Math.max(columns - 4, 40))}</Text>
      </Box>
    </Box>
  );
};
