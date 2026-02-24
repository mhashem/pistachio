import React from 'react';
import { Box, Text } from 'ink';
import { ToolCallBlock } from './ToolCallBlock.js';
import { TreeConnector } from './TreeConnector.js';
import { BadgeChip } from './BadgeChip.js';
import { CollapsibleRegion } from './CollapsibleRegion.js';
import { isTestCommand } from './toolHelpers.js';
import type { ToolStatusEntry } from './helpers.js';
import type { StatusDotVariant } from './StatusDot.js';

const MAX_OUTPUT_LINES = 8;

interface BashBlockProps {
  toolStatus: ToolStatusEntry;
}

/**
 * Specialized block for `run_shell_command`:
 *
 *   ● Bash(command) [RUN]
 *     └ first line of output
 *       second line
 *       ... +N lines
 */
export const BashBlock: React.FC<BashBlockProps> = ({ toolStatus }) => {
  const { status, output, errorMessage, args } = toolStatus;
  const command = toolStatus.command ?? args?.command ?? '';

  const variant: StatusDotVariant =
    status === 'success' ? 'success' : status === 'error' ? 'error' : 'warning';

  const showTestBadge = isTestCommand(command);

  const outputLines = output
    ? output.split('\n').filter((l) => l.trim() !== '')
    : [];
  const truncated = outputLines.length > MAX_OUTPUT_LINES;
  const visibleLines = outputLines.slice(0, MAX_OUTPUT_LINES);

  return (
    <ToolCallBlock toolName="Bash" args={command} variant={variant}>
      {showTestBadge && (
        <Box marginBottom={0}>
          <BadgeChip label="TEST" variant="run" />
        </Box>
      )}

      {/* Output lines */}
      {visibleLines.length > 0 && (
        <Box flexDirection="column">
          {visibleLines.map((line, i) => (
            i === 0 ? (
              <TreeConnector key={i}>
                <Text>{line}</Text>
              </TreeConnector>
            ) : (
              <Text key={i} dimColor={false}>{`    ${line}`}</Text>
            )
          ))}
          {truncated && (
            <CollapsibleRegion totalLines={outputLines.length} visibleLines={MAX_OUTPUT_LINES} />
          )}
        </Box>
      )}

      {/* Error message */}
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
    </ToolCallBlock>
  );
};
