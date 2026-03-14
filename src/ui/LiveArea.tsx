/**
 * @component LiveArea
 * @description The running-phase live section: reasoning block, file progress,
 * streaming checklist, todo list, progress status with running tools, streaming response.
 * Extracted from App.tsx lines 2488–2580.
 */
import React from 'react';
import { Box, Text } from 'ink';
import { ThoughtBlock } from './ThoughtBlock.js';
import { HierarchicalTaskGrid } from './HierarchicalTaskGrid.js';
import { FileReadProgress } from './FileReadProgress.js';
import { StreamingChecklist } from './StreamingChecklist.js';
import { ProgressStatus } from './ProgressStatus.js';
import { PipelineTracker } from './PipelineTracker.js';
import { FeedbackLog } from './FeedbackLog.js';
import { getArgSummary } from './toolHelpers.js';
import { parseTasks } from './toolHelpers.js';
import { theme } from './theme.js';
import type { AppState, FeedbackEvent, ThoughtItem } from './state/types.js';
import type { ToolStatusEntry } from './helpers.js';
import chalk from 'chalk';

interface LiveAreaProps {
  state: AppState;
  startTime: number;
  sharedState: {
    stepResults: any;
    plan?: { steps: any[] };
    triageResult: { rationale?: string | null };
  };
  dispatch: React.Dispatch<any>;
  showFeedbackLog: boolean;
}

export const LiveArea: React.FC<LiveAreaProps> = ({
  state,
  startTime,
  sharedState,
  dispatch,
  showFeedbackLog,
}) => {
  if (state.phase.type !== 'running') return null;

  const runningTools = state.toolStatuses.filter((t) => t.status === 'running');
  const latestFeedback = state.feedbackLog.slice(-3);
  const latestToolDetail = state.feedbackLog
    .filter((e): e is Extract<FeedbackEvent, { type: 'tool-detail' }> => e.type === 'tool-detail')
    .slice(-1)[0];

  return (
    <>
      {/* Task tracker — toggled by ctrl+t */}
      {state.showTaskTracker && (
        <HierarchicalTaskGrid
          stepResults={sharedState.stepResults}
          totalSteps={sharedState.plan?.steps.length || 0}
          toolStatuses={state.toolStatuses}
        />
      )}

      {/* Live reasoning block — streams in real-time as the model thinks */}
      {state.liveReasoning && (
        <ThoughtBlock
          text={state.liveReasoning}
          isExpanded={state.liveReasoningExpanded}
          isLive
          onToggle={() => dispatch({ type: 'TOGGLE_LIVE_REASONING' })}
        />
      )}

      {/* Live thoughts */}
      {state.thoughts.length > 0 && (
        <Box flexDirection="column">
          {state.thoughts.map((t: ThoughtItem) => (
            <ThoughtBlock
              key={t.id}
              text={t.text}
              isExpanded={t.isExpanded}
              onToggle={() => dispatch({ type: 'TOGGLE_THOUGHT', id: t.id })}
            />
          ))}
        </Box>
      )}

      {/* File read progress */}
      {state.streamChunks.length === 0 && state.readFileCount > 0 && (
        <FileReadProgress
          fileCount={state.readFileCount}
          currentFile={state.currentReadFile}
        />
      )}

      {state.streamChunks.length === 0 && (
        <StreamingChecklist items={parseTasks(state.streamChunks)} />
      )}

      {/* Live Todo list */}
      {state.todoListContent && (
        <Box flexDirection="column" marginY={1}>
          {state.todoListContent.split('\n').map((line, i) => (
            <Box key={i}>
              <Text dimColor color={line.includes('✔') ? 'green' : 'gray'}>
                {line}
              </Text>
            </Box>
          ))}
        </Box>
      )}

      {/* Pipeline tracker during orchestration */}
      {state.pipelineStage && (
        <PipelineTracker
          activeAgent={state.activeAgent}
          pipelineStage={state.pipelineStage}
          feedbackLog={state.feedbackLog}
        />
      )}

      {state.streamChunks.length === 0 && (
        <ProgressStatus
          elapsedMs={Date.now() - startTime}
          sessionElapsedMs={state.sessionStartMs ? Date.now() - state.sessionStartMs : 0}
          thinkingDurationMs={state.liveReasoning ? Date.now() - startTime : undefined}
          inputTokens={state.lastInputTokens}
          outputTokens={state.lastOutputTokens}
          pipelineStage={state.pipelineStage}
          activeAgent={state.activeAgent}
          rationale={sharedState.triageResult.rationale}
          toolDetail={latestToolDetail?.detail}
          recentEvents={latestFeedback}
          stepProgress={state.stepProgress}
          activeSubagent={state.activeSubagent}
        >
          {!state.showTaskTracker && (
            <Box flexDirection="column">
              {runningTools.map((t: ToolStatusEntry, i: number) => (
                <Box key={i} marginLeft={1} flexWrap="wrap">
                  <Text color="gray">{theme.icons.treeCorner} </Text>
                  <Text>{t.name}</Text>
                  <Text dimColor color="gray">{`   ${getArgSummary(t)}`}</Text>
                </Box>
              ))}
            </Box>
          )}
        </ProgressStatus>
      )}

      {state.streamChunks.length > 0 && (
        <Box flexDirection="column">
          <Text>{chalk.cyan(`${theme.icons.agent} pistachio`)}</Text>
          <Text>{''}</Text>
          <Text>{state.streamChunks.join('')}</Text>
        </Box>
      )}

      {/* Toggleable feedback log */}
      {showFeedbackLog && (
        <FeedbackLog events={state.feedbackLog} />
      )}
    </>
  );
};
