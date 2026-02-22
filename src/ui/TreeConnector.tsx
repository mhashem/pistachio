import React from 'react';
import { Box, Text } from 'ink';
import { theme } from './theme.js';

interface TreeConnectorProps {
  children: React.ReactNode;
}

/** Indented `└` tree connector for tool output lines. */
export const TreeConnector: React.FC<TreeConnectorProps> = ({ children }) => (
  <Box>
    <Text dimColor>{`  ${theme.icons.treeConnector} `}</Text>
    <Box flexShrink={1}>{children}</Box>
  </Box>
);
