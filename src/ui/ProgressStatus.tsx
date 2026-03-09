/**
 * @component ProgressStatus
 * @part Feedback & Status
 * @description A high-density status component that mirrors the ClaudeCode "Flower" state.
 * Displays the current agent action, rationale, and live metrics (time, tokens).
 */
import React, { useEffect, useState } from 'react';
import { Box, Text } from 'ink';
import { theme } from './theme.js';
import chalk from 'chalk';

interface ProgressStatusProps {
  elapsedMs: number;
  sessionElapsedMs?: number;
  thinkingDurationMs?: number;
  inputTokens?: number;
  outputTokens?: number;
  pipelineStage?: string | null;
  activeAgent?: string | null;
  rationale?: string | null;
  children?: React.ReactNode;
}

export const ProgressStatus: React.FC<ProgressStatusProps> = ({
  elapsedMs,
  sessionElapsedMs,
  thinkingDurationMs,
  inputTokens,
  outputTokens,
  pipelineStage,
  activeAgent,
  rationale,
  children,
}) => {
  const [flowerIdx, setFlowerIdx] = useState(0);
  const flowers = [theme.geometric.flower1, theme.geometric.flower2, theme.geometric.flower3];

  useEffect(() => {
    const id = setInterval(() => {
      setFlowerIdx((prev) => (prev + 1) % flowers.length);
    }, 400);
    return () => clearInterval(id);
  }, []);

  const turnSec = Math.round(elapsedMs / 1000);
  
  const formatWorkTime = (ms: number) => {
    const totalSec = Math.floor(ms / 1000);
    const min = Math.floor(totalSec / 60);
    const sec = totalSec % 60;
    return min > 0 ? `${min}m ${sec}s` : `${sec}s`;
  };

  // Build metrics fragments
  const parts: string[] = [];
  parts.push(`${turnSec}s`);

  if (outputTokens !== undefined) {
    parts.push(`${theme.icons.arrowDown} ${(outputTokens / 1000).toFixed(1)}k tokens`);
  }

  if (thinkingDurationMs !== undefined && thinkingDurationMs > 0) {
    parts.push(`thought for ${Math.round(thinkingDurationMs / 1000)}s`);
  }

  const metrics = parts.join(' · ');

  // Determine the primary action text
  const action = pipelineStage || 'Thinking';

  return (
    <Box flexDirection="column" marginY={1}>
      <Box>
        <Text color="yellow" bold>{flowers[flowerIdx]} </Text>
        <Text bold>{action}… </Text>
        <Text dimColor color="gray">{`(${metrics})`}</Text>
      </Box>
      
      {rationale && (
        <Box marginLeft={2} marginTop={0}>
          <Text dimColor color="gray">{theme.geometric.treeCorner} <Text italic>why: {rationale}</Text></Text>
        </Box>
      )}

      {activeAgent && (
        <Box marginLeft={2}>
          <Text dimColor color="cyan">running as {activeAgent.toUpperCase()}</Text>
        </Box>
      )}

      {children && <Box marginTop={1} flexDirection="column">{children}</Box>}
    </Box>
  );
};
