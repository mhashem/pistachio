import React from 'react';
import { Text } from 'ink';
import { theme } from './theme.js';

interface SessionTimerProps {
  elapsedMs: number;
  cost?: string;
}

/**
 * Turn separator: `* Brewed for 4m 52s  ·  ~$0.0042`
 * Renders between turns in the static items list.
 */
export const SessionTimer: React.FC<SessionTimerProps> = ({ elapsedMs, cost }) => {
  const totalSec = Math.floor(elapsedMs / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  const duration = mins > 0 ? `${mins}m ${secs}s` : `${secs}s`;

  return (
    <Text>
      <Text dimColor>{'  '}{theme.icons.brew} Brewed for </Text>
      <Text>{duration}</Text>
      {cost && <Text dimColor>{'  ·  '}{cost}</Text>}
    </Text>
  );
};
