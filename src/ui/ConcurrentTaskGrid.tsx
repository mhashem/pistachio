/**
 * @component ConcurrentTaskGrid
 * @part Orchestration Dashboard
 * @description A high-density visualization of parallel multi-agent execution.
 * Renders a "Success Ribbon" for completed steps and a responsive grid for active/failed steps.
 */
import React from 'react';
import { Box, Text } from 'ink';
import { theme } from './theme.js';
import figures from 'figures';
import type { StepExecutionResult } from '../core/orchestration/types.js';

interface ConcurrentTaskGridProps {
  stepResults: Map<number, StepExecutionResult>;
  totalSteps: number;
}

export const ConcurrentTaskGrid: React.FC<ConcurrentTaskGridProps> = ({
  stepResults,
  totalSteps,
}) => {
  const results = Array.from(stepResults.values());
  const completed = results.filter((r) => r.status === 'completed');
  const active = results.filter((r) => r.status === 'running');
  const failed = results.filter((r) => r.status === 'failed');
  const pendingCount = totalSteps - results.length;

  return (
    <Box flexDirection="column" marginY={1} paddingX={1}>
      {/* ── Success Ribbon ────────────────────────────────────────────────── */}
      {completed.length > 0 && (
        <Box marginBottom={1}>
          <Text color={theme.colors.success} bold>
            {figures.tick} Completed: 
          </Text>
          <Box marginLeft={1} flexDirection="row" gap={1}>
            {completed.map((r) => (
              <Box key={r.step.order} paddingX={1} borderStyle="round" borderColor={theme.colors.success}>
                <Text color={theme.colors.success}>Step {r.step.order}</Text>
              </Box>
            ))}
          </Box>
        </Box>
      )}

      {/* ── Active & Failed Grid ─────────────────────────────────────────── */}
      <Box flexDirection="row" flexWrap="wrap" gap={2}>
        {active.map((r) => (
          <Box
            key={r.step.order}
            flexDirection="column"
            paddingX={1}
            borderStyle="double"
            borderColor={theme.colors.primary}
            width={30}
          >
            <Box justifyContent="space-between">
              <Text color={theme.colors.primary} bold>
                {theme.icons.inProgress} Step {r.step.order}
              </Text>
              <Text color="gray" dimColor>
                {((Date.now() - r.timestamp) / 1000).toFixed(0)}s
              </Text>
            </Box>
            <Box marginTop={1}>
              <Text wrap="truncate-end">{r.step.description}</Text>
            </Box>
            <Box marginTop={1}>
              <Text dimColor color="gray">
                Files: {r.step.files.join(', ') || 'N/A'}
              </Text>
            </Box>
          </Box>
        ))}

        {failed.map((r) => (
          <Box
            key={r.step.order}
            flexDirection="column"
            paddingX={1}
            borderStyle="bold"
            borderColor={theme.colors.error}
            width={30}
          >
            <Text color={theme.colors.error} bold>
              {theme.icons.error} Step {r.step.order} FAILED
            </Text>
            <Text color={theme.colors.error} dimColor>
              {r.error || 'Verification failed'}
            </Text>
          </Box>
        ))}
      </Box>

      {/* ── Footer / Summary ─────────────────────────────────────────────── */}
      <Box marginTop={1}>
        <Text dimColor>
          Progress: {completed.length}/{totalSteps} steps done
          {pendingCount > 0 && ` (${pendingCount} queued)`}
        </Text>
      </Box>
    </Box>
  );
};
