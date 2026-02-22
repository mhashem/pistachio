import React from 'react';
import { Box, Text } from 'ink';
import { ToolCallBlock } from './ToolCallBlock.js';
import { TreeConnector } from './TreeConnector.js';
import { CollapsibleRegion } from './CollapsibleRegion.js';
import { DiffViewer, isDiffOutput } from './DiffViewer.js';
import { getArgSummary } from './toolHelpers.js';
import type { ToolStatusEntry } from './helpers.js';
import type { StatusDotVariant } from './StatusDot.js';

const MAX_OUTPUT_LINES = 8;

interface GenericToolBlockProps {
  toolStatus: ToolStatusEntry;
}

/**
 * Fallback block for tools without a specialized renderer
 * (list_directory, search_files, find_files, diff_files, etc.):
 *
 *   ● tool_name(arg)
 *     └ first line of output
 *       second line
 *       ... +N lines
 */
export const GenericToolBlock: React.FC<GenericToolBlockProps> = ({ toolStatus }) => {
  const { name, status, output, errorMessage } = toolStatus;
  const argSummary = getArgSummary(toolStatus);

  const variant: StatusDotVariant =
    status === 'success' ? 'success' : status === 'error' ? 'error' : 'warning';

  // For diff_files, show inline diff viewer
  const showDiff = !!(output && isDiffOutput(output));

  const outputLines = output && !showDiff
    ? output.split('\n').filter((l) => l.trim() !== '')
    : [];
  const truncated = outputLines.length > MAX_OUTPUT_LINES;
  const visibleLines = outputLines.slice(0, MAX_OUTPUT_LINES);

  return (
    <ToolCallBlock toolName={name} args={argSummary} variant={variant}>
      {/* Inline diff viewer for diff_files */}
      {showDiff && <DiffViewer diff={output!} />}

      {/* Plain output — tree-indented, truncated */}
      {!showDiff && visibleLines.length > 0 && (
        <Box flexDirection="column">
          {visibleLines.map((line, i) => (
            i === 0 ? (
              <TreeConnector key={i}>
                <Text>{line}</Text>
              </TreeConnector>
            ) : (
              <Text key={i}>{`    ${line}`}</Text>
            )
          ))}
          {truncated && (
            <CollapsibleRegion totalLines={outputLines.length} visibleLines={MAX_OUTPUT_LINES} />
          )}
        </Box>
      )}

      {/* Error message */}
      {status === 'error' && errorMessage && (
        <TreeConnector>
          <Text color="red">{errorMessage}</Text>
        </TreeConnector>
      )}
    </ToolCallBlock>
  );
};
