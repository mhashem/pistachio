import React from 'react';
import { Box, Text } from 'ink';
import type { ToolStatusEntry } from './helpers.js';
import { getArgSummary } from './toolHelpers.js';
import { StatusDot } from './StatusDot.js';
import { DiffViewer, isDiffOutput } from './DiffViewer.js';

// ---------------------------------------------------------------------------
// Output display helpers
// ---------------------------------------------------------------------------

const MAX_OUTPUT_LINES = 8;

/**
 * Returns what to display as the tool output.
 * - read_file / web_fetch: show a brief summary instead of raw content
 * - diff_files: return raw so DiffViewer can handle it
 * - all others: return raw output
 */
const getDisplayOutput = (name: string, output?: string): string | null => {
  if (!output) return null;
  if (name === 'read_file') {
    const lines = output.split('\n').length;
    const bytes = output.length;
    return `Read ${lines} lines (${bytes} bytes)`;
  }
  if (name === 'web_fetch') {
    return `Fetched ${output.length} chars`;
  }
  return output;
};

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

interface ToolCallBlockProps {
  toolStatus: ToolStatusEntry;
}

/**
 * Renders a completed tool call as a structured block:
 *
 *   ● tool_name(arg)
 *     └ first line of output
 *       second line
 *       ... +N lines
 *
 * For diff output, renders an inline DiffViewer.
 * For read_file / web_fetch, shows a summary line instead of content.
 */
export const ToolCallBlock: React.FC<ToolCallBlockProps> = ({ toolStatus }) => {
  const { name, status, output, errorMessage } = toolStatus;
  const argSummary = getArgSummary(toolStatus);

  const dotColor: 'green' | 'red' | 'yellow' =
    status === 'success' ? 'green' : status === 'error' ? 'red' : 'yellow';

  const displayOutput = getDisplayOutput(name, output);
  const showDiff = !!(displayOutput && isDiffOutput(displayOutput));

  const outputLines = displayOutput && !showDiff
    ? displayOutput.split('\n').filter((l) => l.trim() !== '')
    : [];
  const truncated = outputLines.length > MAX_OUTPUT_LINES;
  const visibleLines = outputLines.slice(0, MAX_OUTPUT_LINES);

  return (
    <Box flexDirection="column">
      {/* Header: ● tool_name(arg) */}
      <Box>
        <StatusDot color={dotColor} />
        <Text bold>{`  ${name}`}</Text>
        {argSummary && <Text dimColor>{`(${argSummary})`}</Text>}
      </Box>

      {/* Inline diff viewer */}
      {showDiff && <DiffViewer diff={displayOutput!} />}

      {/* Plain output — tree-indented, truncated */}
      {!showDiff && visibleLines.length > 0 && (
        <Box flexDirection="column" marginLeft={4}>
          {visibleLines.map((line, i) => (
            <Box key={i}>
              <Text dimColor>{i === 0 ? '└ ' : '  '}</Text>
              <Text>{line}</Text>
            </Box>
          ))}
          {truncated && (
            <Text dimColor>{`  ... +${outputLines.length - MAX_OUTPUT_LINES} lines`}</Text>
          )}
        </Box>
      )}

      {/* Error output */}
      {status === 'error' && errorMessage && (
        <Box marginLeft={4}>
          <Text color="red">{`└ ${errorMessage}`}</Text>
        </Box>
      )}
    </Box>
  );
};
