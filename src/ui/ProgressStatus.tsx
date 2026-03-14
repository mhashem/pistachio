/**
 * @component ProgressStatus
 * @part Feedback & Status
 * @description A high-density status component that mirrors the ClaudeCode "Flower" state.
 * Displays the current agent action, rationale, live metrics, tool detail, and recent feedback events.
 */
import React, { useEffect, useState } from 'react';
import { Box, Text } from 'ink';
import { theme } from './theme.js';
import type { FeedbackEvent } from './state/types.js';

interface ProgressStatusProps {
  elapsedMs: number;
  sessionElapsedMs?: number;
  thinkingDurationMs?: number;
  inputTokens?: number;
  outputTokens?: number;
  pipelineStage?: string | null;
  activeAgent?: string | null;
  rationale?: string | null;
  /** Current tool detail line, e.g. "reading src/core/agent.ts" */
  toolDetail?: string;
  /** Recent feedback events to display below the spinner */
  recentEvents?: FeedbackEvent[];
  stepProgress?: { step: number; maxSteps: number } | null;
  activeSubagent?: { profileName: string; description: string } | null;
  children?: React.ReactNode;
}

function formatFeedbackLine(event: FeedbackEvent): string {
  switch (event.type) {
    case 'hook-fired':
      return `${event.blocked ? '✗' : '✓'} ${event.hook} hook ${event.blocked ? 'blocked' : 'passed'}`;
    case 'snapshot-captured':
      return `snapshot captured: ${event.path}`;
    case 'auto-approved':
      return `auto-approved (${event.reason} mode)`;
    case 'tool-detail':
      return event.detail;
    case 'checkpoint-created':
      return `checkpoint created`;
    case 'destructive-warning':
      return `⚠ destructive pattern detected`;
    case 'step-progress':
      return `step ${event.step}/${event.maxSteps}${event.toolName ? ` (${event.toolName})` : ''}`;
    case 'subagent-start':
      return `subagent [${event.profileName}] started: ${event.description}`;
    case 'subagent-end':
      return `subagent [${event.profileName}] done (${(event.durationMs / 1000).toFixed(1)}s)`;
    case 'reasoning-available':
      return `reasoning: ${event.reasoningLength.toLocaleString()} chars`;
    case 'turn-start':
      return `turn ${event.turn}${event.agentRole ? ` [${event.agentRole}]` : ''}${event.contextPct !== undefined ? ` (${event.contextPct}% context)` : ''}`;
    case 'compaction-triggered':
      return `compaction stage ${event.stage} triggered (${event.contextPct}% context)`;
    case 'compaction-complete':
      return `compacted: ${event.beforePct}% → ${event.afterPct}%`;
    case 'doom-loop-escalation':
      return `⚠ doom loop L${event.level} (score: ${event.fuzzyScore.toFixed(1)})`;
    case 'tool-blocked':
      return `✗ tool blocked (${event.reason})`;
    case 'hitl-requested':
      return `awaiting approval: ${event.toolName}`;
    case 'hitl-resolved':
      return `${event.approved ? 'approved' : 'denied'}: ${event.toolName}`;
    case 'output-truncated':
      return `output truncated: ${(event.originalChars / 1000).toFixed(0)}k → ${(event.keptChars / 1000).toFixed(0)}k chars`;
    case 'gate-result':
      return `${event.passed ? '✓' : '✗'} ${event.gate} gate ${event.passed ? 'passed' : 'failed'}`;
    case 'retry-cycle':
      return `retry ${event.cycle}/${event.maxCycles} (${event.gate} gate)`;
    case 'budget-warning':
      return `⚠ budget: ${event.role} at ${Math.round((event.actual / event.limit) * 100)}% ${event.budgetType}`;
    case 'strategy-selected':
      return `strategy: ${event.strategy}`;
    default:
      return '';
  }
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
  toolDetail,
  recentEvents,
  stepProgress,
  activeSubagent,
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

  // Build metrics fragments
  const parts: string[] = [];
  parts.push(`${turnSec}s`);

  if (outputTokens !== undefined) {
    parts.push(`${theme.icons.arrowDown} ${(outputTokens / 1000).toFixed(1)}k tokens`);
  }

  if (thinkingDurationMs !== undefined && thinkingDurationMs > 0) {
    parts.push(`thought for ${Math.round(thinkingDurationMs / 1000)}s`);
  }

  if (stepProgress) {
    parts.push(`Step ${stepProgress.step}/${stepProgress.maxSteps}`);
  }

  const metrics = parts.join(' · ');
  const action = pipelineStage || 'Thinking';

  // Filter visible feedback lines (exclude tool-detail since we show it separately)
  const feedbackLines = (recentEvents ?? [])
    .filter(e => e.type !== 'tool-detail')
    .map(formatFeedbackLine)
    .filter(Boolean);

  return (
    <Box flexDirection="column" marginY={1}>
      <Box>
        <Text color="yellow" bold>{flowers[flowerIdx]} </Text>
        <Text bold>{action}… </Text>
        <Text dimColor color="gray">{`(${metrics})`}</Text>
      </Box>

      {/* Active tool detail line */}
      {toolDetail && (
        <Box marginLeft={2}>
          <Text dimColor color="gray">{theme.geometric.treeCorner} {toolDetail}</Text>
        </Box>
      )}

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

      {activeSubagent && (
        <Box marginLeft={2}>
          <Text dimColor color="magenta">{theme.geometric.treeCorner} subagent [{activeSubagent.profileName}]: {activeSubagent.description}</Text>
        </Box>
      )}

      {/* Recent feedback events */}
      {feedbackLines.length > 0 && (
        <Box flexDirection="column" marginLeft={2}>
          {feedbackLines.map((line, i) => (
            <Text key={i} dimColor color="gray">{theme.geometric.treeCorner} {line}</Text>
          ))}
        </Box>
      )}

      {children && <Box marginTop={1} flexDirection="column">{children}</Box>}
    </Box>
  );
};
