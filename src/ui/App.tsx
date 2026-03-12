/**
 * @component App
 * @part Root Layout
 * @description The main entry point for the Pistachio UI.
 * Coordinates the global application state, orchestrates agent turns,
 * manages input routing, and renders the primary viewport components
 * (StatusBar, InputPrompt, Static history items).
 */
import React, { useCallback, useEffect, useReducer, useRef } from 'react';
import { ThoughtBlock } from './ThoughtBlock.js';
import { Box, Static, Text, useApp, useInput } from 'ink';
import { Spinner } from '@inkjs/ui';
import { Banner } from './Banner.js';
import { theme } from './theme.js';
import { HierarchicalTaskGrid } from './HierarchicalTaskGrid.js';
import { StatusBar } from './StatusBar.js';
import { getArgSummary, getToolCategory } from './toolHelpers.js';
import { BashBlock } from './BashBlock.js';
import { UpdateBlock } from './UpdateBlock.js';
import { ReadBlock } from './ReadBlock.js';
import { GenericToolBlock } from './GenericToolBlock.js';
import { AgentMessage } from './AgentMessage.js';
import { SessionTimer } from './SessionTimer.js';
import { UserInputBadge } from './UserInputBadge.js';
import { ProgressStatus } from './ProgressStatus.js';
import { StreamingChecklist } from './StreamingChecklist.js';
import { FileReadProgress } from './FileReadProgress.js';
import { parseTasks } from './toolHelpers.js';
import {
  expandMentions,
  formatErrorMessage,
  type HistoryEntry,
  type HitlFns,
  type HitlResponse,
  type ClarificationFns,
  isAuthError,
  logError,
  type ToolStatusEntry,
  type ToolStatusFns,
} from './helpers.js';
import { InputPrompt } from './InputPrompt.js';
import { HitlConfirm } from './HitlConfirm.js';
import { HitlBatchConfirm } from './HitlBatchConfirm.js';
import { ClarificationPrompt } from './ClarificationPrompt.js';
import { PauseMenu } from './PauseMenu.js';
import { ContinuationGate } from './ContinuationGate.js';
import { Onboarding } from './Onboarding.js';
import { AgentCoreV2, COMPACTION_STAGE1_PCT } from '../core/agent.js';
import type { StepLimitSummary, StepLogEntry } from '../core/llm-stream.js';
import type { SpinnerFns } from '../tools/ai-sdk-adapter.js';
import type { SnapshotManager } from '../snapshots/snapshot-manager.js';
import type { CustomCommand } from '../core/command-loader.js';
import { expandCommandTemplate } from '../core/command-loader.js';
import type { AgentProfile } from '../core/agent-profiles.js';
import type { AgentRegistry } from '../core/agent-registry.js';
import type { SessionStore } from '../core/session-store.js';
import chalk from 'chalk';
import figures from 'figures';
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
// MaxSteps summary helpers
// ---------------------------------------------------------------------------

/** Format a single step log entry for the terminal summary. */
function formatStepLine(entry: StepLogEntry, allEntries: StepLogEntry[]): string {
  const status = entry.error ? '\u2718' : '\u2713';
  const result = entry.resultSummary
    ? entry.resultSummary.length > 60
      ? entry.resultSummary.slice(0, 57) + '...'
      : entry.resultSummary
    : '';
  const resultDisplay = entry.error ? `\u2718 ${result}` : result ? `${result.length.toLocaleString()} chars` : '';

  // Detect repeated calls — same tool + same args as the previous entry
  const idx = allEntries.indexOf(entry);
  const prev = idx > 0 ? allEntries[idx - 1] : null;
  const repeated =
    prev && prev.tool === entry.tool && prev.argsSummary === entry.argsSummary ? '  \u2190 repeated' : '';

  const argDisplay = entry.argsSummary.length > 50 ? entry.argsSummary.slice(0, 47) + '...' : entry.argsSummary;

  return `   ${entry.step}. ${entry.tool}(${argDisplay}) \u2192 ${resultDisplay}${repeated}`;
}

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

interface ThoughtItem {
  id: string;
  text: string;
  isExpanded: boolean;
}

type AppPhase =
  | { type: 'onboarding' }
  | { type: 'idle' }
  | { type: 'running'; startTime: number; cancelled: boolean }
  | { type: 'interrupted'; lastResponse: string }
  | { type: 'hitl'; toolName: string; message?: string; diffPreview?: string; resolve: (ok: boolean) => void; resolveWithOptions?: (ok: boolean, allowTool?: boolean, allowAll?: boolean) => void }
  | { type: 'hitl_batch'; requests: import('./HitlBatchConfirm.js').BatchedToolRequest[] }
  | { type: 'asking'; question: string; resolve: (answer: string) => void }
  | { type: 'error'; message: string; isAuth: boolean }
  | { type: 'paused' }
  | { type: 'plan-approval'; planContent: string; resolve: (action: 'approve' | 'reject' | 'refine', feedback?: string) => void };

/** T2-1: Background task tracking. */
interface BackgroundTask {
  id: string;
  description: string;
  promise: Promise<string>;
  status: 'running' | 'completed' | 'failed';
  result?: string;
  startTime: number;
  abort?: AbortController;
}

interface AppState {
  phase: AppPhase;
  history: HistoryEntry[];
  streamChunks: string[];
  toolStatuses: ToolStatusEntry[];
  spinnerText: string | null;
  thoughts: ThoughtItem[];
  liveReasoning: string;           // accumulates reasoning chunks live during a turn
  liveReasoningExpanded: boolean;  // collapsed/expanded state of the live reasoning block
  showTaskTracker: boolean;        // toggled by ctrl+t during running phase
  autoApprove: boolean;            // set by "Yes, allow all" in HITL dialog
  wasInterrupted: boolean;         // true if turn hit step limit/loop
  /** Cumulative session cost string, e.g. "~$0.0042". Empty when unknown. */
  sessionCostStr: string;
  /** Sprint 35: Plan mode — read-only exploration */
  planMode: boolean;
  /** I2: Permission mode — cycles default → acceptEdits → plan → default */
  permissionMode: 'default' | 'acceptEdits' | 'plan';
  /** S46: Orchestration state tracking */
  pipelineStage: string | null;
  activeAgent: string | null;
  /** Token counts from last completed stream — available after stream ends. */
  lastInputTokens?: number;
  lastOutputTokens?: number;
  /** Session-level start time (set on first user message). */
  sessionStartMs: number;
  /** File read progress tracking during agent execution. */
  readFileCount: number;
  currentReadFile: string;
  /** Live checklist content for todo_write/todo_read tools. */
  todoListContent: string | null;
  /** T2-1: Background tasks. */
  backgroundTasks: BackgroundTask[];
  /** U1: Vim-style keybindings for input prompt. */
  vimMode: boolean;
}

type Action =
  | { type: 'SET_ONBOARDING' }
  | { type: 'FINISH_ONBOARDING' }
  | { type: 'START_RUN' }
  | { type: 'STREAM_CHUNK'; chunk: string }
  | { type: 'FINISH_RUN'; response: string; sessionCostStr?: string }
  | { type: 'INTERRUPT_RUN' }
  | { type: 'CANCEL_RUN' }
  | { type: 'ADD_USER_MESSAGE'; content: string }
  | { type: 'SET_SPINNER'; text: string | null }
  | { type: 'TOOL_STATUS'; entry: ToolStatusEntry }
  | { type: 'ADD_THOUGHT'; text: string }
  | { type: 'TOGGLE_THOUGHT'; id: string }
  | { type: 'APPEND_REASONING'; chunk: string }
  | { type: 'TOGGLE_LIVE_REASONING' }
  | { type: 'SET_HITL'; toolName: string; message?: string; diffPreview?: string; resolve: (ok: boolean) => void; resolveWithOptions?: (ok: boolean, allowTool?: boolean, allowAll?: boolean) => void }
  | { type: 'RESOLVE_HITL' }
  | { type: 'SET_HITL_BATCH'; requests: import('./HitlBatchConfirm.js').BatchedToolRequest[] }
  | { type: 'RESOLVE_HITL_BATCH' }
  | { type: 'SET_ASKING'; question: string; resolve: (answer: string) => void }
  | { type: 'RESOLVE_ASKING' }
  | { type: 'SET_ERROR'; message: string; isAuth: boolean }
  | { type: 'CLEAR_ERROR' }
  | { type: 'TOGGLE_TASK_TRACKER' }
  | { type: 'SET_AUTO_APPROVE' }
  | { type: 'TOGGLE_PLAN_MODE' }
  | { type: 'CYCLE_PERMISSION_MODE' }
  | { type: 'SET_TOKENS'; inputTokens: number; outputTokens: number }
  | { type: 'SET_READ_PROGRESS'; count: number; file: string }
  | { type: 'SET_TODO_LIST'; content: string | null }
  | { type: 'PIPELINE_EVENT'; event: import('../core/orchestration/types.js').PipelineEvent }
  | { type: 'PAUSE_RUN' }
  | { type: 'RESUME_RUN' }
  | { type: 'SET_PLAN_APPROVAL'; planContent: string; resolve: (action: 'approve' | 'reject' | 'refine', feedback?: string) => void }
  | { type: 'RESOLVE_PLAN_APPROVAL' }
  | { type: 'BACKGROUND_TASK'; task: BackgroundTask }
  | { type: 'BACKGROUND_COMPLETE'; id: string; result: string }
  | { type: 'BACKGROUND_FAIL'; id: string; error: string }
  | { type: 'KILL_BACKGROUND_TASKS' }
  | { type: 'TOGGLE_VIM_MODE' };

