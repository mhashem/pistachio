import React, { useCallback, useEffect, useReducer, useRef } from 'react';
import { ThoughtBlock } from './ThoughtBlock.js';
import { Box, Static, Text, useApp, useInput } from 'ink';
import { Spinner } from '@inkjs/ui';
import { Banner } from './Banner.js';
import { theme } from './theme.js';
import {
  expandMentions,
  formatErrorMessage,
  type HistoryEntry,
  type HitlFns,
  isAuthError,
  logError,
  type ToolStatusEntry,
  type ToolStatusFns,
} from './helpers.js';
import { InputPrompt } from './InputPrompt.js';
import { HitlConfirm } from './HitlConfirm.js';
import { Onboarding } from './Onboarding.js';
import { AgentCoreV2, COMPACTION_WARN_PCT } from '../core/agent.js';
import type { SpinnerFns } from '../tools/ai-sdk-adapter.js';
import type { SnapshotManager } from '../snapshots/snapshot-manager.js';
import chalk from 'chalk';
import figures from 'figures';
import TerminalRenderer from 'marked-terminal';
import { marked } from 'marked';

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
  | { type: 'hitl'; toolName: string; message?: string; resolve: (ok: boolean) => void }
  | { type: 'error'; message: string; isAuth: boolean };

interface AppState {
  phase: AppPhase;
  history: HistoryEntry[];
  streamChunks: string[];
  toolStatuses: ToolStatusEntry[];
  spinnerText: string | null;
  thoughts: ThoughtItem[];
}

type Action =
  | { type: 'SET_ONBOARDING' }
  | { type: 'FINISH_ONBOARDING' }
  | { type: 'START_RUN' }
  | { type: 'STREAM_CHUNK'; chunk: string }
  | { type: 'FINISH_RUN'; response: string }
  | { type: 'CANCEL_RUN' }
  | { type: 'ADD_USER_MESSAGE'; content: string }
  | { type: 'SET_SPINNER'; text: string | null }
  | { type: 'TOOL_STATUS'; entry: ToolStatusEntry }
  | { type: 'ADD_THOUGHT'; text: string }
  | { type: 'TOGGLE_THOUGHT'; id: string }
  | { type: 'SET_HITL'; toolName: string; message?: string; resolve: (ok: boolean) => void }
  | { type: 'RESOLVE_HITL' }
  | { type: 'SET_ERROR'; message: string; isAuth: boolean }
  | { type: 'CLEAR_ERROR' };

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
        phase: { type: 'idle' },
        history: newHistory,
        streamChunks: [],
        spinnerText: null,
        thoughts: [],
      };
    }
    case 'CANCEL_RUN':
      return {
        ...state,
        phase: { type: 'idle' },
        streamChunks: [],
        spinnerText: null,
        thoughts: [],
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
    case 'TOOL_STATUS':
      return { ...state, toolStatuses: [...state.toolStatuses, action.entry] };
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
          resolve: action.resolve,
        },
        spinnerText: null,
      };
    case 'RESOLVE_HITL':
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
};

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------
interface AppProps {
  agent: AgentCoreV2;
  providerName: string;
  envVarCount: number;
  spinnerFns: SpinnerFns;
  toolStatusFns: ToolStatusFns;
  hitlFns: HitlFns;
  snapshotManager?: SnapshotManager;
  showOnboarding?: boolean;
}

// ---------------------------------------------------------------------------
// Static items rendered once — banner, session header, completed messages
// ---------------------------------------------------------------------------
interface StaticItem {
  id: string;
  type: 'banner' | 'user' | 'assistant' | 'tool' | 'timing' | 'loaded' | 'thought';
  content?: string;
  providerName?: string;
  envVarCount?: number;
  toolStatus?: ToolStatusEntry;
  elapsed?: string;
  files?: string[];
}

/**
 * Returns the primary path/command/pattern argument for a tool status.
 * Used in the 2-column tool status display: `✔  tool_name   <arg>`.
 */
const getArgSummary = (ts: ToolStatusEntry): string => {
  const { name, args } = ts;
  if (!args) return '';
  switch (name) {
    case 'read_file':
    case 'write_file':
    case 'patch_file':
    case 'edit_file':
    case 'delete_file':
    case 'get_file_info':
      return args.path ?? '';
    case 'diff_files':
      return args.path_a ?? '';
    case 'list_directory':
    case 'create_directory':
      return args.path ?? '.';
    case 'move_file':
      return `${args.source ?? ''} → ${args.destination ?? ''}`;
    case 'run_shell_command':
      return args.command ?? '';
    case 'web_fetch':
      return args.url ?? '';
    case 'search_files':
      return `"${args.pattern ?? ''}"`;
    case 'find_files':
      return args.pattern ?? '';
    default:
      return '';
  }
};

