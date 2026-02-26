/**
 * @component CollapsibleRegion
 * @part UI Primitives
 * @description A layout helper used to hide excessive output lines behind a summary indicator.
 * Essential for maintaining terminal readability during large file reads or long command outputs.
 */
import React from 'react';
import { Text } from 'ink';

interface CollapsibleRegionProps {
  /** Total number of lines before truncation. */
  totalLines: number;
  /** Number of visible lines shown. */
  visibleLines: number;
  children?: React.ReactNode;
}

/**
 * Collapsed overflow indicator for static items.
 * Renders `... +N lines` when totalLines > visibleLines.
 * Children are passed for potential future live-area usage.
 */
export const CollapsibleRegion: React.FC<CollapsibleRegionProps> = ({
  totalLines,
  visibleLines,
  children,
}) => {
  const hidden = totalLines - visibleLines;
  if (hidden <= 0) return <>{children}</>;
  return <Text dimColor>{`  ... +${hidden} lines`}</Text>;
};
