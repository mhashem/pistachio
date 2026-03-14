/**
 * @component UpdateBlock
 * @part Tool Execution
 * @description A specialized UI block for rendering `write_file` or `edit_file` results.
 * Leverages the DiffViewer to highlight exact line additions and removals.
 */
import React from 'react';
import { Box, Text } from 'ink';
import { ToolCallBlock } from './ToolCallBlock.js';
import { TreeConnector } from './TreeConnector.js';
import { DiffViewer, isDiffOutput } from './DiffViewer.js';
import { getArgSummary } from './toolHelpers.js';
import type { ToolStatusEntry } from './helpers.js';
import type { StatusDotVariant } from './StatusDot.js';
import { theme } from './theme.js';

interface UpdateBlockProps {
  toolStatus: ToolStatusEntry;
}

/**
 * Specialized block for `edit_file`, `write_file`, `delete_file`, `move_file`:
 *
 *   ⏺ Write(filepath)
 *     ⎿  Wrote N lines to filepath
 *        1  package main
 *        2  ...
 */
export const UpdateBlock: React.FC<UpdateBlockProps> = ({ toolStatus }) => {
  const { name, status, output, errorMessage, addedLines, removedLines, durationMs, args, rationale } = toolStatus;
  const filePath = getArgSummary(toolStatus);

  const variant: StatusDotVariant =
    status === 'success' ? 'success' : status === 'error' ? 'error' : 'warning';

  // Determine display label
  const label =
    name === 'write_file' ? 'Write' :
    name === 'delete_file' ? 'Delete' :
    name === 'move_file' ? 'Move' :
    'Update';

  // Build summary text
  const hasDiffSummary = (addedLines !== undefined && addedLines > 0) || (removedLines !== undefined && removedLines > 0);
  const summaryParts: string[] = [];
  if (addedLines && addedLines > 0) summaryParts.push(`+${addedLines}`);
  if (removedLines && removedLines > 0) summaryParts.push(`-${removedLines}`);

  let summaryText = summaryParts.length > 0 ? summaryParts.join(' ') + ' lines' : '';
  if (name === 'write_file' && status === 'success' && args?.content) {
    const lines = args.content.split('\n').length;
    summaryText = `Wrote ${lines} lines to ${filePath}`;
    // Warn on large overwrites
    if (addedLines === 0 && removedLines && removedLines > 20) {
      summaryText += ` (⚠ ${removedLines} lines removed)`;
    }
  }

  // Show inline diff if output is unified diff
  const showDiff = !!(output && isDiffOutput(output));

  // For write_file success, show first few lines with line numbers
  const showPreview = name === 'write_file' && status === 'success' && args?.content;
  const previewLines = showPreview ? args.content.split('\n').slice(0, 5) : [];
  const totalLines = showPreview ? args.content.split('\n').length : 0;

  return (
    <ToolCallBlock toolName={label} args={filePath} variant={variant} durationMs={durationMs} rationale={rationale}>
      {/* Summary line */}
      {(summaryText || hasDiffSummary) && (
        <Box>
          <Text color="gray">{theme.geometric.treeCorner} </Text>
          <Text dimColor color="gray">{summaryText}</Text>
        </Box>
      )}

      {/* Inline file preview for Write */}
      {showPreview && (
        <Box flexDirection="column" marginLeft={3} marginTop={0}>
          {previewLines.map((line: string, i: number) => (
            <Box key={i}>
              <Text dimColor color="gray">{String(i + 1).padStart(8, ' ')} </Text>
              <Text color="white">{line}</Text>
            </Box>
          ))}
          {totalLines > 5 && (
            <Box marginLeft={9}>
              <Text dimColor color="gray">… +{totalLines - 5} lines (ctrl+o to expand)</Text>
            </Box>
          )}
        </Box>
      )}

      {/* Inline diff viewer */}
      {showDiff && <DiffViewer diff={output!} />}

      {/* Error message */}
      {status === 'error' && errorMessage && (
        <Box>
          <Text color="gray">{theme.geometric.treeCorner} </Text>
          <Text color="red">{errorMessage}</Text>
        </Box>
      )}
    </ToolCallBlock>
  );
};
