/**
 * @component FileReadProgress
 * @part Feedback & Status
 * @description A minimal progress indicator used when the agent is indexing or reading multiple files.
 */
import React from 'react';
import { Box, Text } from 'ink';
import { theme } from './theme.js';

interface FileReadProgressProps {
  fileCount: number;
  currentFile?: string;
}

/**
 * Live-incrementing file counter shown during batch reads.
 * `● Reading N file(s)…` with current file path below.
 */
export const FileReadProgress: React.FC<FileReadProgressProps> = ({ fileCount, currentFile }) => {
  const label = fileCount === 1 ? '1 file' : `${fileCount} files`;

  return (
    <Box flexDirection="column" marginLeft={1}>
      <Text>
        <Text color={theme.colors.success}>{theme.icons.dot}</Text>
        <Text>{` Reading ${label}\u2026`}</Text>
      </Text>
      {currentFile && (
        <Text dimColor>{'  '}{theme.icons.treeConnector} {currentFile}</Text>
      )}
    </Box>
  );
};
