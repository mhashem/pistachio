/**
 * @component StatusBar
 * @part Root Layout
 * @description A persistent, sticky bar rendered above the input prompt.
 * Provides real-time stats on model usage, context window capacity, and cumulative session cost.
 */
import React from 'react';
import { Box, Text } from 'ink';
import { theme } from './theme.js';
import { useTerminalSize } from './hooks/useTerminalSize.js';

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
  /** I3: Permission mode name for status display. */
  permissionMode?: 'default' | 'acceptEdits' | 'plan';
  /** I3: Input token count from last completed turn. */
  lastInputTokens?: number;
  /** I3: Output token count from last completed turn. */
  lastOutputTokens?: number;
  /** T2-1: Number of running background tasks. */
  backgroundTaskCount?: number;
  /** A1: Current effort/reasoning level. Only displayed when not 'balanced'. */
  effortLevel?: 'quick' | 'balanced' | 'thorough';
  /** Current tool name being executed during running phase. */
  currentTool?: string;
  /** Whether hooks are configured (shows H badge). */
  hasHooks?: boolean;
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
  permissionMode,
  lastInputTokens,
  lastOutputTokens,
  backgroundTaskCount,
  effortLevel,
  currentTool,
  hasHooks,
}) => {
  const { columns } = useTerminalSize();
  const isNarrow = columns < 80;
  const isVeryNarrow = columns < 50;

  const pct = Math.round(usagePct * 100);
  const ctxColor =
    usagePct >= 0.9 ? ('red' as const) :
    usagePct >= 0.7 ? ('yellow' as const) :
    undefined;

  const hints =
    phase === 'running' ? 'esc interrupt · T thinking · P pause · S skip' :
    phase === 'hitl'    ? '↑↓ navigate · 1/2/3 select · Esc cancel' :
                          'ctrl+c quit · /help commands';

  return (
    <Box
      marginTop={1}
      paddingX={1}
      borderStyle="single"
      borderColor="gray"
      flexDirection="row"
      justifyContent="space-between"
    >
      <Box gap={1}>
        {autoApprove && <Text color="green" bold>{theme.geometric.blackTriangleRight + (isVeryNarrow ? '' : ' ACCEPTING')}</Text>}
        {planMode ? (
          <Text color="yellow" bold>{`${theme.geometric.dotInCircle} ${isVeryNarrow ? 'P' : 'PLAN'}${planPhase ? ` ${planPhase}` : ''}`}</Text>
        ) : (
          <Text color={theme.colors.brand} bold>{isVeryNarrow ? '✦' : '✦ PISTACHIO'}</Text>
        )}
        {!isVeryNarrow && (
          <Text dimColor color="gray">{`${modelName} (${providerName})`}</Text>
        )}
        {effortLevel && effortLevel !== 'balanced' && (
          <Text color={effortLevel === 'quick' ? 'cyan' : 'magenta'} bold>{`[${effortLevel}]`}</Text>
        )}
      </Box>

      <Box gap={2}>
        {currentTool && phase === 'running' && (
          <Text dimColor color="cyan">{currentTool}</Text>
        )}
        {hasHooks && phase === 'running' && (
          <Text color="magenta" bold>H</Text>
        )}
        {permissionMode === 'acceptEdits' && (
          <Text color="green" bold>AUTO-EDIT</Text>
        )}
        {backgroundTaskCount && backgroundTaskCount > 0 ? (
          <Text color="cyan" bold>{`[${backgroundTaskCount} bg]`}</Text>
        ) : null}
        <Box gap={0.5}>
          <Text color={ctxColor} dimColor={!ctxColor}>{`${pct}% ctx`}</Text>
          {lastInputTokens !== undefined && lastOutputTokens !== undefined && !isVeryNarrow && (
            <Text dimColor>{`${(lastInputTokens / 1000).toFixed(1)}k↓ ${(lastOutputTokens / 1000).toFixed(1)}k↑`}</Text>
          )}
          {sessionCost && !isVeryNarrow && <Text color="green">{sessionCost}</Text>}
        </Box>
        {!isNarrow && <Text dimColor color="gray">{hints}</Text>}
      </Box>
    </Box>
  );
};
