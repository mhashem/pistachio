import React, { useCallback, useEffect, useReducer, useRef } from 'react';
import { Box, Static, Text, useApp, useInput } from 'ink';
import { Spinner } from '@inkjs/ui';
import { Banner } from './Banner.js';
import { SessionHeader } from './SessionHeader.js';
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
import { AgentCoreV2 } from '../core/agent.js';
import type { SpinnerFns } from '../tools/ai-sdk-adapter.js';
import chalk from 'chalk';
import figures from 'figures';
import TerminalRenderer from 'marked-terminal';
import { marked } from 'marked';

// ---------------------------------------------------------------------------
// marked setup
// ---------------------------------------------------------------------------
marked.setOptions({
  renderer: new TerminalRenderer({
    code: chalk.yellow,
    blockquote: chalk.gray.italic,
    firstHeading: chalk.green.bold,
    strong: chalk.red.bold,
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
  thought: string | null;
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
  | { type: 'SET_THOUGHT'; text: string | null }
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
        thought: null,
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
        thought: null,
      };
    }
    case 'CANCEL_RUN':
      return {
        ...state,
        phase: { type: 'idle' },
        streamChunks: [],
        spinnerText: null,
        thought: null,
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
    case 'SET_THOUGHT':
      return { ...state, thought: action.text };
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
  thought: null,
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
  showOnboarding?: boolean;
}

// ---------------------------------------------------------------------------
// Static items rendered once — banner, session header, completed messages
// ---------------------------------------------------------------------------
interface StaticItem {
  id: string;
  type: 'banner' | 'header' | 'user' | 'assistant' | 'tool' | 'timing' | 'loaded' | 'thought';
  content?: string;
  providerName?: string;
  envVarCount?: number;
  toolStatus?: ToolStatusEntry;
  elapsed?: string;
  files?: string[];
}

const getToolLabel = (ts: ToolStatusEntry): string => {
  const { name, args } = ts;
  if (!args) return name;

  switch (name) {
    case 'read_file':
      return `Reading ${args.path}`;
    case 'write_file':
      return `Writing ${args.path}`;
    case 'patch_file':
      return `Patching ${args.path}`;
    case 'list_directory':
      return `Listing ${args.path || '.'}`;
    case 'run_shell_command':
      return `Running: ${args.command}`;
    case 'web_fetch':
      return `Fetching ${args.url}`;
    case 'search_files':
      return `Searching for "${args.pattern}"`;
    case 'find_files':
      return `Finding files matching "${args.pattern}"`;
    case 'get_file_info':
      return `Getting info for ${args.path}`;
    case 'create_directory':
      return `Creating directory ${args.path}`;
    case 'move_file':
      return `Moving ${args.source} → ${args.destination}`;
    case 'delete_file':
      return `Deleting ${args.path}`;
    default:
      return name;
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
  showOnboarding,
}) => {
  const { exit } = useApp();
  const [state, dispatch] = useReducer(reducer, initialState);
  const ctrlCCount = useRef(0);
  const isStreaming = process.env.LLM_RESPONSE !== 'blocking';
  const [staticItems, setStaticItems] = React.useState<StaticItem[]>([
    { id: 'banner', type: 'banner' },
    { id: 'header', type: 'header', providerName, envVarCount },
  ]);
  const turnCounter = useRef(0);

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

  // Wire onThought callback
  useEffect(() => {
    agent.onThought = (text: string) => {
      dispatch({ type: 'SET_THOUGHT', text });
      setStaticItems((prev) => [
        ...prev,
        {
          id: `thought-${Date.now()}`,
          type: 'thought',
          content: text,
        },
      ]);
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
              `  ${chalk.green('/help')}      Show this message`,
              `  ${chalk.green('/history')}   Show conversation history`,
              `  ${chalk.green('/export')}    Save session to .agent/sessions/`,
              `  ${chalk.green('/resume')}    Load a previously exported session`,
              `  ${chalk.green('/settings')}  Change provider, model, or preferences`,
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
            chalk.dim('─'.repeat(process.stdout.columns || 80)) +
            '\n' +
            chalk.green.bold('') +
            '\n\n' +
            trimmed,
        },
      ]);

      dispatch({ type: 'START_RUN' });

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

      // Add completed response to static items
      if (fullResponse) {
        const renderedContent = isStreaming ? fullResponse : renderMarkdown(fullResponse);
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
        ]);
      }

      dispatch({ type: 'FINISH_RUN', response: fullResponse });
    },
    [agent, isStreaming, state.history, state.phase, exit],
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
          if (item.type === 'banner') return <Banner key={item.id} />;
          if (item.type === 'header')
            return (
              <SessionHeader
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
              <Box key={item.id} flexDirection="column">
                <Text>{chalk.red.bold('✦ Pistachio')}</Text>
                <Text>{''}</Text>
                <Text>{item.content}</Text>
              </Box>
            );
          if (item.type === 'timing')
            return (
              <Text key={item.id} dimColor>
                {'\n  Worked for ' + item.elapsed + 's'}
              </Text>
            );
          if (item.type === 'thought')
            return (
              <Box key={item.id} marginBottom={1}>
                <Text italic dimColor>
                  {' '}
                  Thought: {item.content}
                </Text>
              </Box>
            );
          if (item.type === 'tool' && item.toolStatus) {
            const ts = item.toolStatus;
            const icon =
              ts.status === 'success'
                ? chalk.green(figures.tick)
                : ts.status === 'running'
                  ? chalk.yellow(figures.info)
                  : chalk.red(figures.cross);

            const label =
              ts.status === 'error'
                ? chalk.red(`${getToolLabel(ts)}: ${ts.errorMessage}`)
                : ts.status === 'running'
                  ? chalk.white(getToolLabel(ts))
                  : chalk.dim(getToolLabel(ts));

            return (
              <Text key={item.id}>
                {' '}
                {icon} {label}
              </Text>
            );
          }
          return null;
        }}
      </Static>

      {/* Live area: spinner, streaming response, input */}
      {state.phase.type === 'running' && state.streamChunks.length === 0 && (
        <Box flexDirection="column">
          {state.toolStatuses
            .filter((t) => t.status === 'running')
            .map((t, i) => (
              <Box key={i}>
                <Text dimColor> </Text>
                <Spinner label={getToolLabel(t)} />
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
          <Text>{chalk.red.bold('✦ Pistachio')}</Text>
          <Text>{''}</Text>
          <Text>{state.streamChunks.join('')}</Text>
        </Box>
      )}

      {state.phase.type === 'error' && (
        <Box flexDirection="column">
          {(state.phase as any).isAuth ? (
            <>
              <Text color="red" bold>
                {' '}
                {figures.cross} Authentication failed
              </Text>
              <Text dimColor> Your API key was rejected by the provider.</Text>
              <Text dimColor>
                {' '}
                Fix: <Text>pistachio config set apiKey {'<your-key>'}</Text>
              </Text>
              <Text dimColor>
                {' '}
                Full error in: <Text>.agent/logs/debug.log</Text>
              </Text>
            </>
          ) : (
            <>
              <Text color="red">
                {' '}
                {figures.cross} {(state.phase as any).message}
              </Text>
              <Text dimColor> Details: .agent/logs/debug.log</Text>
            </>
          )}
          <Text dimColor>{'\n  Press any key to continue...'}</Text>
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
        <Box flexDirection="column">
          <Text dimColor>{'─'.repeat(process.stdout.columns || 80)}</Text>
          <InputPrompt onSubmit={handleSubmit} />
        </Box>
      )}
    </Box>
  );
};
