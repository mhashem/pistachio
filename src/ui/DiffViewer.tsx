/**
 * @component DiffViewer
 * @part Code Review & Editing
 * @description A visualizer for pending or completed file modifications.
 * Parses standard diff formats and applies color coding (red for removals, green for additions).
 */
import React from 'react';
import { Box, Text } from 'ink';
import chalk from 'chalk';

// ---------------------------------------------------------------------------
// Diff line parser
// ---------------------------------------------------------------------------

type DiffLine =
  | { kind: 'header'; text: string }
  | { kind: 'hunk'; text: string; oldStart: number; newStart: number }
  | { kind: 'removed'; oldLine: number; newLine: null; text: string }
  | { kind: 'added'; oldLine: null; newLine: number; text: string }
  | { kind: 'context'; oldLine: number; newLine: number; text: string }
  | { kind: 'meta'; text: string };

function parseDiff(raw: string): DiffLine[] {
  const result: DiffLine[] = [];
  let oldLine = 1;
  let newLine = 1;

  for (const line of raw.split('\n')) {
    if (line.startsWith('--- ') || line.startsWith('+++ ') || line.startsWith('Index: ') || line.startsWith('diff --git')) {
      result.push({ kind: 'header', text: line });
    } else if (line.startsWith('@@')) {
      const m = line.match(/@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
      oldLine = m ? parseInt(m[1], 10) : oldLine;
      newLine = m ? parseInt(m[2], 10) : newLine;
      result.push({ kind: 'hunk', text: line, oldStart: oldLine, newStart: newLine });
    } else if (line.startsWith('-')) {
      result.push({ kind: 'removed', oldLine: oldLine++, newLine: null, text: line.slice(1) });
    } else if (line.startsWith('+')) {
      result.push({ kind: 'added', oldLine: null, newLine: newLine++, text: line.slice(1) });
    } else if (line.startsWith(' ') || line === '') {
      result.push({ kind: 'context', oldLine: oldLine++, newLine: newLine++, text: line.slice(1) });
    } else if (line.length > 0) {
      result.push({ kind: 'meta', text: line });
    }
  }
  return result;
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export const DiffViewer: React.FC<{ diff: string }> = ({ diff }) => {
  const lines = parseDiff(diff);

  const renderLine = (l: DiffLine, i: number): React.ReactElement => {
    const oldNum = l.kind === 'removed' || l.kind === 'context' ? String(l.oldLine).padStart(4) : '    ';
    const newNum = l.kind === 'added' || l.kind === 'context' ? String(l.newLine).padStart(4) : '    ';

    const lineNumbers = (
      <Text dimColor>
        <Text>{oldNum}</Text>
        <Text>{' │ '}</Text>
        <Text>{newNum}</Text>
        <Text>{' │ '}</Text>
      </Text>
    );

    if (l.kind === 'header') {
      return (
        <Box key={i}>
          <Text bold color="white">{l.text}</Text>
        </Box>
      );
    }

    if (l.kind === 'hunk') {
      return (
        <Box key={i} marginY={0}>
          <Text color="cyan">{`     │      │ `}</Text>
          <Text color="cyan" italic>{l.text}</Text>
        </Box>
      );
    }

    if (l.kind === 'meta') {
      return <Text key={i} dimColor>{`     │      │ ${l.text}`}</Text>;
    }

    if (l.kind === 'removed') {
      return (
        <Box key={i}>
          {lineNumbers}
          <Box backgroundColor="red" flexGrow={1}>
            <Text color="white">{`- ${l.text}`}</Text>
          </Box>
        </Box>
      );
    }

    if (l.kind === 'added') {
      return (
        <Box key={i}>
          {lineNumbers}
          <Box backgroundColor="green" flexGrow={1}>
            <Text color="black" bold>{`+ ${l.text}`}</Text>
          </Box>
        </Box>
      );
    }

    // context
    return (
      <Box key={i}>
        {lineNumbers}
        <Text>{`  ${l.text}`}</Text>
      </Box>
    );
  };

  return (
    <Box
      flexDirection="column"
      paddingX={1}
      marginY={1}
    >
      {lines.map(renderLine)}
    </Box>
  );
};

/** Returns true if the string looks like a unified diff. */
export const isDiffOutput = (s: string): boolean => {
  const lines = s.split('\n').slice(0, 5);
  return lines.some(l => 
    l.startsWith('--- ') || 
    l.startsWith('+++ ') || 
    l.startsWith('diff --git') || 
    l.startsWith('@@ ') ||
    l.startsWith('Index: ')
  );
};
