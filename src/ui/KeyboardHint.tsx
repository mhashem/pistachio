/**
 * @component KeyboardHint
 * @part UI Primitives
 * @description A utility component for rendering dimmed keyboard shortcut indicators (e.g., "ctrl+c to quit").
 */
import React from 'react';
import { Text } from 'ink';

/** Dimmed keyboard shortcut hint text. */
export const KeyboardHint: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <Text dimColor>{children}</Text>
);
