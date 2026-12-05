/**
 * @component HitlBatchConfirm
 * @part Human-in-the-Loop (HITL) Batching
 * @description Shows multiple pending tool approvals in a single dialog.
 * When the AI SDK fires multiple unsafe tools in a single step, this component
 * collects them and lets the user approve/deny them as a batch.
 */
import React from 'react';
import { Box, Text, useInput } from 'ink';
import { theme } from './theme.js';
import { KeyboardHint } from './KeyboardHint.js';
import { alwaysLabel } from './HitlConfirm.js';

export interface BatchedToolRequest {
  toolName: string;
  message?: string;
  diffPreview?: string;
  resolve: (confirmed: boolean, allowTool?: boolean, allowAll?: boolean) => void;
}

interface HitlBatchConfirmProps {
  requests: BatchedToolRequest[];
  onComplete: () => void;
}

const BATCH_OPTIONS = [
  { label: 'Approve all', value: 'approve_all' as const },
  { label: 'Deny all', value: 'deny_all' as const },
  { label: 'Review individually', value: 'individual' as const },
];

/**
 * Batch approval dialog for multiple concurrent HITL requests.
 * Options:
 *   1. Approve all
 *   2. Deny all
 *   3. Review individually (falls back to one-by-one)
 */
export const HitlBatchConfirm: React.FC<HitlBatchConfirmProps> = ({
  requests,
  onComplete,
}) => {
  const [selected, setSelected] = React.useState(0);
  const [reviewing, setReviewing] = React.useState(false);
  const [reviewIdx, setReviewIdx] = React.useState(0);
  const [reviewSelected, setReviewSelected] = React.useState(0);

  const INDIVIDUAL_OPTIONS = [
    { label: 'Yes', value: 'yes' as const },
    { label: alwaysLabel(requests[reviewIdx]?.toolName), value: 'allow_tool' as const },
    { label: 'No', value: 'no' as const },
  ];

  useInput((input, key) => {
    if (reviewing) {
      // Individual review mode
      if (key.upArrow) {
        setReviewSelected((s) => Math.max(0, s - 1));
      } else if (key.downArrow) {
        setReviewSelected((s) => Math.min(INDIVIDUAL_OPTIONS.length - 1, s + 1));
      } else if (input === '1') {
        resolveIndividual('yes');
      } else if (input === '2') {
        resolveIndividual('allow_tool');
      } else if (input === '3') {
        resolveIndividual('no');
      } else if (key.return) {
        resolveIndividual(INDIVIDUAL_OPTIONS[reviewSelected].value);
      } else if (key.escape || input === 'n' || input === 'N') {
        resolveIndividual('no');
      }
      return;
    }

    // Batch mode
    if (key.upArrow) {
      setSelected((s) => Math.max(0, s - 1));
    } else if (key.downArrow) {
      setSelected((s) => Math.min(BATCH_OPTIONS.length - 1, s + 1));
    } else if (input === '1') {
      approveAll();
    } else if (input === '2') {
      denyAll();
    } else if (input === '3') {
      setReviewing(true);
    } else if (key.return) {
      const v = BATCH_OPTIONS[selected].value;
      if (v === 'approve_all') approveAll();
      else if (v === 'deny_all') denyAll();
      else setReviewing(true);
    } else if (key.escape) {
      denyAll();
    }
  });

  const approveAll = () => {
    for (const req of requests) {
      req.resolve(true);
    }
    onComplete();
  };

  const denyAll = () => {
    for (const req of requests) {
      req.resolve(false);
    }
    onComplete();
  };

  const resolveIndividual = (value: 'yes' | 'allow_tool' | 'no') => {
    const req = requests[reviewIdx];
    if (value === 'yes') {
      req.resolve(true);
    } else if (value === 'allow_tool') {
      req.resolve(true, true);
    } else {
      req.resolve(false);
    }

    if (reviewIdx < requests.length - 1) {
      setReviewIdx(reviewIdx + 1);
      setReviewSelected(0);
    } else {
      onComplete();
    }
  };

  if (reviewing) {
    const current = requests[reviewIdx];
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
          {`review ${reviewIdx + 1}/${requests.length}`}
        </Text>
        <Text>{''}</Text>
        <Text bold>{current.toolName}</Text>
        {current.message && <Text dimColor>{current.message}</Text>}
        <Text>{''}</Text>
        {INDIVIDUAL_OPTIONS.map((opt, i) => (
          <Box key={i}>
            <Text color={i === reviewSelected ? theme.colors.warning : undefined}>
              {i === reviewSelected ? '› ' : '  '}
            </Text>
            <Text bold={i === reviewSelected}>{`${i + 1}. ${opt.label}`}</Text>
          </Box>
        ))}
        <Text>{''}</Text>
        <KeyboardHint>{'↑↓ navigate  ·  Enter confirm  ·  Esc deny'}</KeyboardHint>
      </Box>
    );
  }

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
        {`batch approval — ${requests.length} tools pending`}
      </Text>
      <Text>{''}</Text>
      {requests.map((req, i) => (
        <Box key={i}>
          <Text dimColor>{'  '}</Text>
          <Text bold>{req.toolName}</Text>
          {req.message && <Text dimColor>{` — ${req.message.slice(0, 60)}`}</Text>}
        </Box>
      ))}
      <Text>{''}</Text>
      {BATCH_OPTIONS.map((opt, i) => (
        <Box key={i}>
          <Text color={i === selected ? theme.colors.warning : undefined}>
            {i === selected ? '› ' : '  '}
          </Text>
          <Text bold={i === selected}>{`${i + 1}. ${opt.label}`}</Text>
        </Box>
      ))}
      <Text>{''}</Text>
      <KeyboardHint>{'↑↓ navigate  ·  Enter confirm  ·  Esc deny all'}</KeyboardHint>
    </Box>
  );
};
