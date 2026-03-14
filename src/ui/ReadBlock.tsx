/**
 * @component ReadBlock
 * @part Tool Execution
 * @description A specialized UI block for rendering `read_file` results.
 * Includes "read-aware" metadata like line counts and file paths.
 */
import React from 'react';
import { Text } from 'ink';
import { ToolCallBlock } from './ToolCallBlock.js';
import { TreeConnector } from './TreeConnector.js';
import { getArgSummary } from './toolHelpers.js';
import type { ToolStatusEntry } from './helpers.js';
import type { StatusDotVariant } from './StatusDot.js';

interface ReadBlockProps {
  toolStatus: ToolStatusEntry;
}

/**
 * Specialized block for `read_file`, `read_file_window`, `web_fetch`:
 *
 *   ● Read(filepath)
 *     └ Read N lines (N bytes)
 *
 *   ● Fetch(url)
 *     └ Fetched N chars
 */
export const ReadBlock: React.FC<ReadBlockProps> = ({ toolStatus }) => {
  const { name, status, output, errorMessage, durationMs, rationale } = toolStatus;
  const arg = getArgSummary(toolStatus);

  const variant: StatusDotVariant =
    status === 'success' ? 'success' : status === 'error' ? 'error' : 'warning';

  const label = name === 'web_fetch' ? 'Fetch' : 'Read';

  // Build summary
  let summary = '';
  const wasTruncated = output?.includes('[…truncated') || output?.includes('[...truncated');
  if (output) {
    if (name === 'web_fetch') {
      summary = `Fetched ${(output.length / 1024).toFixed(1)} KB`;
    } else {
      const lines = output.split('\n').length;
      const kb = (output.length / 1024).toFixed(1);
      summary = `Read ${lines} lines (${kb} KB)${wasTruncated ? ' [truncated]' : ''}`;
    }
  }

  return (
    <ToolCallBlock toolName={label} args={arg} variant={variant} durationMs={durationMs} rationale={rationale}>
      {summary && (
        <TreeConnector>
          <Text dimColor>{summary}</Text>
        </TreeConnector>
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