function reducer(state: AppState, action: Action): AppState {
  switch (action.type) {
    case 'SET_ONBOARDING':
      return { ...state, phase: { type: 'onboarding' } };
    case 'FINISH_ONBOARDING':
      return { ...state, phase: { type: 'idle' } };
    case 'START_RUN':
      return {
        ...state,
        phase: { type: 'running', startTime: Date.now(), cancelled: false },
        streamChunks: [],
        toolStatuses: [],
        spinnerText: 'Thinking...',
        thoughts: [],
        liveReasoning: '',
        liveReasoningExpanded: false,
        wasInterrupted: false,
        lastInputTokens: undefined,
        lastOutputTokens: undefined,
        readFileCount: 0,
        currentReadFile: '',
        todoListContent: null,
        sessionStartMs: state.sessionStartMs || Date.now(),
        pipelineStage: null,
        activeAgent: null,
      };
    case 'STREAM_CHUNK':
      return { ...state, streamChunks: [...state.streamChunks, action.chunk] };
    case 'FINISH_RUN': {
      const newHistory = [...state.history];
      if (action.response) {
        newHistory.push({ role: 'assistant', content: action.response, timestamp: new Date() });
      }
      return {
        ...state,
        phase: state.wasInterrupted
          ? { type: 'interrupted', lastResponse: action.response }
          : { type: 'idle' },
        history: newHistory,
        streamChunks: [],
        spinnerText: null,
        thoughts: [],
        liveReasoning: '',
        liveReasoningExpanded: false,
        sessionCostStr: action.sessionCostStr ?? state.sessionCostStr,
        pipelineStage: null,
        activeAgent: null,
      };
    }
    case 'INTERRUPT_RUN':
      return { ...state, wasInterrupted: true };
    case 'CANCEL_RUN':
      return {
        ...state,
        phase: { type: 'idle' },
        streamChunks: [],
        spinnerText: null,
        thoughts: [],
        liveReasoning: '',
        liveReasoningExpanded: false,
        pipelineStage: null,
        activeAgent: null,
      };
    case 'PAUSE_RUN':
      return { ...state, phase: { type: 'paused' }, spinnerText: null };
    case 'RESUME_RUN':
      return {
        ...state,
        phase: { type: 'running', startTime: Date.now(), cancelled: false },
        spinnerText: 'Thinking...',
      };
    case 'ADD_USER_MESSAGE':
      return {
        ...state,
        history: [
          ...state.history,
          { role: 'user', content: action.content, timestamp: new Date() },
        ],
      };
    case 'SET_SPINNER':
      return { ...state, spinnerText: action.text };
    case 'TOOL_STATUS': {
      const idx = action.entry.id ? state.toolStatuses.findIndex((t) => t.id === action.entry.id) : -1;
      if (idx !== -1) {
        const newStatuses = [...state.toolStatuses];
        const oldEntry = newStatuses[idx];
        newStatuses[idx] = {
          ...action.entry,
          rationale: action.entry.rationale ?? oldEntry.rationale,
          args: action.entry.args ?? oldEntry.args,
        };
        return { ...state, toolStatuses: newStatuses };
      }
      return { ...state, toolStatuses: [...state.toolStatuses, action.entry] };
    }
    case 'ADD_THOUGHT':
      return {
        ...state,
        thoughts: [
          ...state.thoughts,
          { id: `thought-${Date.now()}`, text: action.text, isExpanded: false },
        ],
      };
    case 'TOGGLE_THOUGHT':
      return {
        ...state,
        thoughts: state.thoughts.map((t) =>
          t.id === action.id ? { ...t, isExpanded: !t.isExpanded } : t,
        ),
      };
    case 'SET_HITL':
      return {
        ...state,
        phase: {
          type: 'hitl',
          toolName: action.toolName,
          message: action.message,
          diffPreview: action.diffPreview,
          resolve: action.resolve,
          resolveWithOptions: action.resolveWithOptions,
        },
        spinnerText: null,
      };
    case 'RESOLVE_HITL':
      return {
        ...state,
        phase: { type: 'running', startTime: Date.now(), cancelled: false },
        spinnerText: 'Thinking...',
      };
    case 'SET_HITL_BATCH':
      return {
        ...state,
        phase: { type: 'hitl_batch', requests: action.requests },
        spinnerText: null,
      };
    case 'RESOLVE_HITL_BATCH':
      return {
        ...state,
        phase: { type: 'running', startTime: Date.now(), cancelled: false },
        spinnerText: 'Thinking...',
      };
    case 'SET_ASKING':
      return {
        ...state,
        phase: { type: 'asking', question: action.question, resolve: action.resolve },
        spinnerText: null,
      };
    case 'RESOLVE_ASKING':
      return {
        ...state,
        phase: { type: 'running', startTime: Date.now(), cancelled: false },
        spinnerText: 'Thinking...',
      };
    case 'SET_ERROR':
      return {
        ...state,
        phase: { type: 'error', message: action.message, isAuth: action.isAuth },
        spinnerText: null,
      };
    case 'CLEAR_ERROR':
      return { ...state, phase: { type: 'idle' } };
    case 'APPEND_REASONING':
      return { ...state, liveReasoning: state.liveReasoning + action.chunk };
    case 'TOGGLE_LIVE_REASONING':
      return { ...state, liveReasoningExpanded: !state.liveReasoningExpanded };
    case 'TOGGLE_TASK_TRACKER':
      return { ...state, showTaskTracker: !state.showTaskTracker };
    case 'SET_AUTO_APPROVE':
      return { ...state, autoApprove: true };
    case 'TOGGLE_PLAN_MODE':
      return { ...state, planMode: !state.planMode, permissionMode: !state.planMode ? 'plan' : 'default' };
    case 'CYCLE_PERMISSION_MODE': {
      const next = state.permissionMode === 'default' ? 'acceptEdits'
                 : state.permissionMode === 'acceptEdits' ? 'plan'
                 : 'default';
      return { ...state, permissionMode: next, planMode: next === 'plan' };
    }
    case 'SET_TOKENS':
      return { ...state, lastInputTokens: action.inputTokens, lastOutputTokens: action.outputTokens };
    case 'SET_READ_PROGRESS':
      return { ...state, readFileCount: action.count, currentReadFile: action.file };
    case 'SET_TODO_LIST':
      return { ...state, todoListContent: action.content };
    case 'PIPELINE_EVENT': {
      const { event } = action;
      let stage = state.pipelineStage;
      let agent = state.activeAgent;

      if (event.type === 'agent-start') {
        agent = event.agentRole ?? null;
        if (event.data && (event.data as any).stage) {
          stage = (event.data as any).stage;
        }
      } else if (event.type === 'triage-complete') {
        stage = `Strategy: ${(event.data as any).strategy}`;
      } else if (event.type === 'gate-pass' || event.type === 'gate-fail') {
        stage = `${event.agentRole} ${event.type === 'gate-pass' ? 'passed' : 'failed'} ${(event.data as any).gate} gate`;
      }
      return { ...state, pipelineStage: stage, activeAgent: agent };
    }
    // T2-3: Plan approval
    case 'SET_PLAN_APPROVAL':
      return {
        ...state,
        phase: { type: 'plan-approval', planContent: action.planContent, resolve: action.resolve },
        spinnerText: null,
      };
    case 'RESOLVE_PLAN_APPROVAL':
      return {
        ...state,
        phase: { type: 'idle' },
        spinnerText: null,
      };
    // T2-1: Background tasks
    case 'BACKGROUND_TASK':
      return { ...state, backgroundTasks: [...state.backgroundTasks, action.task] };
    case 'BACKGROUND_COMPLETE':
      return {
        ...state,
        backgroundTasks: state.backgroundTasks.map(t =>
          t.id === action.id ? { ...t, status: 'completed' as const, result: action.result } : t,
        ),
      };
    case 'BACKGROUND_FAIL':
      return {
        ...state,
        backgroundTasks: state.backgroundTasks.map(t =>
          t.id === action.id ? { ...t, status: 'failed' as const, result: action.error } : t,
        ),
      };
    case 'KILL_BACKGROUND_TASKS':
      return { ...state, backgroundTasks: [] };
    case 'TOGGLE_VIM_MODE':
      return { ...state, vimMode: !state.vimMode };
    default:
      return state;
  }
}

const initialState: AppState = {
  phase: { type: 'idle' },
  history: [],
  streamChunks: [],
  toolStatuses: [],
  spinnerText: null,
  thoughts: [],
  liveReasoning: '',
  liveReasoningExpanded: false,
  showTaskTracker: false,
  autoApprove: false,
  wasInterrupted: false,
  sessionCostStr: '',
  planMode: false,
  permissionMode: 'default',
  lastInputTokens: undefined,
  lastOutputTokens: undefined,
  sessionStartMs: 0,
  readFileCount: 0,
  currentReadFile: '',
  todoListContent: null,
  pipelineStage: null,
  activeAgent: null,
  backgroundTasks: [],
  vimMode: false,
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
  /** Mutable ref synced with plan mode state — used by adaptTools to block mutating tools. */
  planModeRef?: { current: boolean };
  /** S44: Mutable ref to active agent profile — swapped on /plan toggle. */
  profileRef?: { current: AgentProfile | undefined };
  /** S45: SQLite session store for /sessions command. */
  sessionStore?: SessionStore;
  /** S48: Mutable ref to active plan session — shared with plan tools. */
  planSessionRef?: { current: import('../core/plan-session.js').PlanSession | null };
  /** Phase 4: Pause/resume callbacks for co-editing. */
  pauseFns?: import('./helpers.js').PauseFns;
  /** Hook runner for lifecycle events (PreUndo/PostUndo). */
  hookRunner?: import('../hooks/hook-runner.js').HookRunner;
  /** E1: Available skills for /skills and /skill commands. */
  skills?: import('../types/agent.js').Skill[];
  /** M1: Agent registry for /agents command. */
  agentRegistry?: AgentRegistry;
  /** S60.5: Mutable ref to todo store for periodic reminder injection. */
  todoStoreRef?: { current: import('../tools/todo.js').TodoStore };
}

// ---------------------------------------------------------------------------
// Static items rendered once — banner, session header, completed messages
// ---------------------------------------------------------------------------
interface StaticItem {
  id: string;
  type: 'banner' | 'user' | 'user-badge' | 'assistant' | 'tool' | 'timing' | 'loaded' | 'thought' | 'system';
  content?: string;
  providerName?: string;
  envVarCount?: number;
  toolStatus?: ToolStatusEntry;
  elapsed?: string;
  /** Turn elapsed time in milliseconds — used by SessionTimer. */
  elapsedMs?: number;
  /** Estimated cost of this turn, e.g. "~$0.0042". Absent when unknown. */
  cost?: string;
  files?: string[];
  /** User input text for user-badge items. */
  text?: string;
}


