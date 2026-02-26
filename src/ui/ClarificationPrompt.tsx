/**
 * @component ClarificationPrompt
 * @part Human-in-the-Loop (HITL)
 * @description An interactive input field that appears when the agent needs more information.
 * Blocks the execution pipeline until the user provides an answer or cancels.
 */
import React from 'react';
import { Box, Text, useInput } from 'ink';
import { theme } from './theme.js';

interface ClarificationPromptProps {
  question: string;
  /** Called with the user's typed answer on Enter, or '' on Escape. */
  onAnswer: (answer: string) => void;
}

/**
 * Bordered input dialog for agent-initiated clarification questions.
 * The agent calls ask_user_clarification → the bridge resolves when the user
 * presses Enter, passing their typed answer back as the tool result.
 */
export const ClarificationPrompt: React.FC<ClarificationPromptProps> = ({
  question,
  onAnswer,
}) => {
  const [value, setValue] = React.useState('');

  useInput((input, key) => {
    if (key.return) {
      onAnswer(value);
      return;
    }
    if (key.escape) {
      onAnswer('');
      return;
    }
    if (key.backspace || key.delete || input === '\u007f' || input === '\b') {
      setValue((v) => v.slice(0, -1));
      return;
    }
    if (input && !key.ctrl && !key.meta) {
      setValue((v) => v + input);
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
        {'clarification needed'}
      </Text>
      <Text>{''}</Text>
      <Text bold>{question}</Text>
      <Text>{''}</Text>
      <Text>
        <Text color="green" bold>
          {'❯ '}
        </Text>
        <Text>{value}</Text>
        <Text inverse>{' '}</Text>
      </Text>
      <Text>{''}</Text>
      <Text dimColor>{'Type your answer · Enter to submit · Esc to skip'}</Text>
    </Box>
  );
};
