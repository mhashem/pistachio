/**
 * @module hooks/useAgentBridge
 * @description Encapsulates all useEffect callback wiring between the agent core
 * and the React UI. Extracted from App.tsx lines 646–877.
 */
import { useCallback, useEffect, useRef } from 'react';
import type { AgentCoreV2 } from '../../core/agent.js';
import type { SpinnerFns } from '../../tools/ai-sdk-adapter.js';
import type {
  ToolStatusFns,
  HitlFns,
  ClarificationFns,
  HitlResponse,
  PauseFns,
} from '../helpers.js';
import type { Action, StaticItem, FeedbackEvent } from '../state/types.js';
import type { StepLimitSummary, StepLogEntry } from '../../core/llm-stream.js';
import chalk from 'chalk';

/** Format a single step log entry for the terminal summary. */
function formatStepLine(entry: StepLogEntry, allEntries: StepLogEntry[]): string {
  const result = entry.resultSummary
    ? entry.resultSummary.length > 60
      ? entry.resultSummary.slice(0, 57) + '...'
      : entry.resultSummary
    : '';
  const resultDisplay = entry.error
    ? `\u2718 ${result}`
    : result
      ? `${result.length.toLocaleString()} chars`
      : '';

  const idx = allEntries.indexOf(entry);
  const prev = idx > 0 ? allEntries[idx - 1] : null;
  const repeated =
    prev && prev.tool === entry.tool && prev.argsSummary === entry.argsSummary
      ? '  \u2190 repeated'
      : '';

  const argDisplay =
    entry.argsSummary.length > 50 ? entry.argsSummary.slice(0, 47) + '...' : entry.argsSummary;

  return `   ${entry.step}. ${entry.tool}(${argDisplay}) \u2192 ${resultDisplay}${repeated}`;
}

const EDIT_TOOLS = new Set([
  'write_file',
  'edit_file',
  'multi_edit',
  'delete_file',
  'move_file',
  'create_directory',
  'patch_file',
]);

interface UseAgentBridgeParams {
  agent: AgentCoreV2;
  spinnerFns: SpinnerFns;
  toolStatusFns: ToolStatusFns;
  hitlFns: HitlFns;
  clarificationFns: ClarificationFns;
  pauseFns?: PauseFns;
  dispatch: React.Dispatch<Action>;
  setStaticItems: React.Dispatch<React.SetStateAction<StaticItem[]>>;
  autoApproveRef: React.MutableRefObject<boolean>;
  acceptEditsRef: React.MutableRefObject<boolean>;
  liveReasoningRef: React.MutableRefObject<string>;
}