/** Kept for Spinner label (verb phrase). */
const getToolLabel = (ts: ToolStatusEntry): string => {
  const { name, args } = ts;
  if (!args) return name;
  switch (name) {
    case 'read_file':      return `Reading ${args.path}`;
    case 'write_file':     return `Writing ${args.path}`;
    case 'patch_file':     return `Patching ${args.path}`;
    case 'edit_file':      return `Editing ${args.path}`;
    case 'list_directory': return `Listing ${args.path || '.'}`;
    case 'run_shell_command': return `Running: ${args.command}`;
    case 'web_fetch':      return `Fetching ${args.url}`;
    case 'search_files':   return `Searching for "${args.pattern}"`;
    case 'find_files':     return `Finding "${args.pattern}"`;
    case 'get_file_info':  return `Info: ${args.path}`;
    case 'create_directory': return `Creating ${args.path}`;
    case 'move_file':      return `Moving ${args.source}`;
    case 'delete_file':    return `Deleting ${args.path}`;
    case 'diff_files':     return `Diffing ${args.path_a}`;
    default:               return name;
  }
};

// ---------------------------------------------------------------------------
// App
// ---------------------------------------------------------------------------
export const App: React.FC<AppProps> = ({
  agent,
  providerName,
  envVarCount,
  spinnerFns,
  toolStatusFns,
  hitlFns,
  snapshotManager,
  showOnboarding,
}) => {
  const { exit } = useApp();
  const [state, dispatch] = useReducer(reducer, initialState);
  const ctrlCCount = useRef(0);
  const isStreaming = process.env.LLM_RESPONSE !== 'blocking';
  const [staticItems, setStaticItems] = React.useState<StaticItem[]>([
    { id: 'banner', type: 'banner', providerName, envVarCount },
  ]);
  const turnCounter = useRef(0);
  // Accumulates reasoning chunks without re-renders; flushed after stream ends
  const reasoningBufferRef = useRef<string>('');
  // Keeps a current snapshot of state.thoughts for use inside async callbacks
  const thoughtsRef = useRef<ThoughtItem[]>([]);
  useEffect(() => {
    thoughtsRef.current = state.thoughts;
  }, [state.thoughts]);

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

  // Wire hitlFns to dispatch
  useEffect(() => {
    hitlFns.request = (toolName: string, message?: string): Promise<boolean> => {
      return new Promise<boolean>((resolve) => {
        dispatch({ type: 'SET_HITL', toolName, message, resolve });
      });
    };
  }, [hitlFns]);

  // Wire toolStatusFns to dispatch + static items
  useEffect(() => {
    toolStatusFns.onStart = (name: string, args?: any) => {
      dispatch({ type: 'TOOL_STATUS', entry: { name, args, status: 'running' } });
    };
    toolStatusFns.onEnd = (name: string, success: boolean, errorMessage?: string) => {
      // Find the running entry to get its args
      const entry: ToolStatusEntry = success
        ? { name, status: 'success' }
        : { name, status: 'error', errorMessage };

      dispatch({ type: 'TOOL_STATUS', entry });

      // We'll use the args from the current running state if possible
      // but since we don't have easy access to latest state here without refs,
      // we just push the completion item. The live area uses the state.
      setStaticItems((prev) => [
        ...prev,
        {
          id: `tool-${name}-${Date.now()}`,
          type: 'tool' as const,
          toolStatus: entry,
        },
      ]);
    };
  }, [toolStatusFns]);

  // Wire onThought callback — mid-step text becomes a live ThoughtItem
  useEffect(() => {
    agent.onThought = (text: string) => {
      dispatch({ type: 'ADD_THOUGHT', text });
    };
  }, [agent]);

  // Wire onReasoning — reasoning chunks accumulate in a ref, flushed after stream
  useEffect(() => {
    agent.onReasoning = (chunk: string) => {
      reasoningBufferRef.current += chunk;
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
              `  ${chalk.green('/clear')}     Clear the terminal`,
              `  ${chalk.green('/compact')}   Summarise history to free context window`,
              `  ${chalk.green('/help')}      Show this message`,
              `  ${chalk.green('/history')}   Show conversation history`,
              `  ${chalk.green('/export')}    Save session to .agent/sessions/`,
              `  ${chalk.green('/redo')}      Redo previously undone file changes`,
              `  ${chalk.green('/resume')}    Load a previously exported session`,
              `  ${chalk.green('/settings')}  Change provider, model, or preferences`,
              `  ${chalk.green('/undo')}      Undo last turn's file changes`,
              `  ${chalk.green('exit')}       Quit Pistachio`,
              chalk.dim('\n  Tip: Shift+Enter for a new line · Enter to submit'),
              chalk.dim('  Tip: @path/to/file inlines a file · @https://... inlines a URL\n'),
            ].join('\n'),
          },
        ]);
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

      if (lower === '/compact') {
        const pct = Math.round(agent.getTokenUsagePct() * 100);
        setStaticItems((prev) => [
          ...prev,
          {
            id: `compact-start-${Date.now()}`,
            type: 'user' as const,
            content: chalk.dim(`\n  Compacting conversation (${pct}% of context used)…\n`),
          },
        ]);
        dispatch({ type: 'START_RUN' });
        try {
          const summary = await agent.compact();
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

      // TODO: /export, /resume, /settings, /clear — Phase 4

      // ---- Process user message ----
      ctrlCCount.current = 0;
      turnCounter.current++;
      const turnId = turnCounter.current;

      // Expand @mentions
      const { expanded: expandedInput, loaded: loadedFiles } = await expandMentions(trimmed);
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

      dispatch({ type: 'ADD_USER_MESSAGE', content: trimmed });
      setStaticItems((prev) => [
        ...prev,
        {
          id: `user-${turnId}`,
          type: 'user',
          content:
            '\n' +
            chalk.dim('  ' + '─'.repeat(Math.max((process.stdout.columns || 80) - 4, 20))) +
            '\n' +
            chalk.green.bold(`  ${theme.icons.user} `) +
            trimmed +
            '\n',
        },
      ]);

      dispatch({ type: 'START_RUN' });

      // Start a new snapshot turn so file captures are grouped
      snapshotManager?.startTurn();

      const startTime = Date.now();
      let fullResponse = '';

              try {
                if (isStreaming) {
                    const stream = agent.streamChat(expandedInput);
          for await (const chunk of stream) {
            if (state.phase.type === 'running' && (state.phase as any).cancelled) break;
            fullResponse += chunk;
            dispatch({ type: 'STREAM_CHUNK', chunk });
          }
        } else {
          fullResponse = await agent.chat(expandedInput);
        }
      } catch (error: unknown) {
        logError(error, 'Chat');
        const msg = formatErrorMessage(error);
        dispatch({ type: 'SET_ERROR', message: msg, isAuth: isAuthError(error) });
        return;
      }

      const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);

      // Flush any accumulated reasoning chunks as a thought item
      if (reasoningBufferRef.current) {
        dispatch({ type: 'ADD_THOUGHT', text: reasoningBufferRef.current });
        reasoningBufferRef.current = '';
      }

      // Freeze live thoughts to staticItems (collapsed summaries) before FINISH_RUN clears them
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
        if (usagePct >= COMPACTION_WARN_PCT) {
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
          },
          ...usageItems,
        ]);
      }

      dispatch({ type: 'FINISH_RUN', response: fullResponse });
    },
    [agent, isStreaming, state.history, state.phase, state.thoughts, exit, snapshotManager],
  );

  // T key — toggle last thought during running phase
  useInput(
    (input) => {
      if ((input === 't' || input === 'T') && state.thoughts.length > 0) {
        const last = state.thoughts[state.thoughts.length - 1];
        dispatch({ type: 'TOGGLE_THOUGHT', id: last.id });
      }
    },
    { isActive: state.phase.type === 'running' },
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
          if (item.type === 'assistant')
            return (
              <Box key={item.id} flexDirection="column" marginTop={1}>
                <Text>{chalk.cyan(`${theme.icons.agent} pistachio`)}</Text>
                <Text>{''}</Text>
                <Text>{item.content}</Text>
              </Box>
            );
          if (item.type === 'timing')
            return (
              <Text key={item.id} dimColor>
                {'  ' + theme.icons.clock + ' ' + item.elapsed + 's'}
              </Text>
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
            const ts = item.toolStatus;
            const icon = ts.status === 'success'
              ? chalk.green(theme.icons.success)
              : chalk.red(theme.icons.error);
            const nameStr = ts.status === 'error' ? chalk.red(ts.name) : chalk.bold(ts.name);
            const detail = ts.status === 'error'
              ? chalk.red(`  ${ts.errorMessage ?? ''}`)
              : chalk.dim(`  ${getArgSummary(ts)}`);
            return (
              <Text key={item.id}>{`  ${icon}  ${nameStr}${detail}`}</Text>
            );
          }
          return null;
        }}
      </Static>

      {/* Live area: spinner, streaming response, input */}
      {/* Live thoughts — collapsible, toggleable with T key */}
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

      {state.phase.type === 'running' && state.streamChunks.length === 0 && (
        <Box flexDirection="column">
          {state.toolStatuses
            .filter((t) => t.status === 'running')
            .map((t, i) => (
              <Box key={i} marginLeft={2}>
                <Spinner label={`${t.name}   ${chalk.dim(getArgSummary(t))}`} />
              </Box>
            ))}
          {state.toolStatuses.filter((t) => t.status === 'running').length === 0 &&
            state.spinnerText && (
              <Box>
                <Spinner label={state.spinnerText} />
              </Box>
            )}
        </Box>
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

      {state.phase.type === 'hitl' && (
        <HitlConfirm
          toolName={state.phase.toolName}
          message={state.phase.message}
          onResult={(confirmed) => {
            (state.phase as any).resolve(confirmed);
            dispatch({ type: 'RESOLVE_HITL' });
          }}
        />
      )}

      {state.phase.type === 'idle' && (
        <Box borderStyle="round" borderColor={theme.colors.border} paddingX={1} width="100%">
          <InputPrompt onSubmit={handleSubmit} />
        </Box>
      )}
    </Box>
  );
};
