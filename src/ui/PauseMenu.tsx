/**
 * PauseMenu — Displayed when the agent is paused (Ctrl+P).
 *
 * Shows pause status and instructions. User can:
 * - Press R to resume (detects file changes, injects context)
 * - Press Q to cancel the run
 */

import React, { useState, useEffect } from 'react';
import { Box, Text, useInput } from 'ink';

interface PauseMenuProps {
  onResume: () => void;
  onCancel: () => void;
}

export function PauseMenu({ onResume, onCancel }: PauseMenuProps): React.ReactElement {
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    const interval = setInterval(() => setElapsed((e) => e + 1), 1000);
    return () => clearInterval(interval);
  }, []);

  useInput((input, key) => {
    if (input === 'r' || input === 'R') {
      onResume();
    } else if (input === 'q' || input === 'Q' || key.escape) {
      onCancel();
    }
  });

  const mins = Math.floor(elapsed / 60);
  const secs = elapsed % 60;
  const timeStr = mins > 0 ? `${mins}m ${secs}s` : `${secs}s`;

  return (
    <Box flexDirection="column" paddingX={1} marginY={1}>
      <Box>
        <Text bold color="yellow">
          {' '}
          PAUSED{' '}
        </Text>
        <Text dimColor> ({timeStr})</Text>
      </Box>
      <Box marginTop={1}>
        <Text dimColor>
          Edit files in your editor, then press:
        </Text>
      </Box>
      <Box marginLeft={2} flexDirection="column">
        <Text>
          <Text bold color="green">R</Text>
          <Text> — Resume (file changes will be detected)</Text>
        </Text>
        <Text>
          <Text bold color="red">Q</Text>
          <Text> — Cancel run</Text>
        </Text>
      </Box>
    </Box>
  );
}
