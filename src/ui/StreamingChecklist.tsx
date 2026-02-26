/**
 * @component StreamingChecklist
 * @part Feedback & Status
 * @description A dynamic list of tasks or steps that updates live as the agent processes a multi-step plan.
 * Used to visualize the agent's progress through its internal checklist.
 */
import React from 'react';
import { Box, Text } from 'ink';
import { theme } from './theme.js';

export interface TaskItem {
  text: string;
  status: 'pending' | 'in_progress' | 'done';
}

interface StreamingChecklistProps {
  items: TaskItem[];
}

/**
 * Renders an incremental task checklist that streams in under the CookingSpinner.
 * Uses tree connector on first item and aligned indentation for subsequent items.
 */
export const StreamingChecklist: React.FC<StreamingChecklistProps> = ({ items }) => {
  if (items.length === 0) return null;

  const statusIcon = (status: TaskItem['status']): string => {
    switch (status) {
      case 'done': return theme.icons.done;
      case 'in_progress': return theme.icons.inProgress;
      default: return theme.icons.pending;
    }
  };

  const statusColor = (status: TaskItem['status']): string | undefined => {
    switch (status) {
      case 'done': return theme.colors.success;
      case 'in_progress': return theme.colors.primary;
      default: return undefined;
    }
  };

  return (
    <Box flexDirection="column" marginLeft={1}>
      {items.map((item, i) => {
        const prefix = i === 0 ? theme.icons.treeConnector + ' ' : '  ';
        const icon = statusIcon(item.status);
        const color = statusColor(item.status);
        return (
          <Text key={i}>
            <Text dimColor>{prefix}</Text>
            <Text color={color}>{icon}</Text>
            <Text>{' '}{item.text}</Text>
          </Text>
        );
      })}
    </Box>
  );
};
