/**
 * @component HierarchicalTaskGrid
 * @part Orchestration Dashboard
 * @description A high-density, tree-based visualization of parallel multi-agent execution.
 * Replaces the grid-only view with a layout that uses tree connectors and status blocks.
 */
import React from 'react';
import { Box, Text } from 'ink';
import { theme } from './theme.js';
import type { StepExecutionResult } from '../core/orchestration/types.js';
import type { ToolStatusEntry } from './helpers.js';
import { getArgSummary } from './toolHelpers.js';

interface HierarchicalTaskGridProps {
  stepResults: Map<number, StepExecutionResult>;
  totalSteps: number;
  toolStatuses: ToolStatusEntry[];
}

export const HierarchicalTaskGrid: React.FC<HierarchicalTaskGridProps> = ({
  stepResults,
  totalSteps,
  toolStatuses,
}) => {
  const results = Array.from(stepResults.values());
  const completed = results.filter((r) => r.status === 'completed');
  const active = results.filter((r) => r.status === 'running');
  const failed = results.filter((r) => r.status === 'failed');
  const pendingCount = totalSteps - results.length;

  const runningTools = toolStatuses.filter((ts) => ts.status === 'running');

  return (
    <Box flexDirection="column" marginY={1} paddingX={1}>
      {/* ── Summary Line ─────────────────────────────────────────────────── */}
      <Box marginBottom={1}>
        <Text bold color="white">{theme.icons.intent} Running parallel implementation pipeline…</Text>
        <Text dimColor color="gray"> (ctrl+t to hide)</Text>
      </Box>

      {/* ── Completed Success Ribbon ──────────────────────────────────────── */}
      {completed.length > 0 && (
        <Box flexDirection="row" gap={1} marginBottom={1}>
          <Text color="gray">{theme.geometric.treeBranch} </Text>
          <Text color={theme.colors.success}>{theme.icons.taskDone} Completed: </Text>
          {completed.map((r, i) => (
            <Text key={r.step.order} color={theme.colors.success}>
              {r.step.order}{i < completed.length - 1 ? ',' : ''}
            </Text>
          ))}
        </Box>
      )}

      {/* ── Active Tasks (Tree) ────────────────────────────────────────────── */}
      {active.map((r, i) => {
        const isLast = i === active.length - 1 && failed.length === 0 && pendingCount === 0;
        const connector = isLast ? theme.geometric.treeCorner : theme.geometric.treeBranch;

        // Find tools that might belong to this step (heuristic: tool arg matches step file)
        const stepTools = runningTools.filter((ts) => {
          const arg = getArgSummary(ts);
          return r.step.files.some((f) => arg.includes(f)) || ts.name === 'run_shell_command';
        });

        return (
          <Box key={r.step.order} flexDirection="column">
            <Box>
              <Text color="gray">{connector} </Text>
              <Text color={theme.colors.primary}>
                Step {r.step.order}: {r.step.description}{' '}
              </Text>
              <Text dimColor color="gray">
                · {((Date.now() - r.timestamp) / 1000).toFixed(0)}s
              </Text>
            </Box>

            {/* Step Metadata (Target Files) */}
            <Box marginLeft={1}>
              <Text color="gray">│  </Text>
              <Text dimColor color="gray">
                {theme.geometric.treeCorner} target: {r.step.files.join(', ')}
              </Text>
            </Box>

            {/* Live Tool Activity for this Step */}
            {stepTools.map((ts, j) => (
              <Box key={j} marginLeft={1} flexWrap="wrap">
                <Text color="gray">│  </Text>
                <Text color="cyan">{theme.icons.inProgress} </Text>
                <Text bold>{ts.name}</Text>
                <Text dimColor color="gray">
                  {`   ${getArgSummary(ts)}`}
                </Text>
              </Box>
            ))}
          </Box>
        );
      })}

      {/* ── Failed Tasks ──────────────────────────────────────────────────── */}
      {failed.map((r, i) => {
        const isLast = i === failed.length - 1 && pendingCount === 0;
        const connector = isLast ? theme.geometric.treeCorner : theme.geometric.treeBranch;
        
        return (
          <Box key={r.step.order}>
            <Text color="gray">{connector} </Text>
            <Text color={theme.colors.error} bold>{theme.icons.error} Step {r.step.order} FAILED: </Text>
            <Text color={theme.colors.error} dimColor>{r.error || 'Verification failed'}</Text>
          </Box>
        );
      })}

      {/* ── Pending indicator ─────────────────────────────────────────────── */}
      {pendingCount > 0 && (
        <Box>
          <Text color="gray">{theme.geometric.treeCorner} </Text>
          <Text dimColor color="gray">… +{pendingCount} steps pending</Text>
        </Box>
      )}
    </Box>
  );
};
