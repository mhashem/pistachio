import React from 'react';
import { Box, Text } from 'ink';

interface StatusBarProps {
  modelName: string;
  providerName: string;
  usagePct: number;  // 0–1 fraction
  phase: string;
}

/**
 * Sticky single-line bar always rendered above the input prompt.
 * Shows: model · provider · X% ctx · contextual keyboard hints
 *
 *   claude-sonnet-4-6  ·  anthropic  ·  12% ctx  ·  ctrl+c quit  ·  /help commands
 */
export const StatusBar: React.FC<StatusBarProps> = ({
  modelName,
  providerName,
  usagePct,
  phase,
}) => {
  const pct = Math.round(usagePct * 100);
  const ctxColor =
    usagePct >= 0.9 ? ('red' as const) :
    usagePct >= 0.7 ? ('yellow' as const) :
    undefined;

  const hints =
    phase === 'running' ? 'ctrl+c ×2 cancel  ·  T thinking  ·  ctrl+t tasks' :
    phase === 'hitl'    ? '↑↓ navigate  ·  1/2/3 select  ·  Esc cancel' :
                          'ctrl+c quit  ·  /help commands';

  return (
    <Box marginTop={1}>
      <Text dimColor>{`  ${modelName}  ·  ${providerName}  ·  `}</Text>
      <Text color={ctxColor} dimColor={!ctxColor}>{`${pct}% ctx`}</Text>
      <Text dimColor>{`  ·  ${hints}`}</Text>
    </Box>
  );
};
