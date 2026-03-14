/**
 * @component PipelineTracker
 * @description Visual pipeline during orchestration showing agent handoffs.
 *
 *   ● Planner → ○ Reviewer → ○ Implementer → ○ Reviewer
 *               ▲ active
 */
import React from 'react';
import { Box, Text } from 'ink';
import type { FeedbackEvent } from './state/types.js';

interface PipelineTrackerProps {
  activeAgent: string | null;
  pipelineStage: string | null;
  feedbackLog: FeedbackEvent[];
}

const PIPELINE_ROLES = ['planner', 'reviewer', 'implementer', 'reviewer'];

export const PipelineTracker: React.FC<PipelineTrackerProps> = ({
  activeAgent,
  pipelineStage,
}) => {
  const activeRole = activeAgent?.toLowerCase() ?? '';

  return (
    <Box flexDirection="column" marginY={0} marginLeft={2}>
      <Box>
        {PIPELINE_ROLES.map((role, i) => {
          const isActive = role === activeRole;
          const dot = isActive ? '●' : '○';
          const color = isActive ? 'cyan' : 'gray';
          return (
            <React.Fragment key={i}>
              <Text color={color} bold={isActive}>{`${dot} ${role.charAt(0).toUpperCase() + role.slice(1)}`}</Text>
              {i < PIPELINE_ROLES.length - 1 && (
                <Text dimColor color="gray"> → </Text>
              )}
            </React.Fragment>
          );
        })}
      </Box>
      {pipelineStage && (
        <Text dimColor color="gray">{`  ${pipelineStage}`}</Text>
      )}
    </Box>
  );
};
