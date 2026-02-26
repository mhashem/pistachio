import React, { useState } from 'react';
import { Box, Text, useInput } from 'ink';
import { theme } from './theme.js';
import { KeyboardHint } from './KeyboardHint.js';
import figures from 'figures';

interface ContinuationGateProps {
  lastResponse: string;
  onResult: (choice: 'continue' | 'manual' | 'stop') => void;
}

const OPTIONS = [
  { label: 'Continue (auto-resume)', value: 'continue' as const },
  { label: 'Provide guidance (manual)', value: 'manual' as const },
  { label: 'Stop task', value: 'stop' as const },
];

/**
 * @component ContinuationGate
 * @part Human-in-the-Loop (HITL)
 * @description Displayed when the agent is interrupted (step limit/loop).
 * Prompts the user to decide whether to continue, guide, or stop.
 */
export const ContinuationGate: React.FC<ContinuationGateProps> = ({
  lastResponse,
  onResult,
}) => {
  const [selectedIndex, setSelectedIndex] = useState(0);

  useInput((input, key) => {
    if (key.upArrow) {
      setSelectedIndex((prev) => (prev > 0 ? prev - 1 : OPTIONS.length - 1));
    } else if (key.downArrow) {
      setSelectedIndex((prev) => (prev < OPTIONS.length - 1 ? prev + 1 : 0));
    } else if (key.return) {
      onResult(OPTIONS[selectedIndex].value);
    } else if (input === '1') {
      onResult('continue');
    } else if (input === '2') {
      onResult('manual');
    } else if (input === '3') {
      onResult('stop');
    }
  });

  return (
    <Box flexDirection="column" marginY={1} paddingX={2} borderStyle="round" borderColor={theme.colors.warning}>
      <Box marginBottom={1}>
        <Text color={theme.colors.warning} bold>
          {figures.warning} AGENT INTERRUPTED
        </Text>
      </Box>

      <Box marginBottom={1}>
        <Text italic color="gray">
          "{lastResponse.length > 100 ? lastResponse.slice(0, 100) + '...' : lastResponse}"
        </Text>
      </Box>

      <Box flexDirection="column" marginBottom={1}>
        {OPTIONS.map((opt, i) => (
          <Box key={opt.value}>
            <Text color={i === selectedIndex ? theme.colors.primary : undefined}>
              {i === selectedIndex ? theme.icons.selector : ' '} {i + 1}. {opt.label}
            </Text>
          </Box>
        ))}
      </Box>

      <Box gap={2}>
        <KeyboardHint>↑↓ navigate</KeyboardHint>
        <KeyboardHint>1-3 select</KeyboardHint>
        <KeyboardHint>enter confirm</KeyboardHint>
      </Box>
    </Box>
  );
};
