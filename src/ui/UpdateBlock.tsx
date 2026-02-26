/**
 * @component UpdateBlock
 * @part Tool Execution
 * @description A specialized UI block for rendering `write_file` or `edit_file` results.
 * Leverages the DiffViewer to highlight exact line additions and removals.
 */
import React from 'react';
import { Text } from 'ink';
import { ToolCallBlock } from './ToolCallBlock.js';
import { TreeConnector } from './TreeConnector.js';
import { DiffViewer, isDiffOutput } from './DiffViewer.js';
import { getArgSummary } from './toolHelpers.js';
import type { ToolStatusEntry } from './helpers.js';
import type { StatusDotVariant } from './StatusDot.js';

interface UpdateBlockProps {
  toolStatus: ToolStatusEntry;
}

/**
 * Specialized block for `edit_file`, `write_file`, `delete_file`, `move_file`:
 *
 *   ● Update(filepath)
 *     └ Added N lines, removed N lines
 *     │ diff viewer (when output is unified diff)
 */
export const UpdateBlock: React.FC<UpdateBlockProps> = ({ toolStatus }) => {
  const { name, status, output, errorMessage, addedLines, removedLines, durationMs } = toolStatus;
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
  if (addedLines && addedLines > 0) summaryParts.push(`Added ${addedLines} lines`);
  if (removedLines && removedLines > 0) summaryParts.push(`removed ${removedLines} lines`);
  const summaryText = summaryParts.join(', ');

  // Show inline diff if output is unified diff
  const showDiff = !!(output && isDiffOutput(output));

  return (
    <ToolCallBlock toolName={label} args={filePath} variant={variant} durationMs={durationMs}>
      {/* Summary line */}
      {hasDiffSummary && (
        <TreeConnector>
          <Text dimColor>{summaryText}</Text>
        </TreeConnector>
      )}

      {/* Inline diff viewer */}
      {showDiff && <DiffViewer diff={output!} />}

      {/* Error message */}
      {status === 'error' && errorMessage && (
        <TreeConnector>
          <Text color="red">{errorMessage}</Text>
        </TreeConnector>
      )}
    </ToolCallBlock>
  );
};
