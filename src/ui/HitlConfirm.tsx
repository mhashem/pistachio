/**
 * @component HitlConfirm
 * @part Human-in-the-Loop (HITL)
 * @description A critical safety gate that requires user approval before the agent executes high-risk tools.
 * Includes diff previews for file edits and interactive "Yes/No/All" selection.
 */
import React from 'react';
import { Box, Text, useInput } from 'ink';
import { theme } from './theme.js';
import { KeyboardHint } from './KeyboardHint.js';
import { DiffViewer } from './DiffViewer.js';

const OPTIONS = [
  { label: 'Yes',                             value: 'yes'       as const },
  { label: 'Yes, always for this tool',       value: 'allow_tool' as const },
  { label: 'Yes, allow all tools this session', value: 'allow_all' as const },
  { label: 'No',                              value: 'no'        as const },
];

/** "Always" covers one shell command or fetched host (PermissionManager.addSessionAllow), any other tool entirely. */
export const alwaysLabel = (toolName?: string) =>
  toolName === 'run_shell_command'
    ? 'Yes, always for this command'
    : toolName === 'web_fetch'
      ? 'Yes, always for this domain'
      : 'Yes, always for this tool';

interface HitlConfirmProps {
  toolName: string;
  message?: string;
  /** Unified diff to preview before approving (for file-modifying tools). */
  diffPreview?: string;
  /** confirmed=true means approved; allowTool=true means auto-approve this tool; allowAll=true means auto-approve all. */
  onResult: (confirmed: boolean, allowTool?: boolean, allowAll?: boolean) => void;
}

/**
 * Bordered approval dialog with 4 numbered options:
 *   1. Yes
 *   2. Yes, always for this tool (shell: this command)
 *   3. Yes, allow all tools this session
 *   4. No
 *
 * Navigation: ↑↓ arrow keys, number keys 1-4, Enter to confirm, Esc/n to deny.
 */
export const HitlConfirm: React.FC<HitlConfirmProps> = ({ toolName, message, diffPreview, onResult }) => {
  const [selected, setSelected] = React.useState(0);

  useInput((input, key) => {
    if (key.upArrow) {
      setSelected((s) => Math.max(0, s - 1));
    } else if (key.downArrow) {
      setSelected((s) => Math.min(OPTIONS.length - 1, s + 1));
    } else if (input === '1') {
      onResult(true);
    } else if (input === '2') {
      onResult(true, true);
    } else if (input === '3') {
      onResult(true, false, true);
    } else if (input === '4') {
      onResult(false);
    } else if (key.return) {
      const v = OPTIONS[selected].value;
      if (v === 'yes') onResult(true);
      else if (v === 'allow_tool') onResult(true, true);
      else if (v === 'allow_all') onResult(true, false, true);
      else onResult(false);
    } else if (key.escape || input === 'n' || input === 'N') {
      onResult(false);
    }
  });

  return (
    <Box
      flexDirection="column"
      borderStyle="round"
      borderColor={theme.colors.warning}
      paddingX={2}
      paddingY={1}
      marginY={1}
    >
      <Text color={theme.colors.warning} bold>
        {'approval required'}
      </Text>
      <Text>{''}</Text>
      <Text bold>{toolName}</Text>
      {message && <Text dimColor>{message}</Text>}
      {diffPreview && <DiffViewer diff={diffPreview} />}
      <Text>{''}</Text>
      {OPTIONS.map((opt, i) => (
        <Box key={i}>
          <Text color={i === selected ? theme.colors.warning : undefined}>
            {i === selected ? '› ' : '  '}
          </Text>
          <Text bold={i === selected}>
            {`${i + 1}. ${opt.value === 'allow_tool' ? alwaysLabel(toolName) : opt.label}`}
          </Text>
        </Box>
      ))}
      <Text>{''}</Text>
      <KeyboardHint>{'↑↓ navigate  ·  Enter confirm  ·  Esc cancel'}</KeyboardHint>
    </Box>
  );
};
