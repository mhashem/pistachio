import React from 'react';
import { Box, Text } from 'ink';
import chalk from 'chalk';

// ---------------------------------------------------------------------------
// Diff line parser
// ---------------------------------------------------------------------------

type DiffLine =
  | { kind: 'header'; text: string }
  | { kind: 'hunk'; text: string; oldStart: number; newStart: number }
  | { kind: 'removed'; lineNo: number; text: string }
  | { kind: 'added'; lineNo: number; text: string }
  | { kind: 'context'; lineNo: number; text: string };

function parseDiff(raw: string): DiffLine[] {
  const result: DiffLine[] = [];
  let oldLine = 1;
  let newLine = 1;

  for (const line of raw.split('\n')) {
    if (line.startsWith('--- ') || line.startsWith('+++ ') || line.startsWith('Index: ') || line.startsWith('diff --git')) {
      result.push({ kind: 'header', text: line });
    } else if (line.startsWith('@@')) {
      // Parse @@ -a,b +c,d @@ header
      const m = line.match(/@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
      oldLine = m ? parseInt(m[1], 10) : oldLine;
      newLine = m ? parseInt(m[2], 10) : newLine;
      result.push({ kind: 'hunk', text: line, oldStart: oldLine, newStart: newLine });
    } else if (line.startsWith('-')) {
      result.push({ kind: 'removed', lineNo: oldLine++, text: line.slice(1) });
    } else if (line.startsWith('+')) {
      result.push({ kind: 'added', lineNo: newLine++, text: line.slice(1) });
    } else if (line.startsWith(' ') || line === '') {
      result.push({ kind: 'context', lineNo: newLine, text: line.slice(1) });
      oldLine++;
      newLine++;
    }
  }
  return result;
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export const DiffViewer: React.FC<{ diff: string }> = ({ diff }) => {
  const cols = Math.max((process.stdout.columns || 80) - 6, 40);
  const lines = parseDiff(diff);

  const renderLine = (l: DiffLine, i: number): React.ReactElement => {
    if (l.kind === 'header') {
      return <Text key={i} dimColor>{l.text}</Text>;
    }
    if (l.kind === 'hunk') {
      return <Text key={i} dimColor>{l.text}</Text>;
    }

    const num = String(l.lineNo).padStart(4);

    if (l.kind === 'removed') {
      const row = (`${num}  -${l.text}`).padEnd(cols);
      return <Text key={i}>{chalk.bgRedBright.white(row)}</Text>;
    }
    if (l.kind === 'added') {
      const row = (`${num}  +${l.text}`).padEnd(cols);
      return <Text key={i}>{chalk.bgGreenBright.black(row)}</Text>;
    }
    // context
    return <Text key={i} dimColor>{`${num}   ${l.text}`}</Text>;
  };

  return (
    <Box
      flexDirection="column"
      borderStyle="single"
      borderLeft={true}
      borderRight={false}
      borderTop={false}
      borderBottom={false}
      borderColor="green"
      marginLeft={1}
      marginY={1}
    >
      {lines.map(renderLine)}
    </Box>
  );
};

/** Returns true if the string looks like a unified diff. */
export const isDiffOutput = (s: string): boolean =>
  s.startsWith('--- ') || s.startsWith('Index: ') || s.startsWith('diff --git');
