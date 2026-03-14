/**
 * @module state/reducer
 * @description The main reducer and initial state for the App state machine.
 * Extracted from App.tsx lines 219–483.
 */
import type { AppState, Action, FeedbackEvent } from './types.js';

const MAX_FEEDBACK_LOG = 100;

export const initialState: AppState = {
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
  feedbackLog: [],
  stepProgress: null,
  activeSubagent: null,
};

export function reducer(state: AppState, action: Action): AppState {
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
        stepProgress: null,
        activeSubagent: null,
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
        stepProgress: null,
        activeSubagent: null,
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
    case 'STEP_PROGRESS':
      return { ...state, stepProgress: { step: action.step, maxSteps: action.maxSteps } };
    case 'FEEDBACK_EVENT': {
      const evt = action.event;
      let subagent = state.activeSubagent;
      if (evt.type === 'subagent-start') {
        subagent = { profileName: evt.profileName, description: evt.description };
      } else if (evt.type === 'subagent-end') {
        subagent = null;
      }
      return {
        ...state,
        feedbackLog: [...state.feedbackLog.slice(-(MAX_FEEDBACK_LOG - 1)), evt],
        activeSubagent: subagent,
      };
    }
    default:
      return state;
  }
}
