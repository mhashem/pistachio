/**
 * @component FeedbackLog
 * @description Scrollable log of the last 20 feedback events, toggled by pressing F.
 */
import React from 'react';
import { Box, Text } from 'ink';
import type { FeedbackEvent } from './state/types.js';

interface FeedbackLogProps {
  events: FeedbackEvent[];
}

function formatEvent(event: FeedbackEvent): string {
  const time = new Date(event.timestamp).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

  switch (event.type) {
    case 'hook-fired':
      return `[${time}] hook ${event.hook} → ${event.blocked ? 'BLOCKED' : 'passed'}${event.modified ? ' (modified)' : ''} (${event.toolName})`;
    case 'snapshot-captured':
      return `[${time}] snapshot captured: ${event.path}`;
    case 'auto-approved':
      return `[${time}] auto-approved ${event.toolName} (${event.reason} mode)`;
    case 'tool-detail':
      return `[${time}] ${event.detail}`;
    case 'pipeline-handoff':
      return `[${time}] pipeline: ${event.from} → ${event.to} (${event.stage})`;
    case 'context-compaction':
      return `[${time}] context compacted: ${event.beforePct}% → ${event.afterPct}%`;
    case 'destructive-warning':
      return `[${time}] ⚠ destructive: ${event.command}`;
    case 'checkpoint-created':
      return `[${time}] checkpoint: ${event.ref}`;
    case 'step-progress':
      return `[${time}] step ${event.step}/${event.maxSteps}${event.toolName ? ` (${event.toolName})` : ''}`;
    case 'subagent-start':
      return `[${time}] subagent [${event.profileName}] started: ${event.description}`;
    case 'subagent-end':
      return `[${time}] subagent [${event.profileName}] done (${(event.durationMs / 1000).toFixed(1)}s)${event.success ? '' : ' FAILED'}`;
    case 'reasoning-available':
      return `[${time}] reasoning: ${event.reasoningLength.toLocaleString()} chars`;
    case 'turn-start':
      return `[${time}] turn ${event.turn}${event.agentRole ? ` [${event.agentRole}]` : ''}${event.contextPct !== undefined ? ` (${event.contextPct}% context)` : ''}`;
    case 'compaction-triggered':
      return `[${time}] compaction stage ${event.stage} triggered (${event.contextPct}% context)`;
    case 'compaction-complete':
      return `[${time}] compacted: ${event.beforePct}% → ${event.afterPct}%`;
    case 'doom-loop-escalation':
      return `[${time}] ⚠ doom loop L${event.level} (score: ${event.fuzzyScore.toFixed(1)})`;
    case 'tool-blocked':
      return `[${time}] ✗ ${event.toolName} blocked (${event.reason})`;
    case 'hitl-requested':
      return `[${time}] awaiting approval: ${event.toolName}`;
    case 'hitl-resolved':
      return `[${time}] ${event.approved ? 'approved' : 'denied'}: ${event.toolName}`;
    case 'output-truncated':
      return `[${time}] output truncated: ${(event.originalChars / 1000).toFixed(0)}k → ${(event.keptChars / 1000).toFixed(0)}k chars`;
    case 'gate-result':
      return `[${time}] ${event.passed ? '✓' : '✗'} ${event.gate} gate ${event.passed ? 'passed' : 'failed'}`;
    case 'retry-cycle':
      return `[${time}] retry ${event.cycle}/${event.maxCycles} (${event.gate} gate)`;
    case 'budget-warning':
      return `[${time}] ⚠ budget: ${event.role} at ${Math.round((event.actual / event.limit) * 100)}% ${event.budgetType}`;
    case 'strategy-selected':
      return `[${time}] strategy: ${event.strategy}`;
    default:
      return `[${time}] ${(event as any).type}`;
  }
}

export const FeedbackLog: React.FC<FeedbackLogProps> = ({ events }) => {
  const visible = events.slice(-20);

  if (visible.length === 0) {
    return (
      <Box marginY={1} marginLeft={2}>
        <Text dimColor>No feedback events yet.</Text>
      </Box>
    );
  }

  return (
    <Box flexDirection="column" marginY={1} marginLeft={2} borderStyle="single" borderColor="gray" paddingX={1}>
      <Text bold dimColor>Feedback Log (F to hide)</Text>
      {visible.map((event, i) => (
        <Text key={i} dimColor>{formatEvent(event)}</Text>
      ))}
    </Box>
  );
};
