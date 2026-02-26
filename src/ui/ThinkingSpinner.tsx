/**
 * @component ThinkingSpinner
 * @part Feedback & Status
 * @description A modern, animated loading indicator used while the agent is processing a turn.
 * Displays live token counts, reasoning duration, current turn duration, and total session work time.
 */
import React, { useEffect, useState } from 'react';
import { Box, Text } from 'ink';
import { theme } from './theme.js';
import chalk from 'chalk';

interface ThinkingSpinnerProps {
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

/**
 * Color-cycling "Thinking..." spinner with live metrics.
 *
 * - Asterisk `*` cycles through primary brand colors
 * - Parenthetical metrics: `(turn: 31s · work time: 12m 4s · thought for 3s)`
 */
export const ThinkingSpinner: React.FC<ThinkingSpinnerProps> = ({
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
  const [colorIdx, setColorIdx] = useState(0);

  useEffect(() => {
    const id = setInterval(() => {
      setColorIdx((prev) => (prev + 1) % theme.spinnerCycle2.length);
    }, 500);
    return () => clearInterval(id);
  }, []);

  const color = theme.spinnerCycle2[colorIdx];
  const turnSec = Math.round(elapsedMs / 1000);

  const formatWorkTime = (ms: number) => {
    const totalSec = Math.floor(ms / 1000);
    const min = Math.floor(totalSec / 60);
    const sec = totalSec % 60;
    return min > 0 ? `${min}m ${sec}s` : `${sec}s`;
  };

  // Build metrics fragments
  const parts: string[] = [];
  parts.push(`turn: ${turnSec}s`);

  if (sessionElapsedMs) {
    parts.push(`work time: ${formatWorkTime(sessionElapsedMs)}`);
  }

  if (inputTokens !== undefined && outputTokens !== undefined) {
    parts.push(`${theme.icons.arrowUp} ${inputTokens} ${theme.icons.arrowDown} ${outputTokens} tokens`);
  }

  if (thinkingDurationMs !== undefined && thinkingDurationMs > 0) {
    const thinkSec = Math.round(thinkingDurationMs / 1000);
    parts.push(`thought for ${thinkSec}s`);
  }

  const metrics = parts.join(' · ');

  return (
    <Box flexDirection="column" marginY={1}>
      <Text>
        <Text color={color} bold>{theme.icons.brew}</Text>
        <Text>{chalk.white(' Thinking\u2026 ')}</Text>
        <Text dimColor color="gray">{`(${metrics})`}</Text>
      </Text>
      
      {(pipelineStage || activeAgent) && (
        <Box marginLeft={2} marginTop={0} flexDirection="column">
          <Box>
            <Text bold color="cyan">{`[${(activeAgent || 'agent').toUpperCase()}] `}</Text>
            {pipelineStage && <Text italic color="white">{pipelineStage}</Text>}
          </Box>
          {rationale && (
            <Box marginLeft={2}>
              <Text dimColor color="gray" italic>{`└ why: ${rationale}`}</Text>
            </Box>
          )}
        </Box>
      )}
      {children}
    </Box>
  );
};
