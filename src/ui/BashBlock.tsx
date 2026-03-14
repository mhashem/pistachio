/**
 * @component BashBlock
 * @part Tool Execution
 * @description A specialized UI block for rendering `run_shell_command` outputs.
 * Implements head/tail truncation for long outputs and highlights test results.
 *
 * @example
 * ● Bash(ls -la) [RUN]
 *   └ file1.txt
 *     ... 12 lines omitted ...
 *     README.md
 */
import React from 'react';
import { Box, Text } from 'ink';
import { ToolCallBlock } from './ToolCallBlock.js';
import { TreeConnector } from './TreeConnector.js';
import { BadgeChip } from './BadgeChip.js';
import { isTestCommand } from './toolHelpers.js';
import type { ToolStatusEntry } from './helpers.js';
import type { StatusDotVariant } from './StatusDot.js';
import { theme } from './theme.js';

const HEAD_LINES = 5;
const TAIL_LINES = 3;
const MAX_OUTPUT_LINES = 10;

interface BashBlockProps {
  toolStatus: ToolStatusEntry;
}

/**
 * Specialized block for `run_shell_command`:
 *
 *   ● Bash(command) [RUN]
 *     └ first 5 lines
 *       ... (+N lines, M chars omitted) ...
 *       last 3 lines
 */
export const BashBlock: React.FC<BashBlockProps> = ({ toolStatus }) => {
  const { status, output, errorMessage, args, durationMs, rationale } = toolStatus;
  const command = toolStatus.command ?? args?.command ?? '';

  const variant: StatusDotVariant =
    status === 'success' ? 'success' : status === 'error' ? 'error' : 'warning';

  const showTestBadge = isTestCommand(command);

  const outputLines = output ? output.split('\n').filter((l) => l.trim() !== '') : [];
  const totalChars = output?.length ?? 0;

  let visibleLines: string[] = [];
  let isTruncated = false;
  let linesOmitted = 0;

  if (outputLines.length > MAX_OUTPUT_LINES) {
    isTruncated = true;
    const head = outputLines.slice(0, HEAD_LINES);
    const tail = outputLines.slice(-TAIL_LINES);
    visibleLines = [...head, 'OMITTED_MARKER', ...tail];
    linesOmitted = outputLines.length - HEAD_LINES - TAIL_LINES;
  } else {
    visibleLines = outputLines;
  }

  return (
    <ToolCallBlock toolName="Bash" args={command} variant={variant} durationMs={durationMs} rationale={rationale}>
      {showTestBadge && (
        <Box marginBottom={0}>
          <BadgeChip label="TEST" variant="run" />
        </Box>
      )}

      {/* Output lines */}
      {visibleLines.length > 0 && (
        <Box flexDirection="column">
          {visibleLines.map((line, i) => {
            if (line === 'OMITTED_MARKER') {
              return (
                <Box key={`omitted-${i}`} marginLeft={4} marginY={0.5}>
                  <Text dimColor color="gray" italic>
                    {`... ${linesOmitted} lines omitted (${(totalChars / 1024).toFixed(1)} KB total) ...`}
                  </Text>
                </Box>
              );
            }

            return i === 0 ? (
              <Box key={i}>
                <Text color="gray">{theme.geometric.treeCorner} </Text>
                <Text>{line}</Text>
              </Box>
            ) : (
              <Text key={i} dimColor={false}>
                {`    ${line}`}
              </Text>
            );
          })}
        </Box>
      )}

      {/* Exit code and truncation indicator */}
      {status === 'success' && (
        <Box marginLeft={4}>
          <Text dimColor color="gray">
            {`exit 0`}
            {isTruncated ? ` · ${outputLines.length} lines total` : ''}
          </Text>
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
          <Box marginLeft={4}>
            <Text dimColor color="red">exit non-zero</Text>
          </Box>
        </Box>
      )}
    </ToolCallBlock>
  );
};
