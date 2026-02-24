import React from 'react';
import { Box, Text } from 'ink';
import { theme } from './theme.js';

interface StatusBarProps {
  modelName: string;
  providerName: string;
  usagePct: number;  // 0–1 fraction
  phase: string;
  /** Cumulative session cost estimate, e.g. "~$0.0042". Omit when unknown. */
  sessionCost?: string;
  /** Whether plan mode is active (read-only exploration). */
  planMode?: boolean;
  /** S48: Current plan phase (1–5) when in plan mode. */
  planPhase?: number;
  /** S48: Current plan phase name (e.g. "Explore"). */
  planPhaseName?: string;
  /** Whether auto-approve is enabled (accept all edits). */
  autoApprove?: boolean;
}

/**
 * Sticky single-line bar always rendered above the input prompt.
 * Shows: model · provider · X% ctx · [cost] · contextual keyboard hints
 *
 *   claude-sonnet-4-6  ·  anthropic  ·  12% ctx  ·  ~$0.0042  ·  ctrl+c quit
 */
export const StatusBar: React.FC<StatusBarProps> = ({
  modelName,
  providerName,
  usagePct,
  phase,
  sessionCost,
  planMode,
  planPhase,
  planPhaseName,
  autoApprove,
}) => {
  const pct = Math.round(usagePct * 100);
  const ctxColor =
    usagePct >= 0.9 ? ('red' as const) :
    usagePct >= 0.7 ? ('yellow' as const) :
    undefined;

  const hints =
    phase === 'running' ? 'esc to interrupt  ·  T thinking  ·  ctrl+t tasks' :
    phase === 'hitl'    ? '↑↓ navigate  ·  1/2/3 select  ·  Esc cancel' :
                          'ctrl+c quit  ·  /help commands';

  return (
    <Box marginTop={1} paddingX={1}>
      <Box flexGrow={1}>
        {autoApprove && <Text color="green" bold>{theme.geometric.blackTriangleRight + ' accept edits on  '}</Text>}
        {planMode && planPhase && planPhaseName ? (
          <Text color="yellow" bold>{`${theme.geometric.dotInCircle} [PLAN: Phase ${planPhase}/5 — ${planPhaseName}] `}</Text>
        ) : planMode ? (
          <Text color="yellow" bold>{`${theme.geometric.dotInCircle} [PLAN] `}</Text>
        ) : null}
        <Text dimColor>{`  ${modelName}  ${theme.icons.bullet}  ${providerName}  ${theme.icons.bullet}  `}</Text>
        <Text color={ctxColor} dimColor={!ctxColor}>{`${pct}% ctx`}</Text>
        {sessionCost && <Text dimColor>{`  ${theme.icons.bullet}  ${sessionCost}`}</Text>}
        <Text dimColor>{`  ${theme.icons.bullet}  ${hints}`}</Text>
      </Box>
    </Box>
  );
};
