/**
 * @component App
 * @part Root Layout
 * @description The main entry point for the Pistachio UI.
 * Coordinates the global application state, orchestrates agent turns,
 * manages input routing, and renders the primary viewport components.
 *
 * Decomposed in Sprint 62 — state, hooks, commands, and render sections
 * are extracted into dedicated modules.
 */
import React, { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { Box, Static, useApp, useInput } from 'ink';
import { reducer, initialState } from './state/index.js';
import type { StaticItem, FeedbackEvent } from './state/types.js';
import { StaticHistoryItem } from './StaticHistory.js';
import { LiveArea } from './LiveArea.js';
import { PhaseOverlays } from './PhaseOverlays.js';
import { StatusBar } from './StatusBar.js';
import { InputPrompt } from './InputPrompt.js';
import { useAgentBridge } from './hooks/useAgentBridge.js';
import { handleCommand } from './commands/index.js';
import type { CommandContext } from './commands/index.js';
import {
  expandMentions,
  formatErrorMessage,
  type HistoryEntry,
  type HitlFns,
  type ClarificationFns,
  isAuthError,
  logError,
  type ToolStatusFns,
} from './helpers.js';
import type { AgentCoreV2 } from '../core/agent.js';
import { COMPACTION_STAGE1_PCT } from '../core/agent.js';
import type { SpinnerFns } from '../tools/ai-sdk-adapter.js';
import type { SnapshotManager } from '../snapshots/snapshot-manager.js';
import type { CustomCommand } from '../core/command-loader.js';
import type { AgentProfile } from '../core/agent-profiles.js';
import type { AgentRegistry } from '../core/agent-registry.js';
import type { SessionStore } from '../core/session-store.js';
import { theme } from './theme.js';
import chalk from 'chalk';
import TerminalRenderer from 'marked-terminal';
import { marked } from 'marked';
import { config } from '../core/config.js';

// ---------------------------------------------------------------------------
// marked setup
// ---------------------------------------------------------------------------
marked.setOptions({
  renderer: new TerminalRenderer({
    code: chalk.cyan,
    blockquote: chalk.gray.italic,
    firstHeading: chalk.cyan.bold,
    strong: chalk.white.bold,
  }) as any,
});

const renderMarkdown = (text: string): string => {
  try {
    return marked(text) as string;
  } catch {
    return text;
  }
};

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------
interface AppProps {
  agent: AgentCoreV2;
  providerName: string;
  modelName?: string;
  envVarCount: number;
  spinnerFns: SpinnerFns;
  toolStatusFns: ToolStatusFns;
  hitlFns: HitlFns;
  clarificationFns: ClarificationFns;
  snapshotManager?: SnapshotManager;
  showOnboarding?: boolean;
  customCommands?: CustomCommand[];
  planModeRef?: { current: boolean };
  profileRef?: { current: AgentProfile | undefined };
  sessionStore?: SessionStore;
  planSessionRef?: { current: import('../core/plan-session.js').PlanSession | null };
  pauseFns?: import('./helpers.js').PauseFns;
  hookRunner?: import('../hooks/hook-runner.js').HookRunner;
  skills?: import('../types/agent.js').Skill[];
  agentRegistry?: AgentRegistry;
  todoStoreRef?: { current: import('../tools/todo.js').TodoStore };
}

// ---------------------------------------------------------------------------
// App
// ---------------------------------------------------------------------------
export const App: React.FC<AppProps> = ({
  agent,
  providerName,
  modelName,
  envVarCount,
  spinnerFns,
  toolStatusFns,
  hitlFns,
  clarificationFns,
  snapshotManager,
  showOnboarding,
  customCommands = [],
  planModeRef,
  profileRef,
  sessionStore,
  planSessionRef,
  pauseFns,
  hookRunner,
  skills = [],
  agentRegistry,
  todoStoreRef,
}) => {
  const { exit } = useApp();
  const [state, dispatch] = useReducer(reducer, initialState);
  const ctrlCCount = useRef(0);
  const isStreaming = config.get('streaming') ?? (process.env.LLM_RESPONSE !== 'blocking');
  const [staticItems, setStaticItemsRaw] = useState<StaticItem[]>([
    { id: 'banner', type: 'banner', providerName, envVarCount },
  ]);
  const [showFeedbackLog, setShowFeedbackLog] = useState(false);

  // T3-3: Cap static items at 500
  const MAX_STATIC_ITEMS = 500;
  const setStaticItems: typeof setStaticItemsRaw = useCallback(
    (updater) => {
      setStaticItemsRaw((prev) => {
        const next = typeof updater === 'function' ? updater(prev) : updater;
        if (next.length <= MAX_STATIC_ITEMS) return next;
        const banner = next.find(i => i.type === 'banner');
        const rest = next.filter(i => i.type !== 'banner').slice(-(MAX_STATIC_ITEMS - 1));
        return banner ? [banner, ...rest] : rest.slice(-MAX_STATIC_ITEMS);
      });
    },
    [],
  );

  const turnCounter = useRef(0);
  const branchPoints = useRef<Map<string, { messages: any[]; history: HistoryEntry[] }>>(new Map());
  const liveReasoningRef = useRef<string>('');
  const thoughtsRef = useRef<import('./state/types.js').ThoughtItem[]>([]);
  const autoApproveRef = useRef(false);
  const acceptEditsRef = useRef(false);

  // Sync refs with state
  useEffect(() => { liveReasoningRef.current = state.liveReasoning; }, [state.liveReasoning]);
  useEffect(() => { thoughtsRef.current = state.thoughts; }, [state.thoughts]);
  useEffect(() => { autoApproveRef.current = state.autoApprove; }, [state.autoApprove]);
  useEffect(() => { acceptEditsRef.current = state.permissionMode === 'acceptEdits'; }, [state.permissionMode]);

  // Sync plan mode + permission mode state to mutable refs
  useEffect(() => {
    if (planModeRef) planModeRef.current = state.planMode;
    if (profileRef) {
      import('../core/agent-profiles.js').then(({ BUILD_PROFILE, PLAN_PROFILE }) => {
        profileRef.current = state.planMode ? PLAN_PROFILE : BUILD_PROFILE;
      });
    }
  }, [state.planMode, planModeRef, profileRef]);

  // Start with onboarding if needed
  useEffect(() => {
    if (showOnboarding) dispatch({ type: 'SET_ONBOARDING' });
  }, [showOnboarding]);

  // Wire all callback bridges via extracted hook
  useAgentBridge({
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
  });

  // ---------------------------------------------------------------------------
  // handleSubmit — processes user input
  // ---------------------------------------------------------------------------
  const handleSubmit = useCallback(
    async (text: string) => {
      const trimmed = text.trim();
      if (!trimmed) return;

      const lower = trimmed.toLowerCase();

      // Exit commands handled separately
      if (lower === 'exit' || lower === 'quit' || lower === '/exit' || lower === '/quit') {
        exit();
        return;
      }

      // Build command context
      const cmdCtx: CommandContext = {
        agent,
        dispatch,
        setStaticItems,
        state: {
          history: state.history,
          planMode: state.planMode,
          vimMode: state.vimMode,
        },
        snapshotManager,
        sessionStore,
        hookRunner,
        agentRegistry,
        customCommands,
        skills,
        planModeRef,
        profileRef,
        planSessionRef,
        providerName,
        modelName,
        envVarCount,
        isStreaming,
        turnCounter,
        ctrlCCount,
        branchPoints,
        toolStatusFns,
        todoStoreRef,
      };

      // Try slash commands first
      if (trimmed.startsWith('/') || lower === 'exit' || lower === 'quit') {
        const result = await handleCommand(trimmed, cmdCtx);
        if (result.handled) return;
      }

      // U5: ! Bash Mode — run shell command directly
      if (trimmed.startsWith('!')) {
        const cmd = trimmed.slice(1).trim();
        if (!cmd) return;

        turnCounter.current++;
        const turnId = turnCounter.current;

        setStaticItems((prev) => [
          ...prev,
          { id: `user-${turnId}`, type: 'user-badge', text: trimmed },
        ]);

        let output: string;
        let success = true;
        try {
          const { execSync } = await import('child_process');
          output = execSync(cmd, {
            encoding: 'utf-8',
            maxBuffer: 5 * 1024 * 1024,
            timeout: 30_000,
            cwd: process.cwd(),
          });
        } catch (err: unknown) {
          success = false;
          const execErr = err as { stdout?: string; stderr?: string; message?: string };
          output = (execErr.stdout || '') + (execErr.stderr || '') || execErr.message || String(err);
        }

        const displayOutput = output.length > 10_000
          ? output.slice(0, 10_000) + `\n... (truncated, ${output.length.toLocaleString()} chars total)`
          : output;

        const statusIcon = success ? chalk.green('✓') : chalk.red('✗');
        setStaticItems((prev) => [
          ...prev,
          {
            id: `bash-${turnId}`, type: 'user' as const,
            content: `\n  ${statusIcon} ${chalk.dim('$')} ${chalk.bold(cmd)}\n${chalk.dim(displayOutput)}\n`,
          },
        ]);

        const contextOutput = output.length > 50_000
          ? output.slice(0, 50_000) + '\n[...truncated]'
          : output;
        agent.injectSyntheticContext(
          `[User ran shell command directly]\n$ ${cmd}\n\nExit: ${success ? 0 : 'non-zero'}\nOutput:\n${contextOutput}`,
        );
        return;
      }

      // ---- Process regular user message ----
      ctrlCCount.current = 0;
      turnCounter.current++;
      const turnId = turnCounter.current;

      const { expanded: expandedInput, loaded: loadedFiles, images: mentionImages } = await expandMentions(trimmed);
      if (loadedFiles.length > 0) {
        setStaticItems((prev) => [
          ...prev,
          { id: `loaded-${turnId}`, type: 'loaded', files: loadedFiles },
        ]);
      }

      if (mentionImages.length > 0 && agent.imageBuffer) {
        for (const img of mentionImages) {
          agent.imageBuffer.push(img);
        }
      }

      dispatch({ type: 'ADD_USER_MESSAGE', content: trimmed });
      setStaticItems((prev) => [
        ...prev,
        { id: `user-${turnId}`, type: 'user-badge', text: trimmed },
      ]);

      dispatch({ type: 'START_RUN' });
      snapshotManager?.startTurn();

      const startTime = Date.now();
      let fullResponse = '';

      let contextPrefix = '';
      if (toolStatusFns.lastTestFailure) {
        const failure = toolStatusFns.lastTestFailure.slice(0, 2000);
        contextPrefix = `[CONTEXT — Last test run failed. Use this to inform your fix:]\n${failure}\n\n`;
        toolStatusFns.lastTestFailure = undefined;
      }

      let agentInput: string;
      if (state.planMode && planSessionRef?.current) {
        const { buildPlanSyntheticMessage } = await import('../core/plan-prompts.js');
        const synthetic = buildPlanSyntheticMessage(planSessionRef.current);
        agentInput = `${synthetic}\n\n${contextPrefix}${expandedInput}`;
      } else if (state.planMode) {
        agentInput = `[PLAN MODE — read-only exploration, do NOT modify files]\n${contextPrefix}${expandedInput}`;
      } else {
        agentInput = `${contextPrefix}${expandedInput}`;
      }

      if (todoStoreRef?.current && turnCounter.current % 5 === 0 && turnCounter.current > 0) {
        const reminder = todoStoreRef.current.reminderText();
        if (reminder) agentInput = `${reminder}\n\n${agentInput}`;
      }

      try {
        if (isStreaming) {
          const stream = agent.streamChat(agentInput);
          for await (const chunk of stream) {
            if (state.phase.type === 'running' && (state.phase as any).cancelled) break;
            fullResponse += chunk;
            dispatch({ type: 'STREAM_CHUNK', chunk });
          }
        } else {
          fullResponse = await agent.chat(agentInput);
          // Simulate progressive text reveal for better UX in blocking mode
          const CHARS_PER_TICK = 60;
          const TICK_MS = 12;
          let offset = 0;
          while (offset < fullResponse.length) {
            const end = Math.min(offset + CHARS_PER_TICK, fullResponse.length);
            dispatch({ type: 'STREAM_CHUNK', chunk: fullResponse.slice(offset, end) });
            offset = end;
            if (offset < fullResponse.length) {
              await new Promise(r => setTimeout(r, TICK_MS));
            }
          }
        }
      } catch (error: unknown) {
        logError(error, 'Chat');
        dispatch({ type: 'SET_ERROR', message: formatErrorMessage(error), isAuth: isAuthError(error) });
        return;
      }

      const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);

      const lastCostNum = agent.getLastTurnCost();
      const sessionCostNum = agent.getSessionCost();
      const turnCostStr = lastCostNum > 0 ? `~$${lastCostNum.toFixed(4)}` : undefined;
      const sessionCostStr = sessionCostNum > 0 ? `~$${sessionCostNum.toFixed(4)}` : '';

      // Freeze live reasoning
      const frozenReasoning = liveReasoningRef.current;
      liveReasoningRef.current = '';
      if (frozenReasoning) {
        setStaticItems((prev) => [
          ...prev,
          { id: `thought-${turnId}`, type: 'thought' as const, content: frozenReasoning },
        ]);
      }

      // Freeze live thoughts
      const liveThoughts = thoughtsRef.current;
      if (liveThoughts.length > 0) {
        const firstLine = (text: string) => {
          const first = text.split('\n').find((l) => l.trim()) ?? text;
          return first.length > 60 ? first.slice(0, 60) + '…' : first;
        };
        setStaticItems((prev) => [
          ...prev,
          ...liveThoughts.map((t) => ({
            id: `frozen-${t.id}`,
            type: 'thought' as const,
            content: t.text,
            elapsed: firstLine(t.text),
          })),
        ]);
      }

      if (fullResponse) {
        const renderedContent = isStreaming ? fullResponse : renderMarkdown(fullResponse);
        const usagePct = agent.getTokenUsagePct();
        const usageItems: StaticItem[] = [];

        if (usagePct >= COMPACTION_STAGE1_PCT) {
          const pctStr = Math.round(usagePct * 100);
          const barLen = 20;
          const filled = Math.round(usagePct * barLen);
          const bar = '█'.repeat(filled) + '░'.repeat(barLen - filled);
          const color = usagePct >= 0.90 ? chalk.red : chalk.yellow;
          usageItems.push({
            id: `ctx-${turnId}`,
            type: 'user' as const,
            content: color(`  [${bar}] ${pctStr}% context used — run /compact to free space`),
          });
        }

        setStaticItems((prev) => [
          ...prev,
          { id: `assistant-${turnId}`, type: 'assistant', content: renderedContent },
          {
            id: `timing-${turnId}`, type: 'timing', elapsed,
            elapsedMs: Date.now() - startTime, cost: turnCostStr,
          },
          ...usageItems,
        ]);
      }

      dispatch({ type: 'FINISH_RUN', response: fullResponse, sessionCostStr });
    },
    [agent, isStreaming, state.history, state.phase, state.planMode, exit, snapshotManager],
  );

  // ---------------------------------------------------------------------------
  // Key bindings
  // ---------------------------------------------------------------------------

  // T key — toggle reasoning; ctrl+t — toggle task tracker
  useInput(
    (input, key) => {
      if (key.ctrl && input === 't') {
        dispatch({ type: 'TOGGLE_TASK_TRACKER' });
      } else if (input === 't' || input === 'T') {
        if (state.liveReasoning) {
          dispatch({ type: 'TOGGLE_LIVE_REASONING' });
        } else if (state.thoughts.length > 0) {
          const last = state.thoughts[state.thoughts.length - 1];
          dispatch({ type: 'TOGGLE_THOUGHT', id: last.id });
        }
      } else if (input === 'f' || input === 'F') {
        setShowFeedbackLog(prev => !prev);
      }
    },
    { isActive: state.phase.type === 'running' },
  );

  // Ctrl+P pause during running phase
  useInput(
    (input, key) => {
      if (key.ctrl && input === 'p') {
        if (pauseFns) {
          pauseFns.pause();
          dispatch({ type: 'PAUSE_RUN' });
        }
      }
    },
    { isActive: state.phase.type === 'running' },
  );

  // Ctrl+B — background current task
  useInput(
    (input, key) => {
      if (key.ctrl && input === 'b') {
        dispatch({ type: 'CANCEL_RUN' });
        setStaticItems(prev => [...prev, {
          id: `bg-${Date.now()}`, type: 'system' as const,
          content: chalk.yellow('  Task moved to background.'),
        }]);
      }
    },
    { isActive: state.phase.type === 'running' },
  );

  // Ctrl+F×2 — kill background tasks
  const lastCtrlFRef = useRef<number>(0);
  useInput(
    (input, key) => {
      if (key.ctrl && input === 'f') {
        const now = Date.now();
        if (now - lastCtrlFRef.current < 3000 && state.backgroundTasks.length > 0) {
          for (const task of state.backgroundTasks) { task.abort?.abort(); }
          dispatch({ type: 'KILL_BACKGROUND_TASKS' });
          setStaticItems(prev => [...prev, {
            id: `bg-kill-${Date.now()}`, type: 'system' as const,
            content: chalk.red(`  Killed ${state.backgroundTasks.length} background task(s).`),
          }]);
          lastCtrlFRef.current = 0;
        } else {
          lastCtrlFRef.current = now;
        }
      }
    },
    { isActive: state.phase.type === 'idle' },
  );

  // Double-Esc to rewind
  const lastEscRef = useRef<number>(0);
  useInput(
    (_input, key) => {
      if (key.escape) {
        const now = Date.now();
        if (now - lastEscRef.current < 500 && snapshotManager) {
          snapshotManager.undo().then(result => {
            if (result) {
              setStaticItems(prev => [...prev, {
                id: `esc-undo-${Date.now()}`, type: 'system' as const,
                content: chalk.yellow('  Esc×2 — Undid last file changes.'),
              }]);
            }
          });
          lastEscRef.current = 0;
        } else {
          lastEscRef.current = now;
        }
      }
    },
    { isActive: state.phase.type === 'idle' },
  );

  // Plan approval key handling
  useInput(
    (input) => {
      if (state.phase.type !== 'plan-approval') return;
      const lower = input.toLowerCase();
      if (lower === 'a') {
        (state.phase as any).resolve('approve');
        dispatch({ type: 'RESOLVE_PLAN_APPROVAL' });
      } else if (lower === 'r') {
        (state.phase as any).resolve('reject');
        dispatch({ type: 'RESOLVE_PLAN_APPROVAL' });
      } else if (lower === 'f') {
        (state.phase as any).resolve('refine');
        dispatch({ type: 'RESOLVE_PLAN_APPROVAL' });
      }
    },
    { isActive: state.phase.type === 'plan-approval' },
  );

  // Ctrl+L — clear screen
  useInput(
    (input, key) => {
      if (key.ctrl && input === 'l') {
        setStaticItems([{ id: 'banner', type: 'banner', providerName, envVarCount }]);
      }
    },
    { isActive: state.phase.type === 'idle' || state.phase.type === 'interrupted' },
  );

  // Shift+Tab — cycle permission mode
  useInput(
    (_input, key) => {
      if (key.tab && key.shift) {
        dispatch({ type: 'CYCLE_PERMISSION_MODE' });
      }
    },
    { isActive: state.phase.type === 'idle' || state.phase.type === 'interrupted' },
  );

  // Ctrl+C handling
  useInput(
    (input, key) => {
      if (key.ctrl && input === 'c') {
        if (state.phase.type === 'running') {
          ctrlCCount.current++;
          if (ctrlCCount.current >= 2) {
            dispatch({ type: 'CANCEL_RUN' });
          }
        } else {
          exit();
        }
      } else if (state.phase.type === 'error') {
        dispatch({ type: 'CLEAR_ERROR' });
      }
    },
    { isActive: state.phase.type !== 'idle' },
  );

  // ---------------------------------------------------------------------------
  // Derived state for StatusBar
  // ---------------------------------------------------------------------------
  const runningTools = state.toolStatuses.filter(t => t.status === 'running');
  const currentToolName = runningTools.length > 0 ? runningTools[runningTools.length - 1].name : undefined;

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------
  return (
    <Box flexDirection="column">
      {/* Static items */}
      <Static items={staticItems}>
        {(item) => <StaticHistoryItem key={item.id} item={item} />}
      </Static>

      {/* Live area — running phase content */}
      <LiveArea
        state={state}
        startTime={state.phase.type === 'running' ? state.phase.startTime : Date.now()}
        sharedState={agent.getSharedState()}
        dispatch={dispatch}
        showFeedbackLog={showFeedbackLog}
      />

      {/* Phase overlays — error, onboarding, HITL, etc. */}
      <PhaseOverlays
        phase={state.phase}
        dispatch={dispatch}
        pauseFns={pauseFns}
        handleSubmit={handleSubmit}
      />

      <StatusBar
        modelName={modelName ?? providerName}
        providerName={providerName}
        usagePct={agent.getTokenUsagePct()}
        phase={state.phase.type}
        sessionCost={state.sessionCostStr || undefined}
        planMode={state.planMode}
        planPhase={planSessionRef?.current?.phase}
        planPhaseName={
          planSessionRef?.current
            ? (() => { const phases: Record<number, string> = { 1: 'Explore', 2: 'Plan' }; return phases[planSessionRef.current.phase]; })()
            : undefined
        }
        autoApprove={state.autoApprove}
        permissionMode={state.permissionMode}
        lastInputTokens={state.lastInputTokens}
        lastOutputTokens={state.lastOutputTokens}
        backgroundTaskCount={state.backgroundTasks.filter(t => t.status === 'running').length}
        effortLevel={config.get('effortLevel') ?? 'balanced'}
        currentTool={currentToolName}
        hasHooks={!!hookRunner}
      />

      {(state.phase.type === 'idle' || state.phase.type === 'running') && (
        <Box borderStyle="round" borderColor={theme.colors.border} paddingX={1} width="100%">
          <InputPrompt
            onSubmit={handleSubmit}
            extraCommands={customCommands}
            dimmed={state.phase.type === 'running'}
            vimMode={state.vimMode}
          />
        </Box>
      )}
    </Box>
  );
};
