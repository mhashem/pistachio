import React from 'react';
import { Box, Text } from 'ink';
import { VERSION } from './helpers.js';
import { theme } from './theme.js';

interface BannerProps {
  providerName: string;
  envVarCount: number;
}

/**
 * Compact single-line branded header.
 * Replaces the old 8-line figlet/gradient ASCII art banner.
 * Shows brand + version on the left, provider + workspace on the right.
 */
export const Banner: React.FC<BannerProps> = ({ providerName, envVarCount }) => {
  const cwd = process.cwd();
  const home = process.env.HOME ?? '';
  const displayCwd = cwd.startsWith(home) ? cwd.replace(home, '~') : cwd;
  const cols = process.stdout.columns || 80;

  const envSuffix = envVarCount > 0 ? `  ·  .env ${envVarCount}v` : '';
  const rightLabel = `${providerName}  ·  ${displayCwd}${envSuffix}`;

  return (
    <Box flexDirection="column">
      <Box justifyContent="space-between">
        <Text bold color={theme.colors.brand}>{`  ${theme.icons.brand} pistachio  v${VERSION}`}</Text>
        <Text dimColor>{`${rightLabel}  `}</Text>
      </Box>
      <Text dimColor>{'  ' + '─'.repeat(Math.max(cols - 4, 20))}</Text>
      <Text>{''}</Text>
    </Box>
  );
};
