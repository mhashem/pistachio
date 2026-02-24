import React, { useEffect, useState } from 'react';
import { Box, Text } from 'ink';
import { theme } from './theme.js';
import chalk from 'chalk';

interface CookingSpinnerProps {
  elapsedMs: number;
  thinkingDurationMs?: number;
  inputTokens?: number;
  outputTokens?: number;
  pipelineStage?: string | null;
  activeAgent?: string | null;
  children?: React.ReactNode;
}

/**
 * Color-cycling "Cooking..." spinner with live metrics.
 * Replaces the `@inkjs/ui` `<Spinner>` during agent execution.
 *
 * - Asterisk `*` cycles through red→green→yellow→magenta every 500ms
 * - Parenthetical metrics: `(31s · ↑ 831 tokens · thought for 3s)`
 * - Children (e.g. StreamingChecklist) nest below
 */
export const CookingSpinner: React.FC<CookingSpinnerProps> = ({
  elapsedMs,
  thinkingDurationMs,
  inputTokens,
  outputTokens,
  pipelineStage,
  activeAgent,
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
  const totalSec = Math.round(elapsedMs / 1000);

  // Build metrics fragments
  const parts: string[] = [];
  parts.push(`${totalSec}s`);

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
        <Text>{chalk.white(' Cooking\u2026 ')}</Text>
        <Text dimColor>{'('}{metrics}{')'}</Text>
      </Text>
      {(pipelineStage || activeAgent) && (
        <Box marginLeft={2} marginTop={0}>
          <Text dimColor>
            {activeAgent && <Text color="cyan">{`[${activeAgent.toUpperCase()}] `}</Text>}
            {pipelineStage && <Text italic>{pipelineStage}</Text>}
          </Text>
        </Box>
      )}
      {children}
    </Box>
  );
};
