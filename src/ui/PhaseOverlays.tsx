/**
 * @component PhaseOverlays
 * @description Phase-specific overlay renders: error box, onboarding, pause menu,
 * HITL, HITL batch, plan approval, clarification, continuation gate.
 * Extracted from App.tsx lines 2582–2686.
 */
import React from 'react';
import { Box, Text } from 'ink';
import { Onboarding } from './Onboarding.js';
import { PauseMenu } from './PauseMenu.js';
import { HitlConfirm } from './HitlConfirm.js';
import { HitlBatchConfirm } from './HitlBatchConfirm.js';
import { ClarificationPrompt } from './ClarificationPrompt.js';
import { ContinuationGate } from './ContinuationGate.js';
import { theme } from './theme.js';
import type { AppPhase, Action } from './state/types.js';
import type { PauseFns } from './helpers.js';

interface PhaseOverlaysProps {
  phase: AppPhase;
  dispatch: React.Dispatch<Action>;
  pauseFns?: PauseFns;
  handleSubmit: (text: string) => void;
}

export const PhaseOverlays: React.FC<PhaseOverlaysProps> = ({
  phase,
  dispatch,
  pauseFns,
  handleSubmit,
}) => {
  return (
    <>
      {phase.type === 'error' && (
        <Box
          flexDirection="column"
          borderStyle="round"
          borderColor={theme.colors.error}
          paddingX={2}
          paddingY={1}
          marginY={1}
        >
          {phase.isAuth ? (
            <>
              <Text color={theme.colors.error} bold>{`${theme.icons.error}  Authentication failed`}</Text>
              <Text dimColor>{'Your API key was rejected by the provider.'}</Text>
              <Text dimColor>{'Fix: pistachio config set apiKey <your-key>'}</Text>
            </>
          ) : (
            <Text color={theme.colors.error}>{`${theme.icons.error}  ${phase.message}`}</Text>
          )}
          <Text dimColor>{'Details: .agent/logs/debug.log'}</Text>
          <Text>{''}</Text>
          <Text dimColor>{'Press any key to continue'}</Text>
        </Box>
      )}

      {phase.type === 'onboarding' && (
        <Onboarding onComplete={() => dispatch({ type: 'FINISH_ONBOARDING' })} />
      )}

      {phase.type === 'paused' && pauseFns && (
        <PauseMenu
          onResume={async () => {
            await pauseFns.resume();
            dispatch({ type: 'RESUME_RUN' });
          }}
          onCancel={() => {
            pauseFns.cancel();
            dispatch({ type: 'CANCEL_RUN' });
          }}
        />
      )}

      {phase.type === 'hitl' && (
        <HitlConfirm
          toolName={phase.toolName}
          message={phase.message}
          diffPreview={phase.diffPreview}
          onResult={(confirmed, allowTool, allowAll) => {
            if (allowAll) dispatch({ type: 'SET_AUTO_APPROVE' });
            if (phase.resolveWithOptions) {
              phase.resolveWithOptions(confirmed, allowTool, allowAll);
            } else {
              phase.resolve(confirmed);
            }
            dispatch({ type: 'RESOLVE_HITL' });
          }}
        />
      )}

      {phase.type === 'hitl_batch' && (
        <HitlBatchConfirm
          requests={phase.requests}
          onComplete={() => {
            dispatch({ type: 'RESOLVE_HITL_BATCH' });
          }}
        />
      )}

      {phase.type === 'plan-approval' && (
        <Box flexDirection="column" paddingX={2} marginY={1} borderStyle="single" borderColor="yellow">
          <Text bold color="yellow">  Plan Review</Text>
          <Text>{phase.planContent.slice(0, 2000)}{phase.planContent.length > 2000 ? '\n  ...(truncated)' : ''}</Text>
          <Box marginTop={1}>
            <Text bold>  [A]pprove  [R]eject  Re[f]ine</Text>
          </Box>
        </Box>
      )}

      {phase.type === 'asking' && (
        <ClarificationPrompt
          question={phase.question}
          onAnswer={(answer) => {
            phase.resolve(answer);
            dispatch({ type: 'RESOLVE_ASKING' });
          }}
        />
      )}

      {phase.type === 'interrupted' && (
        <ContinuationGate
          lastResponse={phase.lastResponse}
          onResult={(choice) => {
            if (choice === 'continue') {
              handleSubmit('Please continue with the remaining steps in your plan.');
            } else {
              dispatch({ type: 'CLEAR_ERROR' });
            }
          }}
        />
      )}
    </>
  );
};
