import React from 'react';
import { Box, Text } from 'ink';
import type { ToolStatusEntry } from './helpers.js';
import { getArgSummary } from './toolHelpers.js';
import { theme } from './theme.js';

interface TaskTrackerProps {
  toolStatuses: ToolStatusEntry[];
}

/**
 * Inline task list showing the current turn's tool calls.
 * Toggled by ctrl+t during the running phase.
 *
 *   3 tasks (2 done, 1 in progress)
 *   ✓ read_file(src/ui/App.tsx)
 *   ✓ write_file(src/ui/Banner.tsx)
 *   ■ run_shell_command(tsc)
 */
export const TaskTracker: React.FC<TaskTrackerProps> = ({ toolStatuses }) => {
  const done = toolStatuses.filter((t) => t.status !== 'running').length;
  const inProgress = toolStatuses.filter((t) => t.status === 'running').length;

  return (
    <Box flexDirection="column" marginY={1} marginLeft={1}>
      <Text dimColor>
        {`${toolStatuses.length} tasks (${done} done, ${inProgress} in progress)`}
      </Text>
      {toolStatuses.map((t, i) => {
        const icon =
          t.status === 'running' ? theme.icons.inProgress : t.status === 'success' ? theme.icons.success : theme.icons.error;
        const color: 'yellow' | 'green' | 'red' =
          t.status === 'running' ? 'yellow' : t.status === 'success' ? 'green' : 'red';
        const arg = getArgSummary(t);
        const label = arg ? `${t.name}(${arg})` : t.name;

        return (
          <Box key={i}>
            <Text color={color}>{`${icon} `}</Text>
            <Text
              dimColor={t.status === 'success'}
              strikethrough={t.status === 'success'}
            >
              {label}
            </Text>
          </Box>
        );
      })}
    </Box>
  );
};
