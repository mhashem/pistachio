import React from 'react';
import { Text } from 'ink';
import chalk from 'chalk';

export type BadgeVariant = 'run' | 'resume' | 'default';

interface BadgeChipProps {
  label: string;
  variant?: BadgeVariant;
}

/**
 * Inline chip badge with variant-based styling.
 * - `run`: green background, black text
 * - `resume`: yellow background, black text
 * - `default`: dim text
 */
export const BadgeChip: React.FC<BadgeChipProps> = ({ label, variant = 'default' }) => {
  switch (variant) {
    case 'run':
      return <Text>{chalk.bgGreen.black(` ${label} `)}</Text>;
    case 'resume':
      return <Text>{chalk.bgYellow.black(` ${label} `)}</Text>;
    default:
      return <Text dimColor>{`[${label}]`}</Text>;
  }
};