/** Routes a completed tool status entry to its specialized block component. */
const renderToolBlock = (entry: ToolStatusEntry, key: string): React.ReactElement => {
  switch (getToolCategory(entry.name)) {
    case 'bash':
      return <BashBlock key={key} toolStatus={entry} />;
    case 'edit':
      return <UpdateBlock key={key} toolStatus={entry} />;
    case 'read':
      return <ReadBlock key={key} toolStatus={entry} />;
    default:
      return <GenericToolBlock key={key} toolStatus={entry} />;
  }
};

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
  const [staticItems, setStaticItemsRaw] = React.useState<StaticItem[]>([
    { id: 'banner', type: 'banner', providerName, envVarCount },
  ]);
  // T3-3: Cap static items at 500 to prevent memory leaks
  const MAX_STATIC_ITEMS = 500;
  const setStaticItems: typeof setStaticItemsRaw = useCallback(
    (updater) => {
      setStaticItemsRaw((prev) => {
        const next = typeof updater === 'function' ? updater(prev) : updater;
        if (next.length <= MAX_STATIC_ITEMS) return next;
        // Keep banner + most recent items
        const banner = next.find(i => i.type === 'banner');
        const rest = next.filter(i => i.type !== 'banner').slice(-(MAX_STATIC_ITEMS - 1));
        return banner ? [banner, ...rest] : rest.slice(-MAX_STATIC_ITEMS);
      });
    },
    [],
  );
  const turnCounter = useRef(0);
  // Sprint 42: Conversation branch points — keyed by user-chosen name
  const branchPoints = useRef<Map<string, { messages: any[]; history: HistoryEntry[] }>>(new Map());
  // Mirrors state.liveReasoning synchronously so async callbacks always read a fresh value
  const liveReasoningRef = useRef<string>('');
  // Keeps a current snapshot of state.thoughts for use inside async callbacks
  const thoughtsRef = useRef<ThoughtItem[]>([]);
  // Tracks autoApprove state for use inside the hitlFns closure
  const autoApproveRef = useRef(false);
  useEffect(() => {
    liveReasoningRef.current = state.liveReasoning;
  }, [state.liveReasoning]);
  useEffect(() => {
    thoughtsRef.current = state.thoughts;
  }, [state.thoughts]);
  useEffect(() => {
    autoApproveRef.current = state.autoApprove;
  }, [state.autoApprove]);
  // Sprint 42: Sync plan mode + permission mode state to mutable refs for tool-level enforcement
  useEffect(() => {
    if (planModeRef) planModeRef.current = state.planMode;
    // S44: Swap agent profile when plan mode toggles
    if (profileRef) {
      // Dynamic import to avoid circular deps at module level
      import('../core/agent-profiles.js').then(({ BUILD_PROFILE, PLAN_PROFILE }) => {
        profileRef.current = state.planMode ? PLAN_PROFILE : BUILD_PROFILE;
      });
    }
  }, [state.planMode, planModeRef, profileRef]);

  // I2: Sync acceptEdits permission mode to HITL handler
  const acceptEditsRef = useRef(false);
  useEffect(() => {
    acceptEditsRef.current = state.permissionMode === 'acceptEdits';
  }, [state.permissionMode]);

  // Start with onboarding if needed
  useEffect(() => {
    if (showOnboarding) {
      dispatch({ type: 'SET_ONBOARDING' });
    }
  }, [showOnboarding]);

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
  }, [spinnerFns]);

  // C1: HITL batching — debounce concurrent requests within 100ms window
  const hitlBatchBuffer = useRef<Array<{
    toolName: string;
    message?: string;
    diffPreview?: string;
    resolve: (value: import('./helpers.js').HitlResponse) => void;
  }>>([]);
  const hitlBatchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flushHitlBatch = useCallback(() => {
    const batch = hitlBatchBuffer.current.splice(0);
    hitlBatchTimer.current = null;
    if (batch.length === 0) return;

    if (batch.length === 1) {
      // Single request — use regular HitlConfirm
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
      // Multiple requests — show batch dialog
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
  }, []);

  // Wire hitlFns to dispatch — check autoApprove ref + acceptEdits for auto-bypass
  const EDIT_TOOLS = new Set(['write_file', 'edit_file', 'multi_edit', 'delete_file', 'move_file', 'create_directory', 'patch_file']);
  useEffect(() => {
    hitlFns.request = (toolName: string, message?: string, diffPreview?: string) => {
      if (autoApproveRef.current) return Promise.resolve({ confirmed: true });
      // I2: acceptEdits mode auto-approves file-modifying tools
      if (acceptEditsRef.current && EDIT_TOOLS.has(toolName)) {
        return Promise.resolve({ confirmed: true });
      }
      return new Promise((resolve) => {
        hitlBatchBuffer.current.push({ toolName, message, diffPreview, resolve });
        if (!hitlBatchTimer.current) {
          hitlBatchTimer.current = setTimeout(flushHitlBatch, 100);
        }
      });
    };
  }, [hitlFns, flushHitlBatch]);

  // Wire clarificationFns to dispatch — shows ClarificationPrompt component
  useEffect(() => {
    clarificationFns.request = (question: string): Promise<string> => {
      return new Promise<string>((resolve) => {
        dispatch({ type: 'SET_ASKING', question, resolve });
      });
    };
  }, [clarificationFns]);

  // Track file reads for FileReadProgress
  const readFileCountRef = useRef(0);
  const toolRationalesRef = useRef(new Map<string, string>());

  // Wire toolStatusFns to dispatch + static items
  useEffect(() => {
    toolStatusFns.onStart = (id: string, name: string, args?: any) => {
      const reasoning = liveReasoningRef.current;
      let rationale = undefined;
      // Extract the last "Summary" from the reasoning buffer
      const matches = [...reasoning.matchAll(/\*\*Summary\*\*:\s*([^\n]+)/g)];
      if (matches.length > 0) {
        rationale = matches[matches.length - 1][1].trim();
        toolRationalesRef.current.set(id, rationale);
      }

      dispatch({ type: 'TOOL_STATUS', entry: { id, name, args, status: 'running', rationale } });
      if (name === 'read_file') {
        readFileCountRef.current++;
        dispatch({ type: 'SET_READ_PROGRESS', count: readFileCountRef.current, file: args?.path ?? '' });
      }
    };
    toolStatusFns.onEnd = (id: string, name: string, success: boolean, errorMessage?: string, output?: string, extra?: Record<string, any>) => {
      const rationale = toolRationalesRef.current.get(id);
      toolRationalesRef.current.delete(id);

      const entry: ToolStatusEntry = success
        ? { id, name, status: 'success', output, rationale, ...extra }
        : { id, name, status: 'error', errorMessage, rationale };

      // Update active todo list if this was a todo tool
      if (success && (name === 'todo_write' || name === 'todo_read') && output) {
        const parts = output.split('\n\n');
        if (parts.length > 1) {
          // The second part is the formatted checklist
          dispatch({ type: 'SET_TODO_LIST', content: parts.slice(1).join('\n\n') });
        } else if (name === 'todo_read') {
          // todo_read might just return the list directly if there's no action prefix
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
  }, [toolStatusFns]);

  // Wire onReasoning — each chunk updates both the ref (sync) and live state (UI)
  useEffect(() => {
    agent.onReasoning = (chunk: string) => {
      liveReasoningRef.current += chunk;
      dispatch({ type: 'APPEND_REASONING', chunk });
    };
  }, [agent]);

  // Wire onTokens — updates state with final token counts after stream completes
  useEffect(() => {
    agent.onTokens = (inputTokens: number, outputTokens: number) => {
      dispatch({ type: 'SET_TOKENS', inputTokens, outputTokens });
    };
  }, [agent]);

  // Wire onPipelineEvent — updates state with current orchestration stage/agent
  useEffect(() => {
    agent.onPipelineEvent = (event) => {
      dispatch({ type: 'PIPELINE_EVENT', event });
    };
  }, [agent]);

  // C1: Wire onDoomLoopPause — hard UI pause when doom loop L3 detected
  useEffect(() => {
    agent.onDoomLoopPause = () => {
      pauseFns?.pause();
      dispatch({ type: 'PAUSE_RUN' });
      setStaticItems(prev => [...prev, {
        id: `doom-${Date.now()}`, type: 'system' as const,
        content: chalk.red.bold('  Doom loop detected (L3) — agent paused. Resume or type guidance.'),
      }]);
    };
  }, [agent, pauseFns]);

  // Wire onMaxStepsReached — deterministic step summary + synthetic context injection.
  // When the agent hits the step limit or a loop is detected, render a structured
  // summary of all tool calls, then inject context so the LLM can explain itself.
  useEffect(() => {
    agent.onMaxStepsReached = (summary: StepLimitSummary) => {
      dispatch({ type: 'INTERRUPT_RUN' });
      const stopReason = summary.loopDetected
        ? 'Loop detected — consecutive identical calls with same output'
        : summary.finishReason === 'length'
          ? 'Token output limit reached'
          : `Step limit reached (${summary.stepCount}/${summary.maxSteps})`;

      // Build step log lines — show up to 15 entries, truncate middle if more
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
        (stepLines.length > 0
          ? '   Steps taken:\n' + stepLines.join('\n') + '\n\n'
          : '') +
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

      // Build a text version of the step log for the LLM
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
  }, [agent]);

  const handleSubmit = useCallback(
    async (text: string) => {
      const trimmed = text.trim();
      if (!trimmed) return;

      const lower = trimmed.toLowerCase();

      // Built-in commands
      if (lower === 'exit' || lower === 'quit' || lower === '/exit' || lower === '/quit') {
        exit();
        return;
      }

      if (lower === '/help') {
        setStaticItems((prev) => [
          ...prev,
          {
            id: `help-${Date.now()}`,
            type: 'user' as const,
            content: [
              '',
              chalk.bold('Commands:'),
              `  ${chalk.green('/branch')}    Save/load conversation branch points`,
              `  ${chalk.green('/clear')}     Clear the terminal`,
              `  ${chalk.green('/commit')}    Auto-commit with AI-generated message`,
              `  ${chalk.green('/compact')}   Summarise history to free context window`,
              `  ${chalk.green('/help')}      Show this message`,
              `  ${chalk.green('/history')}   Show conversation history`,
              `  ${chalk.green('/init')}      Scaffold .agent/ directory for the project`,
              `  ${chalk.green('/export')}    Save session to .agent/sessions/`,
              `  ${chalk.green('/plan')}      Toggle plan mode (read-only)`,
              `  ${chalk.green('/redo')}      Redo previously undone file changes`,
              `  ${chalk.green('/restore')}   Restore workspace to a git checkpoint`,
              `  ${chalk.green('/resume')}    Load a previously exported session`,
              `  ${chalk.green('/rewind')}    List snapshots or rewind to a checkpoint`,
              `  ${chalk.green('/settings')}  Change provider, model, or preferences`,
              `  ${chalk.green('/skill')}     Invoke a skill (/skill <name> [args])`,
              `  ${chalk.green('/skills')}    List available skills`,
              `  ${chalk.green('/undo')}      Undo last turn's file changes`,
              `  ${chalk.green('/vim')}       Toggle vim-style keybindings`,
              `  ${chalk.green('exit')}       Quit Pistachio`,
              chalk.dim('\n  Tip: Shift+Enter for a new line · Enter to submit'),
              chalk.dim('  Tip: @path/to/file inlines a file · @https://... inlines a URL'),
              chalk.dim('  Tip: !command runs a shell command directly (e.g. !git status)\n'),
            ].join('\n'),
          },
        ]);
        return;
      }

      // M1: /agents — list all registered agent profiles
      if (lower === '/agents') {
        const profiles = agentRegistry?.listProfiles() ?? [];
        if (profiles.length === 0) {
          setStaticItems((prev) => [
            ...prev,
            {
              id: `agents-${Date.now()}`,
              type: 'user' as const,
              content: chalk.dim('\n  No agent profiles registered.\n'),
            },
          ]);
        } else {
          const builtIn = profiles.filter((p) =>
            ['build', 'plan', 'explore', 'general'].includes(p.name),
          );
          const custom = profiles.filter(
            (p) => !['build', 'plan', 'explore', 'general'].includes(p.name),
          );

          const lines: string[] = ['', chalk.bold('Agent Profiles:')];
          if (builtIn.length > 0) {
            lines.push('', chalk.underline('  Built-in:'));
            for (const p of builtIn) {
              const steps = p.maxSteps ? chalk.dim(` (${p.maxSteps} steps)`) : '';
              lines.push(
                `  ${chalk.green(p.name.padEnd(16))} ${p.description}${steps}`,
              );
            }
          }
          if (custom.length > 0) {
            lines.push('', chalk.underline('  Custom (.agent/agents/):'));
            for (const p of custom) {
              const steps = p.maxSteps ? chalk.dim(` (${p.maxSteps} steps)`) : '';
              const access = p.defaultToolAccess === 'deny'
                ? chalk.yellow(' [restricted]')
                : '';
              lines.push(
                `  ${chalk.cyan(p.name.padEnd(16))} ${p.description}${steps}${access}`,
              );
            }
          }
          lines.push(
            '',
            chalk.dim('  Use custom agents via task_agent with subagent_type set to the agent name.'),
            '',
          );

          setStaticItems((prev) => [
            ...prev,
            {
              id: `agents-${Date.now()}`,
              type: 'user' as const,
              content: lines.join('\n'),
            },
          ]);
        }
        return;
      }

      if (lower === '/history') {
        const last10 = state.history.slice(-10);
        if (last10.length === 0) {
          setStaticItems((prev) => [
            ...prev,
            {
              id: `hist-${Date.now()}`,
              type: 'user' as const,
              content: chalk.dim('\n  No history yet.\n'),
            },
          ]);
        } else {
          const lines = ['\n' + chalk.bold('Conversation history:')];
          for (const entry of last10) {
            const time = entry.timestamp.toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit',
            });
            const label =
              entry.role === 'user'
                ? chalk.green.bold(`  You [${time}]`)
                : chalk.red.bold(`  Pistachio [${time}]`);
            const preview = entry.content.replace(/\n/g, ' ').slice(0, 120);
            const ellipsis = entry.content.length > 120 ? chalk.dim('\u2026') : '';
            lines.push(`${label}: ${chalk.dim(preview)}${ellipsis}`);
          }
          lines.push('');
          setStaticItems((prev) => [
            ...prev,
            {
              id: `hist-${Date.now()}`,
              type: 'user' as const,
              content: lines.join('\n'),
            },
          ]);
        }
        return;
      }

      if (lower === '/undo') {
        if (!snapshotManager) {
          setStaticItems((prev) => [
            ...prev,
            { id: `undo-${Date.now()}`, type: 'user' as const, content: chalk.dim('\n  Undo not available.\n') },
          ]);
          return;
        }
        // Fire PreUndo hook (blocking — exit 2 cancels undo)
        if (hookRunner) {
          const hookResult = await hookRunner.runHooks('PreUndo');
          if (hookResult.blocked) {
            setStaticItems((prev) => [
              ...prev,
              { id: `undo-${Date.now()}`, type: 'user' as const, content: chalk.yellow(`\n  Undo blocked by hook: ${hookResult.blockReason}\n`) },
            ]);
            return;
          }
        }
        const result = await snapshotManager.undo();
        if (result) {
          const fileList = result.reverted.map((f) => chalk.cyan(f)).join(', ');
          setStaticItems((prev) => [
            ...prev,
            {
              id: `undo-${Date.now()}`,
              type: 'user' as const,
              content: `\n  ${chalk.green(figures.tick)} Reverted ${result.reverted.length} file(s) from turn ${result.turnIndex}: ${fileList}\n`,
            },
          ]);
          // Fire PostUndo hook (fire-and-forget)
          hookRunner?.runHooks('PostUndo').catch(() => {});
        } else {
          setStaticItems((prev) => [
            ...prev,
            { id: `undo-${Date.now()}`, type: 'user' as const, content: chalk.dim('\n  Nothing to undo.\n') },
          ]);
        }
        return;
      }

      if (lower === '/redo') {
        if (!snapshotManager) {
          setStaticItems((prev) => [
            ...prev,
            { id: `redo-${Date.now()}`, type: 'user' as const, content: chalk.dim('\n  Redo not available.\n') },
          ]);
          return;
        }
        const result = await snapshotManager.redo();
        if (result) {
          const fileList = result.restored.map((f) => chalk.cyan(f)).join(', ');
          setStaticItems((prev) => [
            ...prev,
            {
              id: `redo-${Date.now()}`,
              type: 'user' as const,
              content: `\n  ${chalk.green(figures.tick)} Restored ${result.restored.length} file(s) from turn ${result.turnIndex}: ${fileList}\n`,
            },
          ]);
        } else {
          setStaticItems((prev) => [
            ...prev,
            { id: `redo-${Date.now()}`, type: 'user' as const, content: chalk.dim('\n  Nothing to redo.\n') },
          ]);
        }
        return;
      }

      // U6: /rewind — checkpoint picker
      if (lower === '/rewind' || lower.startsWith('/rewind ')) {
        if (!snapshotManager) {
          setStaticItems((prev) => [
            ...prev,
            { id: `rewind-${Date.now()}`, type: 'user' as const, content: chalk.dim('\n  Rewind not available.\n') },
          ]);
          return;
        }
        const undoStack = snapshotManager.getUndoStack();
        if (undoStack.length === 0) {
          setStaticItems((prev) => [
            ...prev,
            { id: `rewind-${Date.now()}`, type: 'user' as const, content: chalk.dim('\n  No snapshots available to rewind to.\n') },
          ]);
          return;
        }
        const arg = trimmed.slice('/rewind'.length).trim();
        if (!arg) {
          // List all available snapshots
          const lines = ['\n' + chalk.bold('  Available snapshots:'), ''];
          undoStack.forEach((snap, i) => {
            const idx = i + 1;
            const time = new Date(snap.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
            const files = snap.paths.map((p) => chalk.cyan(p)).join(', ');
            lines.push(`  ${chalk.yellow(`[${idx}]`)} Turn ${snap.turnIndex} ${chalk.dim(`(${time})`)} — ${files}`);
          });
          lines.push('');
          lines.push(chalk.dim(`  Usage: /rewind <index> to undo back to that snapshot`));
          lines.push('');
          setStaticItems((prev) => [
            ...prev,
            { id: `rewind-${Date.now()}`, type: 'user' as const, content: lines.join('\n') },
          ]);
        } else {
          const targetIdx = parseInt(arg, 10);
          if (isNaN(targetIdx) || targetIdx < 1 || targetIdx > undoStack.length) {
            setStaticItems((prev) => [
              ...prev,
              { id: `rewind-${Date.now()}`, type: 'user' as const, content: chalk.red(`\n  Invalid index: ${arg}. Use /rewind to list available snapshots (1-${undoStack.length}).\n`) },
            ]);
            return;
          }
          // Undo repeatedly from the top of the stack back to the target level
          const undoCount = undoStack.length - targetIdx + 1;
          const allReverted: string[] = [];
          let lastTurnIndex = 0;
          for (let i = 0; i < undoCount; i++) {
            const result = await snapshotManager.undo();
            if (result) {
              allReverted.push(...result.reverted);
              lastTurnIndex = result.turnIndex;
            } else {
              break;
            }
          }
          if (allReverted.length > 0) {
            const uniqueFiles = [...new Set(allReverted)];
            const fileList = uniqueFiles.map((f) => chalk.cyan(f)).join(', ');
            setStaticItems((prev) => [
              ...prev,
              {
                id: `rewind-${Date.now()}`,
                type: 'user' as const,
                content: `\n  ${chalk.green(figures.tick)} Rewound ${undoCount} snapshot(s) back to turn ${lastTurnIndex}. Reverted ${uniqueFiles.length} file(s): ${fileList}\n`,
              },
            ]);
          } else {
            setStaticItems((prev) => [
              ...prev,
              { id: `rewind-${Date.now()}`, type: 'user' as const, content: chalk.dim('\n  Nothing was reverted.\n') },
            ]);
          }
        }
        return;
      }

      // Sprint 43: Restore git checkpoint
      if (lower.startsWith('/restore')) {
        if (!snapshotManager) {
          setStaticItems((prev) => [
            ...prev,
            { id: `restore-${Date.now()}`, type: 'user' as const, content: chalk.dim('\n  Restore not available.\n') },
          ]);
          return;
        }
        const checkpoints = snapshotManager.getCheckpoints();
        if (checkpoints.length === 0) {
          setStaticItems((prev) => [
            ...prev,
            { id: `restore-${Date.now()}`, type: 'user' as const, content: chalk.dim('\n  No git checkpoints available. Checkpoints are created automatically before destructive commands.\n') },
          ]);
          return;
        }

        const parts = trimmed.split(/\s+/);
        const indexArg = parts[1];

        if (!indexArg) {
          // List available checkpoints
          const lines = ['\n' + chalk.bold('  Git Checkpoints:')];
          checkpoints.forEach((cp, i) => {
            const time = new Date(cp.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
            lines.push(`  ${chalk.green(`[${i}]`)} Turn ${cp.turnIndex} — ${time} — ${chalk.dim(cp.sha.slice(0, 8))}`);
          });
          lines.push('');
          lines.push(chalk.dim('  Usage: /restore <index>'));
          lines.push('');
          setStaticItems((prev) => [
            ...prev,
            { id: `restore-${Date.now()}`, type: 'user' as const, content: lines.join('\n') },
          ]);
        } else {
          const idx = parseInt(indexArg, 10);
          if (isNaN(idx) || idx < 0 || idx >= checkpoints.length) {
            setStaticItems((prev) => [
              ...prev,
              { id: `restore-${Date.now()}`, type: 'user' as const, content: chalk.red(`\n  ${figures.cross} Invalid checkpoint index: ${indexArg}. Valid range: 0–${checkpoints.length - 1}\n`) },
            ]);
          } else {
            const cp = checkpoints[idx];
            const ok = await snapshotManager.restoreCheckpoint(cp.sha);
            if (ok) {
              setStaticItems((prev) => [
                ...prev,
                { id: `restore-${Date.now()}`, type: 'user' as const, content: chalk.green(`\n  ${figures.tick} Restored workspace to checkpoint [${idx}] (turn ${cp.turnIndex}, ${cp.sha.slice(0, 8)})\n`) },
              ]);
            } else {
              setStaticItems((prev) => [
                ...prev,
                { id: `restore-${Date.now()}`, type: 'user' as const, content: chalk.red(`\n  ${figures.cross} Failed to restore checkpoint. Check .agent/logs/debug.log\n`) },
              ]);
            }
          }
        }
        return;
      }

      // F9: /context — show context window usage breakdown
      // T3-4: Enhanced /context visualization with colored category bars
      if (lower === '/context') {
        const ctx = agent.getContextBreakdown();
        const pct = Math.round(ctx.usedPct * 100);
        const barLen = 40;
        const totalTokens = ctx.system + ctx.messages;
        const contextWindow = ctx.contextWindow || 1;

        // Category proportions
        const sysPct = ctx.system / contextWindow;
        const msgPct = ctx.messages / contextWindow;
        const freePct = Math.max(0, 1 - sysPct - msgPct);

        const sysChars = Math.round(sysPct * barLen);
        const msgChars = Math.round(msgPct * barLen);
        const freeChars = barLen - sysChars - msgChars;

        const colorBar = chalk.cyan('█'.repeat(sysChars)) +
          chalk.green('█'.repeat(msgChars)) +
          chalk.gray('░'.repeat(Math.max(0, freeChars)));

        const barColor = pct >= 90 ? chalk.red : pct >= 70 ? chalk.yellow : chalk.green;
        const lines = [
          '',
          chalk.bold('  Context Window:'),
          `  [${colorBar}] ${barColor(`${pct}%`)}`,
          '',
          `  ${chalk.cyan('█')} System prompt:     ${ctx.system.toLocaleString()} tokens`,
          `  ${chalk.green('█')} Messages (${ctx.messageCount}):     ${ctx.messages.toLocaleString()} tokens`,
          `  Total used:        ${totalTokens.toLocaleString()} / ${contextWindow.toLocaleString()} tokens`,
          ...(ctx.summary ? [`  ${chalk.magenta('█')} Summary:           ${ctx.summary.slice(0, 100)}${ctx.summary.length > 100 ? '…' : ''}`] : []),
          '',
        ];
        setStaticItems((prev) => [
          ...prev,
          {
            id: `context-${Date.now()}`,
            type: 'user' as const,
            content: lines.join('\n'),
          },
        ]);
        return;
      }

      // F11: /clear — visual-only terminal clear
      if (lower === '/clear') {
        setStaticItems([{ id: 'banner', type: 'banner', providerName, envVarCount }]);
        return;
      }

      // T3-2: /copy — clipboard integration
      if (lower === '/copy' || lower === '/copy code') {
        const lastAssistant = [...state.history].reverse().find(h => h.role === 'assistant');
        if (!lastAssistant) {
          setStaticItems(prev => [...prev, {
            id: `copy-${Date.now()}`, type: 'system' as const,
            content: chalk.yellow('  No assistant response to copy.'),
          }]);
          return;
        }
        let textToCopy = lastAssistant.content;
        if (lower === '/copy code') {
          // Extract only fenced code blocks
          const codeBlocks = textToCopy.match(/```[\s\S]*?```/g);
          if (codeBlocks) {
            textToCopy = codeBlocks.map(b => b.replace(/^```\w*\n?/, '').replace(/\n?```$/, '')).join('\n\n');
          } else {
            setStaticItems(prev => [...prev, {
              id: `copy-${Date.now()}`, type: 'system' as const,
              content: chalk.yellow('  No code blocks found in last response.'),
            }]);
            return;
          }
        }
        try {
          const { execSync } = await import('child_process');
          const platform = process.platform;
          if (platform === 'darwin') {
            execSync('pbcopy', { input: textToCopy });
          } else {
            execSync('xclip -selection clipboard', { input: textToCopy });
          }
          setStaticItems(prev => [...prev, {
            id: `copy-${Date.now()}`, type: 'system' as const,
            content: chalk.green(`  ${figures.tick} Copied ${textToCopy.length} chars to clipboard.`),
          }]);
        } catch {
          setStaticItems(prev => [...prev, {
            id: `copy-${Date.now()}`, type: 'system' as const,
            content: chalk.red('  Failed to copy to clipboard. Ensure pbcopy (macOS) or xclip (Linux) is available.'),
          }]);
        }
        return;
      }

      // T3-5: /memory — inspect memory content and stats
      if (lower === '/memory' || lower.startsWith('/memory ')) {
        const subCmd = lower.slice('/memory'.length).trim();
        try {
          const fsP = await import('fs/promises');
          const pathM = await import('path');
          const memFile = pathM.join(process.cwd(), '.agent', 'memory.md');

          if (subCmd === 'clear') {
            await fsP.writeFile(memFile, '', 'utf-8');
            setStaticItems(prev => [...prev, {
              id: `memory-${Date.now()}`, type: 'system' as const,
              content: chalk.green(`  ${figures.tick} Memory cleared.`),
            }]);
          } else if (subCmd === 'topics') {
            const memDir = pathM.join(process.cwd(), '.agent', 'memory');
            try {
              const files = await fsP.readdir(memDir);
              const mdFiles = files.filter((f: string) => f.endsWith('.md'));
              const lines = mdFiles.length > 0
                ? mdFiles.map((f: string) => `    ${f}`)
                : ['    (no topic files)'];
              setStaticItems(prev => [...prev, {
                id: `memory-${Date.now()}`, type: 'system' as const,
                content: [chalk.bold('  Memory Topics:'), ...lines].join('\n'),
              }]);
            } catch {
              setStaticItems(prev => [...prev, {
                id: `memory-${Date.now()}`, type: 'system' as const,
                content: chalk.yellow('  No .agent/memory/ directory found.'),
              }]);
            }
          } else {
            try {
              const content = await fsP.readFile(memFile, 'utf-8');
              const lines = content.split('\n').length;
              const bytes = Buffer.byteLength(content, 'utf-8');
              setStaticItems(prev => [...prev, {
                id: `memory-${Date.now()}`, type: 'system' as const,
                content: [
                  chalk.bold('  Memory:'),
                  `    Lines: ${lines}  |  Size: ${(bytes / 1024).toFixed(1)}KB`,
                  '',
                  content.slice(0, 2000) + (content.length > 2000 ? '\n    ...(truncated)' : ''),
                ].join('\n'),
              }]);
            } catch {
              setStaticItems(prev => [...prev, {
                id: `memory-${Date.now()}`, type: 'system' as const,
                content: chalk.yellow('  No memory file found. Use memory_write tool to create one.'),
              }]);
            }
          }
        } catch (err) {
          setStaticItems(prev => [...prev, {
            id: `memory-${Date.now()}`, type: 'system' as const,
            content: chalk.red(`  Memory error: ${err}`),
          }]);
        }
        return;
      }

      // T2-7: /diff — interactive git diff viewer
      if (lower === '/diff') {
        try {
          const { execSync } = await import('child_process');
          const diff = execSync('git diff', { encoding: 'utf-8', maxBuffer: 1024 * 1024 });
          if (!diff.trim()) {
            setStaticItems(prev => [...prev, {
              id: `diff-${Date.now()}`, type: 'system' as const,
              content: chalk.yellow('  No uncommitted changes.'),
            }]);
          } else {
            // Show diff inline as colored output
            const coloredDiff = diff.split('\n').map(line => {
              if (line.startsWith('+') && !line.startsWith('+++')) return chalk.green(line);
              if (line.startsWith('-') && !line.startsWith('---')) return chalk.red(line);
              if (line.startsWith('@@')) return chalk.cyan(line);
              if (line.startsWith('diff ')) return chalk.bold(line);
              return line;
            }).join('\n');
            setStaticItems(prev => [...prev, {
              id: `diff-${Date.now()}`, type: 'user' as const,
              content: `\n${coloredDiff}\n`,
            }]);
          }
        } catch {
          setStaticItems(prev => [...prev, {
            id: `diff-${Date.now()}`, type: 'system' as const,
            content: chalk.red('  Failed to run git diff.'),
          }]);
        }
        return;
      }

      // Sprint 57: /init — scaffold .agent/ directory
      if (lower === '/init') {
        try {
          const fsP = await import('fs/promises');
          const pathM = await import('path');
          const root = process.cwd();
          const agentDir = pathM.join(root, '.agent');
          const created: string[] = [];

          await fsP.mkdir(agentDir, { recursive: true });

          // Detect project info
          let projectName = pathM.basename(root);
          let language = 'unknown';
          let buildSystem = '';
          let testFramework = '';

          const tryRead = async (f: string) => {
            try { return await fsP.readFile(pathM.join(root, f), 'utf-8'); } catch { return null; }
          };

          const pkgJson = await tryRead('package.json');
          if (pkgJson) {
            try {
              const pkg = JSON.parse(pkgJson);
              projectName = pkg.name ?? projectName;
              language = 'TypeScript/JavaScript';
              buildSystem = pkg.scripts?.build ? `\`${pkg.scripts.build}\`` : 'npm';
              testFramework = pkg.scripts?.test ? `\`${pkg.scripts.test}\`` : '';
            } catch { /* invalid JSON */ }
          } else if (await tryRead('Cargo.toml')) {
            language = 'Rust';
            buildSystem = 'cargo build';
            testFramework = 'cargo test';
          } else if (await tryRead('go.mod')) {
            language = 'Go';
            buildSystem = 'go build';
            testFramework = 'go test ./...';
          } else if (await tryRead('pyproject.toml')) {
            language = 'Python';
            buildSystem = 'pip install / poetry install';
            testFramework = 'pytest';
          }

          // Generate PROJECT.md
          const projectMd = pathM.join(agentDir, 'PROJECT.md');
          try {
            await fsP.access(projectMd);
          } catch {
            await fsP.writeFile(projectMd, `# ${projectName}\n\n## Description\n\nDescribe your project here.\n\n## Stack\n\n- Language: ${language}\n- Build: ${buildSystem || 'N/A'}\n- Tests: ${testFramework || 'N/A'}\n`, 'utf-8');
            created.push('PROJECT.md');
          }

          // Generate PISTACHIO.md
          const pistachioMd = pathM.join(agentDir, 'PISTACHIO.md');
          try {
            await fsP.access(pistachioMd);
          } catch {
            await fsP.writeFile(pistachioMd, `# Agent Instructions\n\nProject-specific instructions for the AI agent.\n\n## Conventions\n\n- Language: ${language}\n${buildSystem ? `- Build command: ${buildSystem}\n` : ''}${testFramework ? `- Test command: ${testFramework}\n` : ''}\n## Guidelines\n\n- Follow existing code style and patterns\n- Write tests for new functionality\n- Keep changes focused and minimal\n`, 'utf-8');
            created.push('PISTACHIO.md');
          }

          // Generate INSTRUCTIONS.md
          const instructionsMd = pathM.join(agentDir, 'INSTRUCTIONS.md');
          try {
            await fsP.access(instructionsMd);
          } catch {
            await fsP.writeFile(instructionsMd, `# Instructions\n\nCustom instructions that guide the agent's behavior.\n\n- Be concise and direct\n- Prefer editing existing files over creating new ones\n- Ask for clarification when requirements are ambiguous\n`, 'utf-8');
            created.push('INSTRUCTIONS.md');
          }

          // Generate hooks.json
          const hooksJson = pathM.join(agentDir, 'hooks.json');
          try {
            await fsP.access(hooksJson);
          } catch {
            await fsP.writeFile(hooksJson, JSON.stringify({ hooks: [] }, null, 2) + '\n', 'utf-8');
            created.push('hooks.json');
          }

          const msg = created.length > 0
            ? `Scaffolded .agent/ with: ${created.join(', ')}`
            : '.agent/ already exists with all files — nothing to create.';

          setStaticItems((prev) => [...prev, {
            id: `init-${Date.now()}`,
            type: 'system',
            text: msg,
          }]);
        } catch (err: unknown) {
          const errMsg = err instanceof Error ? err.message : String(err);
          setStaticItems((prev) => [...prev, {
            id: `init-err-${Date.now()}`,
            type: 'system',
            text: `/init failed: ${errMsg}`,
          }]);
        }
        return;
      }

      // F12: /export — save session to JSON file
      if (lower === '/export') {
        try {
          const fsPromises = await import('fs/promises');
          const pathMod = await import('path');
          const sessDir = pathMod.resolve('.agent', 'sessions');
          await fsPromises.mkdir(sessDir, { recursive: true });
          const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
          const filePath = pathMod.join(sessDir, `session-${timestamp}.json`);
          const messages = agent.getMessages();
          await fsPromises.writeFile(filePath, JSON.stringify(messages, null, 2));
          setStaticItems((prev) => [
            ...prev,
            {
              id: `export-${Date.now()}`,
              type: 'user' as const,
              content: chalk.green(`\n  ${figures.tick} Session exported (${messages.length} messages): ${filePath}\n`),
            },
          ]);
        } catch (error: unknown) {
          const msg = error instanceof Error ? error.message : String(error);
          setStaticItems((prev) => [
            ...prev,
            {
              id: `export-${Date.now()}`,
              type: 'user' as const,
              content: chalk.red(`\n  ${figures.cross} Export failed: ${msg}\n`),
            },
          ]);
        }
        return;
      }

      // F13: /settings — display key config values
      if (lower === '/settings') {
        const lines = [
          '',
          chalk.bold('  Settings:'),
          `  ${chalk.green('provider')}          ${providerName}`,
          `  ${chalk.green('model')}             ${modelName ?? providerName}`,
          `  ${chalk.green('maxSteps')}          ${config.get('maxSteps') ?? 25}`,
          `  ${chalk.green('maxSessionCost')}    $${config.get('maxSessionCost') ?? 0}`,
          `  ${chalk.green('streaming')}         ${config.get('streaming') ?? true}`,
          `  ${chalk.green('compactionModel')}   ${config.get('compactionModel') ?? '(auto)'}`,
          '',
        ];
        setStaticItems((prev) => [
          ...prev,
          {
            id: `settings-${Date.now()}`,
            type: 'user' as const,
            content: lines.join('\n'),
          },
        ]);
        return;
      }

      // A1: /effort — show or set effort level
      if (lower === '/effort' || lower.startsWith('/effort ')) {
        const arg = trimmed.slice('/effort'.length).trim().toLowerCase();
        const validLevels = ['quick', 'balanced', 'thorough'] as const;
        if (!arg) {
          // Show current level
          const current = config.get('effortLevel') ?? 'balanced';
          setStaticItems((prev) => [
            ...prev,
            {
              id: `effort-${Date.now()}`,
              type: 'user' as const,
              content: `\n  ${chalk.bold('Effort level:')} ${chalk.green(current)}\n  ${chalk.dim('Usage: /effort quick | balanced | thorough')}\n`,
            },
          ]);
        } else if (validLevels.includes(arg as any)) {
          config.set('effortLevel', arg as 'quick' | 'balanced' | 'thorough');
          setStaticItems((prev) => [
            ...prev,
            {
              id: `effort-${Date.now()}`,
              type: 'user' as const,
              content: chalk.green(`\n  ${figures.tick} Effort level set to ${chalk.bold(arg)}\n`),
            },
          ]);
        } else {
          setStaticItems((prev) => [
            ...prev,
            {
              id: `effort-${Date.now()}`,
              type: 'user' as const,
              content: chalk.red(`\n  ${figures.cross} Invalid effort level "${arg}". Use: quick, balanced, thorough\n`),
            },
          ]);
        }
        return;
      }

      if (lower === '/compact' || lower.startsWith('/compact ')) {
        const focusText = trimmed.slice('/compact'.length).trim() || undefined;
        const pct = Math.round(agent.getTokenUsagePct() * 100);
        setStaticItems((prev) => [
          ...prev,
          {
            id: `compact-start-${Date.now()}`,
            type: 'user' as const,
            content: chalk.dim(`\n  Compacting conversation (${pct}% of context used)${focusText ? ` — focus: "${focusText}"` : ''}…\n`),
          },
        ]);
        dispatch({ type: 'START_RUN' });
        try {
          const summary = await agent.compact(focusText);
          const newPct = Math.round(agent.getTokenUsagePct() * 100);
          dispatch({ type: 'FINISH_RUN', response: '' });
          setStaticItems((prev) => [
            ...prev,
            {
              id: `compact-done-${Date.now()}`,
              type: 'user' as const,
              content:
                chalk.green(`\n  ${figures.tick} Compaction complete. Context now ${newPct}% full.\n`) +
                chalk.dim(`  Summary: ${summary.slice(0, 160)}${summary.length > 160 ? '…' : ''}\n`),
            },
          ]);
        } catch (error: unknown) {
          logError(error, 'Compact');
          dispatch({ type: 'SET_ERROR', message: formatErrorMessage(error), isAuth: isAuthError(error) });
        }
        return;
      }

      // Sprint 42: Conversation branching
      if (lower.startsWith('/branch')) {
        const parts = trimmed.split(/\s+/);
        const subCmd = parts[1]?.toLowerCase();
        const branchName = parts[2] || parts[1];

        if (!subCmd || subCmd === 'list') {
          const names = [...branchPoints.current.keys()];
          const msg = names.length === 0
            ? chalk.dim('\n  No branch points saved. Use /branch save <name> to create one.\n')
            : '\n' + chalk.bold('  Branch points:') + '\n' +
              names.map((n) => `  ${chalk.green('•')} ${n}`).join('\n') + '\n';
          setStaticItems((prev) => [
            ...prev,
            { id: `branch-${Date.now()}`, type: 'user' as const, content: msg },
          ]);
        } else if (subCmd === 'save' && branchName && branchName !== 'save') {
          const snapshot = agent.getMessages();
          branchPoints.current.set(branchName, {
            messages: JSON.parse(JSON.stringify(snapshot)),
            history: [...state.history],
          });
          setStaticItems((prev) => [
            ...prev,
            {
              id: `branch-${Date.now()}`,
              type: 'user' as const,
              content: chalk.green(`\n  ${figures.tick} Branch point "${branchName}" saved (${snapshot.length} messages)\n`),
            },
          ]);
        } else if (subCmd === 'load' && branchName && branchName !== 'load') {
          const bp = branchPoints.current.get(branchName);
          if (!bp) {
            setStaticItems((prev) => [
              ...prev,
              {
                id: `branch-${Date.now()}`,
                type: 'user' as const,
                content: chalk.red(`\n  ${figures.cross} Branch point "${branchName}" not found.\n`),
              },
            ]);
          } else {
            agent.loadHistory(bp.messages);
            // Reset UI history to the branched state
            dispatch({ type: 'FINISH_RUN', response: '' });
            setStaticItems((prev) => [
              ...prev,
              {
                id: `branch-${Date.now()}`,
                type: 'user' as const,
                content: chalk.green(`\n  ${figures.tick} Restored branch point "${branchName}" (${bp.messages.length} messages)\n`) +
                  chalk.dim('  Conversation forked — continue from this point.\n'),
              },
            ]);
          }
        } else {
          setStaticItems((prev) => [
            ...prev,
            {
              id: `branch-${Date.now()}`,
              type: 'user' as const,
              content: chalk.dim('\n  Usage: /branch save <name>  |  /branch load <name>  |  /branch list\n'),
            },
          ]);
        }
        return;
      }

      // Sprint 42: Auto-commit with AI-generated message
      if (lower === '/commit') {
        dispatch({ type: 'START_RUN' });
        try {
          const response = await agent.chat(
            '[SYSTEM COMMAND — /commit]\n' +
            'The user wants to commit their current changes. Follow these steps:\n' +
            '1. Run git_status to see what changed\n' +
            '2. Run git_diff to see the actual changes\n' +
            '3. Based on the diff, generate a concise commit message (imperative mood, max 72 chars for subject line)\n' +
            '4. Run git_commit with that message\n' +
            '5. Report the result to the user\n' +
            'If there are no changes to commit, tell the user.',
          );
          const elapsed = '0.0';
          if (response) {
            setStaticItems((prev) => [
              ...prev,
              { id: `assistant-commit-${Date.now()}`, type: 'assistant', content: response },
            ]);
          }
          dispatch({ type: 'FINISH_RUN', response });
        } catch (error: unknown) {
          logError(error, 'Commit');
          dispatch({ type: 'SET_ERROR', message: formatErrorMessage(error), isAuth: isAuthError(error) });
        }
        return;
      }

      // Sprint 35 / S48: Toggle plan mode
      // U1: /vim — toggle vim-style keybindings
      if (lower === '/vim') {
        dispatch({ type: 'TOGGLE_VIM_MODE' });
        const newMode = !state.vimMode;
        setStaticItems((prev) => [
          ...prev,
          {
            id: `vim-${Date.now()}`,
            type: 'user' as const,
            content: newMode
              ? chalk.yellow(`\n  ${figures.arrowRight} Vim mode ON — h/j/k/l navigation, i/a/o to insert, Esc for normal mode\n`)
              : chalk.green(`\n  ${figures.arrowRight} Vim mode OFF — standard keybindings restored\n`),
          },
        ]);
        return;
      }

      if (lower === '/plan') {
        dispatch({ type: 'TOGGLE_PLAN_MODE' });
        const newMode = !state.planMode;
        // S48: Clear plan session when exiting plan mode manually
        if (!newMode && planSessionRef) {
          planSessionRef.current = null;
        }
        setStaticItems((prev) => [
          ...prev,
          {
            id: `plan-${Date.now()}`,
            type: 'user' as const,
            content: newMode
              ? chalk.yellow(`\n  ${figures.arrowRight} Plan mode ON — read-only exploration, file modifications blocked\n`)
              : chalk.green(`\n  ${figures.arrowRight} Plan mode OFF — full agent capabilities restored\n`),
          },
        ]);
        return;
      }

      // S45: /sessions — list recent sessions from SQLite
      if (lower === '/sessions') {
        let content: string;
        if (sessionStore) {
          try {
            const sessions = sessionStore.list(10);
            if (sessions.length === 0) {
              content = chalk.dim('  No sessions found.');
            } else {
              const lines = sessions.map((s, i) => {
                const status = s.status === 'active' ? chalk.green('●') : chalk.dim('○');
                const msgs = chalk.dim(`${s.message_count} msgs`);
                const date = chalk.dim(s.updated_at);
                return `  ${status} ${chalk.bold(`#${i + 1}`)} ${s.title}  ${msgs}  ${date}`;
              });
              content = '\n' + lines.join('\n') + '\n';
            }
          } catch {
            content = chalk.red('  Failed to list sessions.');
          }
        } else {
          content = chalk.dim('  Session store not available.');
        }
        setStaticItems((prev) => [
          ...prev,
          { id: `sessions-${Date.now()}`, type: 'user' as const, content },
        ]);
        return;
      }

      // S48: /plans — list plan files
      if (lower === '/plans') {
        let content: string;
        try {
          const fsPromises = await import('fs/promises');
          const pathMod = await import('path');
          const plansDir = pathMod.resolve('.agent/plans');
          try {
            const files = await fsPromises.readdir(plansDir);
            const mdFiles = files.filter((f: string) => f.endsWith('.md')).sort().reverse();
            if (mdFiles.length === 0) {
              content = chalk.dim('  No plan files found in .agent/plans/');
            } else {
              const lines = mdFiles.map((f: string, i: number) => {
                const name = f.replace('.md', '');
                return `  ${chalk.dim(`${i + 1}.`)} ${chalk.bold(name)}  ${chalk.dim(`.agent/plans/${f}`)}`;
              });
              content = '\n' + lines.join('\n') + '\n';
            }
          } catch {
            content = chalk.dim('  No .agent/plans/ directory found.');
          }
        } catch {
          content = chalk.red('  Failed to list plans.');
        }
        setStaticItems((prev) => [
          ...prev,
          { id: `plans-${Date.now()}`, type: 'user' as const, content },
        ]);
        return;
      }

      // E1: /skills — list available skills
      if (lower === '/skills') {
        if (skills.length === 0) {
          setStaticItems((prev) => [
            ...prev,
            {
              id: `skills-${Date.now()}`,
              type: 'user' as const,
              content:
                chalk.dim('\n  No skills loaded.\n') +
                chalk.dim('  Add skills in .agent/skills/<name>/SKILL.md\n'),
            },
          ]);
        } else {
          const lines = ['\n' + chalk.bold('Available skills:')];
          for (const skill of skills) {
            lines.push(`  ${chalk.green(skill.name)}  ${chalk.dim(skill.description)}`);
          }
          lines.push('');
          lines.push(chalk.dim('  Use /skill <name> to invoke a skill.'));
          lines.push('');
          setStaticItems((prev) => [
            ...prev,
            {
              id: `skills-${Date.now()}`,
              type: 'user' as const,
              content: lines.join('\n'),
            },
          ]);
        }
        return;
      }

      // E1: /skill <name> [args] — invoke a skill by injecting its instructions
      if (lower.startsWith('/skill ')) {
        const skillInput = trimmed.slice('/skill '.length).trim();
        const spIdx = skillInput.indexOf(' ');
        const skillName = spIdx !== -1 ? skillInput.slice(0, spIdx) : skillInput;
        const skillArgs = spIdx !== -1 ? skillInput.slice(spIdx + 1).trim() : '';

        const skill = skills.find((s) => s.name.toLowerCase() === skillName.toLowerCase());
        if (!skill) {
          const available = skills.length > 0 ? skills.map((s) => s.name).join(', ') : 'none';
          setStaticItems((prev) => [
            ...prev,
            {
              id: `skill-err-${Date.now()}`,
              type: 'user' as const,
              content:
                chalk.red(`\n  ${figures.cross} Unknown skill: ${skillName}\n`) +
                chalk.dim(`  Available: ${available}\n`),
            },
          ]);
          return;
        }

        // Build the prompt: skill instructions + any user args
        const skillPrompt = skillArgs
          ? `[SKILL: ${skill.name}]\n${skill.instructions}\n\n${skillArgs}`
          : `[SKILL: ${skill.name}]\n${skill.instructions}`;

        // Submit as an agent turn (same pattern as custom commands)
        ctrlCCount.current = 0;
        turnCounter.current++;
        const turnId = turnCounter.current;
        dispatch({ type: 'ADD_USER_MESSAGE', content: trimmed });
        setStaticItems((prev) => [
          ...prev,
          {
            id: `user-${turnId}`,
            type: 'user-badge',
            text: trimmed,
          },
        ]);
        dispatch({ type: 'START_RUN' });
        snapshotManager?.startTurn();
        const startTime = Date.now();
        let fullResponse = '';
        try {
          if (state.planMode) {
            fullResponse = await agent.chat(
              `[PLAN MODE — read-only exploration, do NOT modify files]\n${skillPrompt}`,
            );
          } else if (isStreaming) {
            const stream = agent.streamChat(skillPrompt);
            for await (const chunk of stream) {
              fullResponse += chunk;
              dispatch({ type: 'STREAM_CHUNK', chunk });
            }
          } else {
            fullResponse = await agent.chat(skillPrompt);
          }
        } catch (error: unknown) {
          logError(error, 'Skill');
          dispatch({
            type: 'SET_ERROR',
            message: formatErrorMessage(error),
            isAuth: isAuthError(error),
          });
          return;
        }
        const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
        if (fullResponse) {
          setStaticItems((prev) => [
            ...prev,
            { id: `assistant-${turnId}`, type: 'assistant', content: fullResponse },
            { id: `timing-${turnId}`, type: 'timing', elapsed },
          ]);
        }
        dispatch({ type: 'FINISH_RUN', response: fullResponse });
        return;
      }

      // Sprint 34: Handle custom slash commands
      if (trimmed.startsWith('/')) {
        const spaceIdx = trimmed.indexOf(' ');
        const cmdName = spaceIdx !== -1 ? trimmed.slice(0, spaceIdx) : trimmed;
        const cmdArgs = spaceIdx !== -1 ? trimmed.slice(spaceIdx + 1).trim() : '';
        const customCmd = customCommands.find((c) => c.name === cmdName);
        if (customCmd) {
          // Expand template and submit as a user message to the agent
          const expandedPrompt = expandCommandTemplate(customCmd.template, cmdArgs);
          // Fall through to process as regular user message
          // by replacing `trimmed` in the closure below
          const finalInput = expandedPrompt;
          ctrlCCount.current = 0;
          turnCounter.current++;
          const turnId = turnCounter.current;
          dispatch({ type: 'ADD_USER_MESSAGE', content: trimmed });
          setStaticItems((prev) => [
            ...prev,
            {
              id: `user-${turnId}`,
              type: 'user-badge',
              text: trimmed,
            },
          ]);
          dispatch({ type: 'START_RUN' });
          snapshotManager?.startTurn();
          const startTime = Date.now();
          let fullResponse = '';
          try {
            if (state.planMode) {
              fullResponse = await agent.chat(`[PLAN MODE — read-only exploration, do NOT modify files]\n${finalInput}`);
            } else if (isStreaming) {
              const stream = agent.streamChat(finalInput);
              for await (const chunk of stream) {
                fullResponse += chunk;
                dispatch({ type: 'STREAM_CHUNK', chunk });
              }
            } else {
              fullResponse = await agent.chat(finalInput);
            }
          } catch (error: unknown) {
            logError(error, 'Chat');
            dispatch({ type: 'SET_ERROR', message: formatErrorMessage(error), isAuth: isAuthError(error) });
            return;
          }
          const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
          if (fullResponse) {
            setStaticItems((prev) => [
              ...prev,
              { id: `assistant-${turnId}`, type: 'assistant', content: fullResponse },
              { id: `timing-${turnId}`, type: 'timing', elapsed },
            ]);
          }
          dispatch({ type: 'FINISH_RUN', response: fullResponse });
          return;
        }

        // Catch-all for unrecognized slash commands
        setStaticItems((prev) => [
          ...prev,
          {
            id: `unknown-cmd-${Date.now()}`,
            type: 'user' as const,
            content: chalk.red(`\n  ${figures.cross} Unknown command: ${cmdName}\n`) +
              chalk.dim('  Type /help or use the arrow keys to see available commands.\n'),
          },
        ]);
        return;
      }

      // U5: ! Bash Mode — run shell command directly, show output, inject into context
      if (trimmed.startsWith('!')) {
        const cmd = trimmed.slice(1).trim();
        if (!cmd) return;

        turnCounter.current++;
        const turnId = turnCounter.current;

        // Show the user's bash command as a badge
        setStaticItems((prev) => [
          ...prev,
          {
            id: `user-${turnId}`,
            type: 'user-badge',
            text: trimmed,
          },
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
          // execSync throws on non-zero exit — capture stderr + stdout from the error
          const execErr = err as { stdout?: string; stderr?: string; message?: string };
          output = (execErr.stdout || '') + (execErr.stderr || '') || execErr.message || String(err);
        }

        // Truncate very long output for display
        const displayOutput = output.length > 10_000
          ? output.slice(0, 10_000) + `\n... (truncated, ${output.length.toLocaleString()} chars total)`
          : output;

        // Show output in static items
        const statusIcon = success ? chalk.green(figures.tick) : chalk.red(figures.cross);
        setStaticItems((prev) => [
          ...prev,
          {
            id: `bash-${turnId}`,
            type: 'user' as const,
            content: `\n  ${statusIcon} ${chalk.dim('$')} ${chalk.bold(cmd)}\n${chalk.dim(displayOutput)}\n`,
          },
        ]);

        // Inject command + output into agent context so it knows what happened
        const contextOutput = output.length > 50_000
          ? output.slice(0, 50_000) + '\n[...truncated]'
          : output;
        agent.injectSyntheticContext(
          `[User ran shell command directly]\n$ ${cmd}\n\nExit: ${success ? 0 : 'non-zero'}\nOutput:\n${contextOutput}`,
        );

        return;
      }

      // ---- Process user message ----
      ctrlCCount.current = 0;
      turnCounter.current++;
      const turnId = turnCounter.current;

      // Expand @mentions
      const { expanded: expandedInput, loaded: loadedFiles, images: mentionImages } = await expandMentions(trimmed);
      if (loadedFiles.length > 0) {
        setStaticItems((prev) => [
          ...prev,
          {
            id: `loaded-${turnId}`,
            type: 'loaded',
            files: loadedFiles,
          },
        ]);
      }

      // I5: Push mention images into agent's image buffer for vision models
      if (mentionImages.length > 0 && agent.imageBuffer) {
        for (const img of mentionImages) {
          agent.imageBuffer.push(img);
        }
      }

      dispatch({ type: 'ADD_USER_MESSAGE', content: trimmed });
      setStaticItems((prev) => [
        ...prev,
        {
          id: `user-${turnId}`,
          type: 'user-badge',
          text: trimmed,
        },
      ]);

      readFileCountRef.current = 0;
      dispatch({ type: 'START_RUN' });

      // Start a new snapshot turn so file captures are grouped
      snapshotManager?.startTurn();

      const startTime = Date.now();
      let fullResponse = '';

      // Sprint 42: Inject last test failure context if available
      let contextPrefix = '';
      if (toolStatusFns.lastTestFailure) {
        const failure = toolStatusFns.lastTestFailure.slice(0, 2000);
        contextPrefix = `[CONTEXT — Last test run failed. Use this to inform your fix:]\n${failure}\n\n`;
        toolStatusFns.lastTestFailure = undefined; // Clear after injection
      }

      // S48: Enhanced plan mode synthetic injection with phase-specific instructions
      let agentInput: string;
      if (state.planMode && planSessionRef?.current) {
        // Dynamic import to avoid circular deps at module level
        const { buildPlanSyntheticMessage } = await import('../core/plan-prompts.js');
        const synthetic = buildPlanSyntheticMessage(planSessionRef.current);
        agentInput = `${synthetic}\n\n${contextPrefix}${expandedInput}`;
      } else if (state.planMode) {
        agentInput = `[PLAN MODE — read-only exploration, do NOT modify files]\n${contextPrefix}${expandedInput}`;
      } else {
        agentInput = `${contextPrefix}${expandedInput}`;
      }

      // S60.5: Periodic todo reminder every 5 turns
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
        }
      } catch (error: unknown) {
        logError(error, 'Chat');
        const msg = formatErrorMessage(error);
        dispatch({ type: 'SET_ERROR', message: msg, isAuth: isAuthError(error) });
        return;
      }

      const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);

      // Sprint 28: capture cost estimates from the session singleton
      const lastCostNum = agent.getLastTurnCost();
      const sessionCostNum = agent.getSessionCost();
      const turnCostStr = lastCostNum > 0 ? `~$${lastCostNum.toFixed(4)}` : undefined;
      const sessionCostStr = sessionCostNum > 0 ? `~$${sessionCostNum.toFixed(4)}` : '';

      // Freeze live reasoning to a static thought item before FINISH_RUN clears it
      const frozenReasoning = liveReasoningRef.current;
      liveReasoningRef.current = '';
      if (frozenReasoning) {
        setStaticItems((prev) => [
          ...prev,
          {
            id: `thought-${turnId}`,
            type: 'thought' as const,
            content: frozenReasoning,
          },
        ]);
      }

      // Freeze any live thoughts (legacy path, kept for future use)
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

      // Add completed response to static items
      if (fullResponse) {
        const renderedContent = isStreaming ? fullResponse : renderMarkdown(fullResponse);
        const usagePct = agent.getTokenUsagePct();
        const usageItems: StaticItem[] = [];

        // Show context window usage warning when approaching the limit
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
          {
            id: `assistant-${turnId}`,
            type: 'assistant',
            content: renderedContent,
          },
          {
            id: `timing-${turnId}`,
            type: 'timing',
            elapsed,
            elapsedMs: Date.now() - startTime,
            cost: turnCostStr,
          },
          ...usageItems,
        ]);
      }

      dispatch({ type: 'FINISH_RUN', response: fullResponse, sessionCostStr });
    },
    [agent, isStreaming, state.history, state.phase, state.planMode, exit, snapshotManager],
  );

  // T key — toggle live reasoning or last thought; ctrl+t — toggle task tracker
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
      }
    },
    { isActive: state.phase.type === 'running' },
  );

  // Phase 4: Ctrl+P pause during running phase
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

  // T2-1: Ctrl+B — background current task during running phase
  useInput(
    (input, key) => {
      if (key.ctrl && input === 'b') {
        // Move current task to background — return to idle
        dispatch({ type: 'CANCEL_RUN' });
        setStaticItems(prev => [...prev, {
          id: `bg-${Date.now()}`, type: 'system' as const,
          content: chalk.yellow('  Task moved to background.'),
        }]);
      }
    },
    { isActive: state.phase.type === 'running' },
  );

  // T2-1: Ctrl+F×2 — kill all background tasks (double-press within 3s)
  const lastCtrlFRef = useRef<number>(0);
  useInput(
    (input, key) => {
      if (key.ctrl && input === 'f') {
        const now = Date.now();
        if (now - lastCtrlFRef.current < 3000 && state.backgroundTasks.length > 0) {
          // Kill all background tasks
          for (const task of state.backgroundTasks) {
            task.abort?.abort();
          }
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

  // N3: Double-Esc to rewind — two Esc presses within 500ms triggers undo when idle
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
          lastEscRef.current = 0; // Reset
        } else {
          lastEscRef.current = now;
        }
      }
    },
    { isActive: state.phase.type === 'idle' },
  );

  // T2-3: Plan approval key handling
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

  // T3-6: Ctrl+L — clear screen when idle
  useInput(
    (input, key) => {
      if (key.ctrl && input === 'l') {
        setStaticItems([{ id: 'banner', type: 'banner', providerName, envVarCount }]);
      }
    },
    { isActive: state.phase.type === 'idle' || state.phase.type === 'interrupted' },
  );

  // I2: Shift+Tab — cycle permission mode (default → acceptEdits → plan → default)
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

  return (
    <Box flexDirection="column">
      {/* Static items: banner, header, completed messages */}
      <Static items={staticItems}>
        {(item) => {
          if (item.type === 'banner')
            return (
              <Banner
                key={item.id}
                providerName={item.providerName!}
                envVarCount={item.envVarCount!}
              />
            );
          if (item.type === 'loaded')
            return (
              <Box key={item.id} flexDirection="column">
                {item.files!.map((f, i) => (
                  <Text key={i} dimColor>
                    {' '}
                    ↳ loaded: <Text>{f}</Text>
                  </Text>
                ))}
              </Box>
            );
          if (item.type === 'user') return <Text key={item.id}>{item.content}</Text>;
          if (item.type === 'user-badge')
            return <UserInputBadge key={item.id} text={item.text!} />;
          if (item.type === 'assistant')
            return (
              <Box borderStyle="single" borderColor={theme.colors.dotAgent} paddingX={2} marginY={1} width="100%">
                <AgentMessage key={item.id}>
                  <Text>{item.content}</Text>
                </AgentMessage>
              </Box>
            );
          if (item.type === 'timing')
            return (
              <SessionTimer
                key={item.id}
                elapsedMs={item.elapsedMs ?? parseFloat(item.elapsed ?? '0') * 1000}
                cost={item.cost}
              />
            );
          if (item.type === 'thought') {
            const firstLine =
              item.elapsed ??
              (item.content || '').split('\n').find((l) => l.trim())?.slice(0, 60) ??
              '…';
            return (
              <Box key={item.id}>
                <Text dimColor>{`  ${theme.icons.thinking} thinking ▸ ${firstLine}`}</Text>
              </Box>
            );
          }
          if (item.type === 'tool' && item.toolStatus) {
            return renderToolBlock(item.toolStatus, item.id);
          }
          if (item.type === 'system') {
            return (
              <Box key={item.id} marginY={1}>
                <Text dimColor>{item.text}</Text>
              </Box>
            );
          }
          return null;
        }}
      </Static>

      {/* Live area: task tracker, spinner, streaming response, input */}
      {/* Task tracker — toggled by ctrl+t */}
      {state.phase.type === 'running' && state.showTaskTracker && (
        <HierarchicalTaskGrid
          stepResults={agent.getSharedState().stepResults}
          totalSteps={agent.getSharedState().plan?.steps.length || 0}
          toolStatuses={state.toolStatuses}
        />
      )}

      {/* Live reasoning block — streams in real-time as the model thinks */}
      {state.phase.type === 'running' && state.liveReasoning && (
        <ThoughtBlock
          text={state.liveReasoning}
          isExpanded={state.liveReasoningExpanded}
          isLive
          onToggle={() => dispatch({ type: 'TOGGLE_LIVE_REASONING' })}
        />
      )}

      {/* Live thoughts — collapsible, toggleable with T key (future use) */}
      {state.phase.type === 'running' && state.thoughts.length > 0 && (
        <Box flexDirection="column">
          {state.thoughts.map((t) => (
            <ThoughtBlock
              key={t.id}
              text={t.text}
              isExpanded={t.isExpanded}
              onToggle={() => dispatch({ type: 'TOGGLE_THOUGHT', id: t.id })}
            />
          ))}
        </Box>
      )}

      {/* File read progress and streaming checklist should be above the thinking spinner */}
      {state.phase.type === 'running' && state.streamChunks.length === 0 && state.readFileCount > 0 && (
        <FileReadProgress
          fileCount={state.readFileCount}
          currentFile={state.currentReadFile}
        />
      )}

      {state.phase.type === 'running' && state.streamChunks.length === 0 && (
        <StreamingChecklist items={parseTasks(state.streamChunks)} />
      )}

      {/* Live Todo list updated in-place */}
      {state.phase.type === 'running' && state.todoListContent && (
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

      {state.phase.type === 'running' && state.streamChunks.length === 0 && (
        <ProgressStatus
          elapsedMs={Date.now() - state.phase.startTime}
          sessionElapsedMs={state.sessionStartMs ? Date.now() - state.sessionStartMs : 0}
          thinkingDurationMs={state.liveReasoning ? Date.now() - state.phase.startTime : undefined}
          inputTokens={state.lastInputTokens}
          outputTokens={state.lastOutputTokens}
          pipelineStage={state.pipelineStage}
          activeAgent={state.activeAgent}
          rationale={agent.getSharedState().triageResult.rationale}
        >
          {!state.showTaskTracker && (
            <Box flexDirection="column">
              {state.toolStatuses
                .filter((t) => t.status === 'running')
                .map((t, i) => (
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

      {state.phase.type === 'running' && state.streamChunks.length > 0 && (
        <Box flexDirection="column">
          <Text>{chalk.cyan(`${theme.icons.agent} pistachio`)}</Text>
          <Text>{''}</Text>
          <Text>{state.streamChunks.join('')}</Text>
        </Box>
      )}

      {state.phase.type === 'error' && (
        <Box
          flexDirection="column"
          borderStyle="round"
          borderColor={theme.colors.error}
          paddingX={2}
          paddingY={1}
          marginY={1}
        >
          {(state.phase as any).isAuth ? (
            <>
              <Text color={theme.colors.error} bold>{`${theme.icons.error}  Authentication failed`}</Text>
              <Text dimColor>{'Your API key was rejected by the provider.'}</Text>
              <Text dimColor>{'Fix: pistachio config set apiKey <your-key>'}</Text>
            </>
          ) : (
            <Text color={theme.colors.error}>{`${theme.icons.error}  ${(state.phase as any).message}`}</Text>
          )}
          <Text dimColor>{'Details: .agent/logs/debug.log'}</Text>
          <Text>{''}</Text>
          <Text dimColor>{'Press any key to continue'}</Text>
        </Box>
      )}

      {state.phase.type === 'onboarding' && (
        <Onboarding onComplete={() => dispatch({ type: 'FINISH_ONBOARDING' })} />
      )}

      {state.phase.type === 'paused' && pauseFns && (
        <PauseMenu
          onResume={async () => {
            const changedFiles = await pauseFns!.resume();
            dispatch({ type: 'RESUME_RUN' });
          }}
          onCancel={() => {
            pauseFns!.cancel();
            dispatch({ type: 'CANCEL_RUN' });
          }}
        />
      )}

      {state.phase.type === 'hitl' && (
        <HitlConfirm
          toolName={state.phase.toolName}
          message={state.phase.message}
          diffPreview={state.phase.diffPreview}
          onResult={(confirmed, allowTool, allowAll) => {
            if (allowAll) dispatch({ type: 'SET_AUTO_APPROVE' });
            const phase = state.phase as any;
            if (phase.resolveWithOptions) {
              phase.resolveWithOptions(confirmed, allowTool, allowAll);
            } else {
              phase.resolve(confirmed);
            }
            dispatch({ type: 'RESOLVE_HITL' });
          }}
        />
      )}

      {state.phase.type === 'hitl_batch' && (
        <HitlBatchConfirm
          requests={state.phase.requests}
          onComplete={() => {
            dispatch({ type: 'RESOLVE_HITL_BATCH' });
          }}
        />
      )}

      {state.phase.type === 'plan-approval' && (
        <Box flexDirection="column" paddingX={2} marginY={1} borderStyle="single" borderColor="yellow">
          <Text bold color="yellow">  Plan Review</Text>
          <Text>{state.phase.planContent.slice(0, 2000)}{state.phase.planContent.length > 2000 ? '\n  ...(truncated)' : ''}</Text>
          <Box marginTop={1}>
            <Text bold>  [A]pprove  [R]eject  Re[f]ine</Text>
          </Box>
        </Box>
      )}

      {state.phase.type === 'asking' && (
        <ClarificationPrompt
          question={state.phase.question}
          onAnswer={(answer) => {
            (state.phase as any).resolve(answer);
            dispatch({ type: 'RESOLVE_ASKING' });
          }}
        />
      )}

      {state.phase.type === 'interrupted' && (
        <ContinuationGate
          lastResponse={state.phase.lastResponse}
          onResult={(choice) => {
            if (choice === 'continue') {
              // Auto-submit a continuation prompt
              handleSubmit('Please continue with the remaining steps in your plan.');
            } else if (choice === 'manual') {
              // Just go back to idle so the user can type manual guidance
              dispatch({ type: 'CLEAR_ERROR' }); // Reusing CLEAR_ERROR to go idle
            } else {
              // Stop: just go idle
              dispatch({ type: 'CLEAR_ERROR' });
            }
          }}
        />
      )}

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
