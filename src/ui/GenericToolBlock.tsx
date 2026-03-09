/**
 * @component GenericToolBlock
 * @part Tool Execution
 * @description A universal fallback component for rendering tool call results that don't have a specialized block.
 * Handles string output, JSON objects, and automatic diff detection.
 */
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
  const { name, status, output, errorMessage, args, durationMs, rationale } = toolStatus;
  const argSummary = getArgSummary(toolStatus);

  const variant: StatusDotVariant =
    status === 'success' ? 'success' : status === 'error' ? 'error' : 'warning';

  // For diff_files, show inline diff viewer
  const showDiff = !!(output && isDiffOutput(output));

  let outputLines: string[] = [];
  if (output && !showDiff) {
    if (name === 'web_search' || name === 'web_fetch') {
      // For web tools, show a concise summary if it succeeded
      if (status === 'success') {
        const firstLine = output.split('\n')[0];
        outputLines = [firstLine.slice(0, 100) + (firstLine.length > 100 ? '...' : '')];
      }
    } else if (name === 'todo_write' || name === 'todo_read') {
      // For todo tools, only show the action summary in the static log
      // to avoid printing the entire checklist over and over.
      if (status === 'success') {
        const firstLine = output.split('\n\n')[0];
        outputLines = [firstLine];
      } else {
        outputLines = output.split('\n').filter((l) => l.trim() !== '');
      }
    } else {
      outputLines = output.split('\n').filter((l) => l.trim() !== '');
    }
  }

  const truncated = outputLines.length > MAX_OUTPUT_LINES;
  const visibleLines = outputLines.slice(0, MAX_OUTPUT_LINES);

  return (
    <ToolCallBlock toolName={name} args={argSummary} variant={variant} durationMs={durationMs} rationale={rationale}>
      {/* Inline diff viewer for diff_files */}
      {showDiff && <DiffViewer diff={output!} />}

      {/* Plain output — tree-indented, truncated */}
      {!showDiff && visibleLines.length > 0 && (
        <Box flexDirection="column">
          {visibleLines.map((line, i) => (
            i === 0 ? (
              <TreeConnector key={i}>
                <Text dimColor={status === 'success'}>{line}</Text>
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

      {/* Error message with tree connector */}
      {status === 'error' && errorMessage && (
        <Box flexDirection="column">
          {errorMessage.split('\n').map((line, i) => (
            i === 0 ? (
              <TreeConnector key={i}>
                <Text color="red">{line}</Text>
              </TreeConnector>
            ) : (
              <Text key={i} color="red">{`    ${line}`}</Text>
            )
          ))}
        </Box>
      )}

      {/* Show more details for web fetch if available in args */}
      {name === 'web_fetch' && args?.url && status === 'success' && (
        <Text dimColor>{`    URL: ${args.url}`}</Text>
      )}
    </ToolCallBlock>
  );
};
