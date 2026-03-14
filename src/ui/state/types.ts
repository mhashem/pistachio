/**
 * @module state/types
 * @description All state types for the App.tsx state machine.
 * Extracted from App.tsx lines 112–538.
 */
import type { ToolStatusEntry, HistoryEntry } from '../helpers.js';
import type { BatchedToolRequest } from '../HitlBatchConfirm.js';
import type { PipelineEvent } from '../../core/orchestration/types.js';

// ---------------------------------------------------------------------------
// State types
// ---------------------------------------------------------------------------

export interface ThoughtItem {
  id: string;
  text: string;
  isExpanded: boolean;
}

export type AppPhase =
  | { type: 'onboarding' }
  | { type: 'idle' }
  | { type: 'running'; startTime: number; cancelled: boolean }
  | { type: 'interrupted'; lastResponse: string }
  | { type: 'hitl'; toolName: string; message?: string; diffPreview?: string; resolve: (ok: boolean) => void; resolveWithOptions?: (ok: boolean, allowTool?: boolean, allowAll?: boolean) => void }
  | { type: 'hitl_batch'; requests: BatchedToolRequest[] }
  | { type: 'asking'; question: string; resolve: (answer: string) => void }
  | { type: 'error'; message: string; isAuth: boolean }
  | { type: 'paused' }
  | { type: 'plan-approval'; planContent: string; resolve: (action: 'approve' | 'reject' | 'refine', feedback?: string) => void };

/** T2-1: Background task tracking. */
export interface BackgroundTask {
  id: string;
  description: string;
  promise: Promise<string>;
  status: 'running' | 'completed' | 'failed';
  result?: string;
  startTime: number;
  abort?: AbortController;
}

export interface AppState {
  phase: AppPhase;
  history: HistoryEntry[];
  streamChunks: string[];
  toolStatuses: ToolStatusEntry[];
  spinnerText: string | null;
  thoughts: ThoughtItem[];
  liveReasoning: string;
  liveReasoningExpanded: boolean;
  showTaskTracker: boolean;
  autoApprove: boolean;
  wasInterrupted: boolean;
  sessionCostStr: string;
  planMode: boolean;
  permissionMode: 'default' | 'acceptEdits' | 'plan';
  pipelineStage: string | null;
  activeAgent: string | null;
  lastInputTokens?: number;
  lastOutputTokens?: number;
  sessionStartMs: number;
  readFileCount: number;
  currentReadFile: string;
  todoListContent: string | null;
  backgroundTasks: BackgroundTask[];
  vimMode: boolean;
  /** Rolling buffer of feedback events for granular UI display. */
  feedbackLog: FeedbackEvent[];
  stepProgress: { step: number; maxSteps: number } | null;
  activeSubagent: { profileName: string; description: string } | null;
}

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

export type Action =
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
  | { type: 'SET_HITL_BATCH'; requests: BatchedToolRequest[] }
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
  | { type: 'PIPELINE_EVENT'; event: PipelineEvent }
  | { type: 'PAUSE_RUN' }
  | { type: 'RESUME_RUN' }
  | { type: 'SET_PLAN_APPROVAL'; planContent: string; resolve: (action: 'approve' | 'reject' | 'refine', feedback?: string) => void }
  | { type: 'RESOLVE_PLAN_APPROVAL' }
  | { type: 'BACKGROUND_TASK'; task: BackgroundTask }
  | { type: 'BACKGROUND_COMPLETE'; id: string; result: string }
  | { type: 'BACKGROUND_FAIL'; id: string; error: string }
  | { type: 'KILL_BACKGROUND_TASKS' }
  | { type: 'TOGGLE_VIM_MODE' }
  | { type: 'FEEDBACK_EVENT'; event: FeedbackEvent }
  | { type: 'STEP_PROGRESS'; step: number; maxSteps: number };

// ---------------------------------------------------------------------------
// Static items rendered once — banner, session header, completed messages
// ---------------------------------------------------------------------------

export interface StaticItem {
  id: string;
  type: 'banner' | 'user' | 'user-badge' | 'assistant' | 'tool' | 'timing' | 'loaded' | 'thought' | 'system';
  content?: string;
  providerName?: string;
  envVarCount?: number;
  toolStatus?: ToolStatusEntry;
  elapsed?: string;
  elapsedMs?: number;
  cost?: string;
  files?: string[];
  text?: string;
}

// ---------------------------------------------------------------------------
// Feedback events (Phase 6)
// ---------------------------------------------------------------------------

export type FeedbackEvent =
  // Existing events
  | { type: 'hook-fired'; hook: string; toolName: string; blocked: boolean; modified: boolean; timestamp: number }
  | { type: 'snapshot-captured'; path: string; toolName: string; timestamp: number }
  | { type: 'auto-approved'; toolName: string; reason: 'allowAll' | 'allowTool' | 'acceptEdits'; timestamp: number }
  | { type: 'tool-detail'; id: string; detail: string; timestamp: number }
  | { type: 'pipeline-handoff'; from: string; to: string; stage: string; timestamp: number }
  | { type: 'context-compaction'; beforePct: number; afterPct: number; timestamp: number }
  | { type: 'destructive-warning'; command: string; patterns: string[]; timestamp: number }
  | { type: 'checkpoint-created'; ref: string; timestamp: number }
  // Agent Lifecycle
  | { type: 'step-progress'; step: number; maxSteps: number; toolName?: string; agentRole?: string; timestamp: number }
  | { type: 'subagent-start'; profileName: string; description: string; childSessionId: string; timestamp: number }
  | { type: 'subagent-end'; profileName: string; description: string; success: boolean; durationMs: number; timestamp: number }
  | { type: 'reasoning-available'; reasoningLength: number; timestamp: number }
  | { type: 'turn-start'; turn: number; agentRole?: string; contextPct?: number; timestamp: number }
  // Context & Compaction
  | { type: 'compaction-triggered'; stage: 1 | 2 | 3; contextPct: number; timestamp: number }
  | { type: 'compaction-complete'; beforePct: number; afterPct: number; timestamp: number }
  | { type: 'doom-loop-escalation'; level: number; fuzzyScore: number; timestamp: number }
  // Tool Execution
  | { type: 'tool-blocked'; toolName: string; reason: 'profile' | 'plan-mode'; timestamp: number }
  | { type: 'hitl-requested'; toolName: string; timestamp: number }
  | { type: 'hitl-resolved'; toolName: string; approved: boolean; timestamp: number }
  | { type: 'output-truncated'; toolName: string; originalChars: number; keptChars: number; timestamp: number }
  // Orchestration
  | { type: 'gate-result'; gate: 'plan' | 'code'; passed: boolean; feedback?: string; timestamp: number }
  | { type: 'retry-cycle'; gate: 'plan' | 'code'; cycle: number; maxCycles: number; timestamp: number }
  | { type: 'budget-warning'; role: string; budgetType: 'tokens' | 'cost'; actual: number; limit: number; timestamp: number }
  | { type: 'strategy-selected'; strategy: 'direct' | 'plan-implement-review' | 'full-pipeline'; rationale?: string; timestamp: number };
