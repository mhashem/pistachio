/**
 * @component UserInputBadge
 * @part Messaging System
 * @description A prominent visual label used to distinguish user prompts in the conversation history.
 * Renders as an inverse-highlighted pill with a distinct prefix.
 */
import React from 'react';
import { Box, Text } from 'ink';

interface UserInputBadgeProps {
  text: string;
}

/**
 * User prompt rendered as an inverse-highlighted pill with a green dot prefix.
 * Replaces the previous `❯ text` rendering in the static items list.
 */
export const UserInputBadge: React.FC<UserInputBadgeProps> = ({ text }) => (
  <Box flexDirection="column">
    <Text>{''}</Text>
    <Text>
      {'  '}
      <Text color="green">{'● '}</Text>
      <Text inverse>{` ${text} `}</Text>
    </Text>
    <Text>{''}</Text>
  </Box>
);