export function useAgentBridge({
  agent,
  spinnerFns,
  toolStatusFns,
  hitlFns,
  clarificationFns,
  pauseFns,
  dispatch,
  setStaticItems,
  autoApproveRef,
  acceptEditsRef,
  liveReasoningRef,
}: UseAgentBridgeParams): void {
  // Track file reads for FileReadProgress
  const readFileCountRef = useRef(0);
  const toolRationalesRef = useRef(new Map<string, string>());

  // C1: HITL batching — debounce concurrent requests within 100ms window
  const hitlBatchBuffer = useRef<
    Array<{
      toolName: string;
      message?: string;
      diffPreview?: string;
      resolve: (value: HitlResponse) => void;
    }>
  >([]);
  const hitlBatchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flushHitlBatch = useCallback(() => {
    const batch = hitlBatchBuffer.current.splice(0);
    hitlBatchTimer.current = null;
    if (batch.length === 0) return;

    if (batch.length === 1) {
      const req = batch[0];
      dispatch({
        type: 'SET_HITL',
        toolName: req.toolName,
        message: req.message,
        diffPreview: req.diffPreview,
        resolve: (ok: boolean) => req.resolve({ confirmed: ok }),
        resolveWithOptions: (ok: boolean, allowTool?: boolean, allowAll?: boolean) =>
          req.resolve({ confirmed: ok, allowTool, allowAll }),
      });
    } else {
      const batchRequests = batch.map((req) => ({
        toolName: req.toolName,
        message: req.message,
        diffPreview: req.diffPreview,
        resolve: (confirmed: boolean, allowTool?: boolean, allowAll?: boolean) => {
          req.resolve({ confirmed, allowTool, allowAll });
        },
      }));
      dispatch({ type: 'SET_HITL_BATCH', requests: batchRequests });
    }
  }, [dispatch]);

  // Wire spinnerFns to dispatch
  useEffect(() => {
    const origStop = spinnerFns.stop;
    const origStart = spinnerFns.start;
    spinnerFns.stop = () => {
      dispatch({ type: 'SET_SPINNER', text: null });
      origStop();
    };
    spinnerFns.start = (text: string) => {
      dispatch({ type: 'SET_SPINNER', text });
      origStart(text);
    };
  }, [spinnerFns, dispatch]);

  // Wire hitlFns to dispatch — check autoApprove ref + acceptEdits for auto-bypass
  useEffect(() => {
    hitlFns.request = (toolName: string, message?: string, diffPreview?: string) => {
      if (autoApproveRef.current) {
        dispatch({
          type: 'FEEDBACK_EVENT',
          event: { type: 'auto-approved', toolName, reason: 'allowAll', timestamp: Date.now() },
        });
        return Promise.resolve({ confirmed: true });
      }
      if (acceptEditsRef.current && EDIT_TOOLS.has(toolName)) {
        dispatch({
          type: 'FEEDBACK_EVENT',
          event: { type: 'auto-approved', toolName, reason: 'acceptEdits', timestamp: Date.now() },
        });
        return Promise.resolve({ confirmed: true });
      }
      return new Promise((resolve) => {
        hitlBatchBuffer.current.push({ toolName, message, diffPreview, resolve });
        if (!hitlBatchTimer.current) {
          hitlBatchTimer.current = setTimeout(flushHitlBatch, 100);
        }
      });
    };
  }, [hitlFns, flushHitlBatch, autoApproveRef, acceptEditsRef, dispatch]);

  // Wire clarificationFns to dispatch
  useEffect(() => {
    clarificationFns.request = (question: string): Promise<string> => {
      return new Promise<string>((resolve) => {
        dispatch({ type: 'SET_ASKING', question, resolve });
      });
    };
  }, [clarificationFns, dispatch]);

  // Wire toolStatusFns to dispatch + static items
  useEffect(() => {
    toolStatusFns.onStart = (id: string, name: string, args?: any) => {
      const reasoning = liveReasoningRef.current;
      let rationale: string | undefined = undefined;
      const matches = [...reasoning.matchAll(/\*\*Summary\*\*:\s*([^\n]+)/g)];
      if (matches.length > 0) {
        rationale = matches[matches.length - 1][1].trim();
        toolRationalesRef.current.set(id, rationale);
      }

      dispatch({ type: 'TOOL_STATUS', entry: { id, name, args, status: 'running', rationale } });

      // Emit tool-detail feedback event with enriched context
      let detail = `${name}`;
      if (name === 'read_file' && args?.path) {
        readFileCountRef.current++;
        dispatch({ type: 'SET_READ_PROGRESS', count: readFileCountRef.current, file: args.path });
        detail = `reading ${args.path}`;
      } else if (name === 'search_files' && args?.pattern) {
        detail = `searching for "${args.pattern}"`;
      } else if (name === 'run_shell_command' && args?.command) {
        detail = `$ ${args.command.length > 60 ? args.command.slice(0, 57) + '...' : args.command}`;
      } else if ((name === 'write_file' || name === 'edit_file') && args?.path) {
        detail = `writing ${args.path}`;
      } else if (name === 'find_files' && args?.pattern) {
        detail = `finding files matching "${args.pattern}"`;
      }
      dispatch({
        type: 'FEEDBACK_EVENT',
        event: { type: 'tool-detail', id, detail, timestamp: Date.now() },
      });
    };

    toolStatusFns.onEnd = (
      id: string,
      name: string,
      success: boolean,
      errorMessage?: string,
      output?: string,
      extra?: Record<string, any>,
    ) => {
      const rationale = toolRationalesRef.current.get(id);
      toolRationalesRef.current.delete(id);

      const entry = success
        ? { id, name, status: 'success' as const, output, rationale, ...extra }
        : { id, name, status: 'error' as const, errorMessage, rationale };

      // Update active todo list if this was a todo tool
      if (success && (name === 'todo_write' || name === 'todo_read') && output) {
        const parts = output.split('\n\n');
        if (parts.length > 1) {
          dispatch({ type: 'SET_TODO_LIST', content: parts.slice(1).join('\n\n') });
        } else if (name === 'todo_read') {
          dispatch({ type: 'SET_TODO_LIST', content: output });
        }
      }

      dispatch({ type: 'TOOL_STATUS', entry });
      setStaticItems((prev) => [
        ...prev,
        {
          id: `tool-${id}-${Date.now()}`,
          type: 'tool' as const,
          toolStatus: entry,
        },
      ]);
    };

    // Wire onEvent for granular feedback
    (toolStatusFns as any).onEvent = (event: FeedbackEvent) => {
      dispatch({ type: 'FEEDBACK_EVENT', event });
    };
  }, [toolStatusFns, dispatch, setStaticItems, liveReasoningRef]);

  // Wire onStepProgress
  useEffect(() => {
    agent.onStepProgress = (step, maxSteps, toolName) => {
      dispatch({ type: 'STEP_PROGRESS', step, maxSteps });
      dispatch({
        type: 'FEEDBACK_EVENT',
        event: {
          type: 'step-progress',
          step,
          maxSteps,
          toolName,
          agentRole: agent.profile?.name,
          timestamp: Date.now(),
        },
      });
    };
  }, [agent, dispatch]);

  // Wire onTurnStart
  useEffect(() => {
    agent.onTurnStart = (turn, agentRole, contextPct) => {
      dispatch({
        type: 'FEEDBACK_EVENT',
        event: {
          type: 'turn-start',
          turn,
          agentRole,
          contextPct,
          timestamp: Date.now(),
        },
      });
    };
  }, [agent, dispatch]);

  // Wire onFeedback
  useEffect(() => {
    agent.onFeedback = (event) => dispatch({ type: 'FEEDBACK_EVENT', event });
  }, [agent, dispatch]);

  // Wire onReasoning
  useEffect(() => {
    agent.onReasoning = (chunk: string) => {
      liveReasoningRef.current += chunk;
      dispatch({ type: 'APPEND_REASONING', chunk });
      dispatch({
        type: 'FEEDBACK_EVENT',
        event: {
          type: 'reasoning-available',
          reasoningLength: chunk.length,
          timestamp: Date.now(),
        },
      });
    };
  }, [agent, dispatch, liveReasoningRef]);

  // Wire onTokens
  useEffect(() => {
    agent.onTokens = (inputTokens: number, outputTokens: number) => {
      dispatch({ type: 'SET_TOKENS', inputTokens, outputTokens });
    };
  }, [agent, dispatch]);

  // Wire onPipelineEvent
  useEffect(() => {}, [agent, dispatch]);

  // C1: Wire onDoomLoopPause
  useEffect(() => {
    agent.onDoomLoopPause = () => {
      pauseFns?.pause();
      dispatch({ type: 'PAUSE_RUN' });
      setStaticItems((prev) => [
        ...prev,
        {
          id: `doom-${Date.now()}`,
          type: 'system' as const,
          content: chalk.red.bold(
            '  Doom loop detected (L3) — agent paused. Resume or type guidance.',
          ),
        },
      ]);
    };
  }, [agent, pauseFns, dispatch, setStaticItems]);

  // Wire onMaxStepsReached
  useEffect(() => {
    agent.onMaxStepsReached = (summary: StepLimitSummary) => {
      dispatch({ type: 'INTERRUPT_RUN' });
      const stopReason = summary.loopDetected
        ? 'Loop detected — consecutive identical calls with same output'
        : summary.finishReason === 'length'
          ? 'Token output limit reached'
          : `Step limit reached (${summary.stepCount}/${summary.maxSteps})`;

      const entries = summary.stepLog;
      let stepLines: string[];
      if (entries.length <= 15) {
        stepLines = entries.map((e) => formatStepLine(e, entries));
      } else {
        const head = entries.slice(0, 7);
        const tail = entries.slice(-7);
        stepLines = [
          ...head.map((e) => formatStepLine(e, entries)),
          `     ... ${entries.length - 14} more steps ...`,
          ...tail.map((e) => formatStepLine(e, entries)),
        ];
      }

      const summaryText =
        `  \u26A0  Agent stopped after ${summary.stepCount}/${summary.maxSteps} steps` +
        (summary.loopDetected ? ' (loop detected)' : '') +
        '\n\n' +
        (stepLines.length > 0 ? '   Steps taken:\n' + stepLines.join('\n') + '\n\n' : '') +
        `   Stop reason: ${stopReason}\n` +
        '   The agent will ask for guidance on how to proceed.';

      setStaticItems((prev) => [
        ...prev,
        {
          id: `max-steps-${Date.now()}`,
          type: 'user' as const,
          content: chalk.yellow(summaryText),
        },
      ]);

      const logForLLM = entries
        .map(
          (e) =>
            `  ${e.step}. ${e.tool}(${e.argsSummary}) → ${e.error ? 'ERROR: ' : ''}${e.resultSummary || '(no output)'}`,
        )
        .join('\n');

      agent.injectSyntheticContext(
        'SYSTEM NOTICE: You have hit the maximum step limit. You may be stuck in a loop — ' +
          'repeating the same actions without progress. STOP making tool calls. Instead, ' +
          'summarize what you have tried so far, explain what is blocking you, and ask the ' +
          'user for specific guidance on how to proceed. Do NOT retry the same approach.\n\n' +
          `Stop reason: ${stopReason}\n` +
          `Steps completed (${summary.stepCount}/${summary.maxSteps}):\n${logForLLM}`,
      );
    };
  }, [agent, dispatch, setStaticItems]);

  // Reset read file count ref on START_RUN - we expose this for the component
  // The actual reset happens in the reducer; this ref tracks the count for toolStatusFns
  useEffect(() => {
    // readFileCountRef is reset in the closure by checking current state
    readFileCountRef.current = 0;
  }, []);
}

/** Expose the readFileCountRef for resetting — used by App.tsx when starting a run. */
export { EDIT_TOOLS };
