import React from 'react';
import { Text } from 'ink';

/** Dimmed keyboard shortcut hint text. */
export const KeyboardHint: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <Text dimColor>{children}</Text>
);
