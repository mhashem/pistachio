#!/usr/bin/env node
import { Command } from 'commander';
import chalk from 'chalk';
import { AgentCoreV2 } from './core/agent.js';
import { ContextManager } from './core/context-manager.js';
import { createModel } from './providers/ai-sdk/index.js';
import { adaptTools, type SpinnerFns } from './tools/ai-sdk-adapter.js';
import {
  CreateDirectoryTool,
  DeleteFileTool,
  DiffFilesTool,
  EditFileTool,
  GetFileInfoTool,
  ListDirectoryTool,
  MoveFileTool,
  ReadFileTool,
  ReadFileWindowTool,
  WriteFileTool,
} from './tools/file-system.js';
import { MemoryReadTool, MemoryWriteTool } from './tools/memory.js';
import { AskUserClarificationTool } from './tools/clarification.js';
import { FindFilesTool, SearchFilesTool } from './tools/search.js';
import { RunShellCommandTool } from './tools/shell.js';
import { TodoStore, TodoWriteTool, TodoReadTool } from './tools/todo.js';
import { WebFetchTool } from './tools/web.js';
import {
  GitCommitTool,
  GitDiffTool,
  GitLogTool,
  GitShowTool,
  GitStashTool,
  GitStatusTool,
} from './tools/git.js';
import { GetSymbolDefinitionTool, FindReferencesTool } from './tools/code-intel.js';
import { SubagentTool } from './tools/subagent.js';
import { type Tool } from './types/tools.js';
import type { ToolSet } from 'ai';
import { config } from './core/config.js';
import { logger, setLoggerSession } from './core/logger.js';
import * as dotenv from 'dotenv';
import figures from 'figures';
import type { ClarificationFns, HitlFns, ToolStatusFns } from './ui/helpers.js';
import { HookRunner } from './hooks/hook-runner.js';
import { LLMHooks } from './hooks/llm-hooks.js';
import { SnapshotManager } from './snapshots/snapshot-manager.js';
import { loadMcpConfig, buildMcpTools } from './mcp/loader.js';
import type { McpClient } from './mcp/client.js';

// Suppress dotenv's own console output; we surface env info in the session header.
const dotenvResult = dotenv.config({ quiet: true } as any);

const VERSION = '0.8.2';

// ---------------------------------------------------------------------------
// No-op spinner — Ink handles spinner display via React state.
// The SpinnerFns interface is kept so the AI SDK adapter can signal
// start/stop, which App.tsx intercepts via the spinnerFns bridge.
// ---------------------------------------------------------------------------
class NoOpSpinner {
  stop(): void {}
  start(_text: string): void {}
}

const program = new Command();

// ---------------------------------------------------------------------------
// First-run onboarding check
// ---------------------------------------------------------------------------

const ENV_KEY_MAP: Record<string, string> = {
  gemini: 'GEMINI_API_KEY',
  openai: 'OPENAI_API_KEY',
  claude: 'ANTHROPIC_API_KEY',
};

// ---------------------------------------------------------------------------
// Main chat session
// ---------------------------------------------------------------------------
const startChat = async (options: { provider?: string }) => {
  try {
    logger.info('Starting Pistachio session');

    const contextManager = new ContextManager();
    await contextManager.loadContext(process.cwd());

    const providerName = options.provider ?? config.get('provider');

    // Resolve API key (all providers except mock)
    let apiKey: string | undefined;
    if (providerName !== 'mock') {
      const envKey = ENV_KEY_MAP[providerName as string];
      apiKey = config.get('apiKey') || (envKey ? process.env[envKey] : undefined);
      if (!apiKey) {
        console.error(chalk.red(`${figures.cross} API key not set for "${providerName}".`));
        console.log(chalk.dim('  Run: pistachio config set apiKey <your-key>'));
        process.exit(1);
      }
    }

    // Resolve model name (Gemini checks env override)
    const modelName =
      providerName === 'gemini'
        ? (process.env.GEMINI_MODEL ?? config.get('model') ?? 'gemini-1.5-pro')
        : providerName === 'ollama'
          ? (process.env.OLLAMA_MODEL ?? config.get('model') ?? 'llama3.2')
          : (config.get('model') ?? undefined);

    // Gemini-specific: custom endpoint support
    const geminiOptions =
      providerName === 'gemini' ? { baseURL: process.env.GEMINI_HOST } : undefined;

    // Ollama-specific: host configuration
    const host =
      providerName === 'ollama' ? (process.env.OLLAMA_HOST ?? config.get('ollamaHost')) : undefined;

    if (providerName === 'gemini') {
      const host = process.env.GEMINI_HOST;
      logger.debug(`Gemini: model=${modelName} host=${host ?? 'default'}`);
    } else if (providerName === 'ollama') {
      logger.debug(`Ollama: model=${modelName} host=${host}`);
    }

    let model;
    try {
      model = createModel({
        provider: providerName as any,
        apiKey,
        model: modelName,
        geminiOptions,
        host,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error(chalk.red(`${figures.cross} ${msg}`));
      process.exit(1);
    }

    // -------------------------------------------------------------------
    // Global spinner — shared across the session
    // -------------------------------------------------------------------
    const globalSpinner = new NoOpSpinner();

    // -------------------------------------------------------------------
    // Agent + tool registration
    // -------------------------------------------------------------------

    // HITL callback — wired to React state in App.tsx via HitlConfirm component
    const hitlFns: HitlFns = {
      request: () => Promise.resolve(false), // default deny, overridden by App
    };

    const hitlConfirm = (toolName: string, message?: string): Promise<boolean> => {
      globalSpinner.stop();
      if (!process.stdin.isTTY) return Promise.resolve(false);
      return hitlFns.request(toolName, message);
    };

    // Clarification callback — wired to React state in App.tsx via ClarificationPrompt
    const clarificationFns: ClarificationFns = {
      request: () => Promise.resolve(''), // default empty, overridden by App
    };

    const clarificationRequest = (question: string): Promise<string> => {
      globalSpinner.stop();
      if (!process.stdin.isTTY) return Promise.resolve('');
      return clarificationFns.request(question);
    };

    // Tool status callbacks — wired to React state in App.tsx
    const toolStatusFns: ToolStatusFns = {
      onStart: () => {},
      onEnd: () => {},
    };

    /**
     * Wraps a Tool's execute() to report status via callbacks.
     * The callbacks are wired to React state in App.tsx.
     */
    const wrapWithToolStatus = (t: Tool): Tool => {
      const originalExecute = t.execute.bind(t);
      return {
        ...t,
        execute: async (args: any) => {
          toolStatusFns.onStart(t.name, args);
          try {
            const result = await originalExecute(args);
            const output = typeof result === 'string' ? result : JSON.stringify(result);
            toolStatusFns.onEnd(t.name, true, undefined, output);
            return result;
          } catch (error: unknown) {
            const msg = error instanceof Error ? error.message : String(error);
            toolStatusFns.onEnd(t.name, false, msg);
            throw error;
          }
        },
      };
    };

    // -------------------------------------------------------------------
    // Core tools
    // -------------------------------------------------------------------

    // Lazy ToolSet ref — populated after adaptTools() to break the circular
    // dependency between SubagentTool and the full adapted ToolSet.
    const aiToolsRef: ToolSet = {};

    const todoStore = new TodoStore();
    const coreTools: Tool[] = [
      new ReadFileTool(),
      new ReadFileWindowTool(),
      new WriteFileTool(),
      new ListDirectoryTool(),
      new RunShellCommandTool(),
      new WebFetchTool(),
      new SearchFilesTool(),
      new FindFilesTool(),
      new GetFileInfoTool(),
      new CreateDirectoryTool(),
      new MoveFileTool(),
      new DeleteFileTool(),
      new DiffFilesTool(),
      new EditFileTool(),
      new TodoWriteTool(todoStore),
      new TodoReadTool(todoStore),
      new MemoryReadTool(),
      new MemoryWriteTool(),
      new AskUserClarificationTool(clarificationRequest),
      // Sprint 26: Native git tools
      new GitStatusTool(),
      new GitDiffTool(),
      new GitLogTool(),
      new GitShowTool(),
      new GitCommitTool(),
      new GitStashTool(),
      // Sprint 27: Semantic code intelligence
      new GetSymbolDefinitionTool(
        process.cwd(),
        contextManager.getIndexer(),
        contextManager.getWorkspaceFiles(),
      ),
      new FindReferencesTool(process.cwd()),
      // Sprint 29: SubagentTool — lazy getter breaks circular dep
      new SubagentTool(model, () => aiToolsRef),
    ];

    // -------------------------------------------------------------------
    // MCP tools — loaded from .mcp.json if present
    // -------------------------------------------------------------------
    let mcpClients: McpClient[] = [];
    const mcpConfig = await loadMcpConfig(process.cwd());
    if (mcpConfig) {
      try {
        const { tools: mcpTools, clients } = await buildMcpTools(mcpConfig);
        coreTools.push(...mcpTools);
        mcpClients = clients;
        if (mcpTools.length > 0) {
          logger.info(`MCP: ${mcpTools.length} tool(s) loaded from .mcp.json`);
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        logger.error(`MCP loader error: ${msg}`);
      }
    }

    const allTools: Tool[] = coreTools.map(wrapWithToolStatus);

    const spinnerFns: SpinnerFns = {
      stop: () => globalSpinner.stop(),
      start: (text: string) => globalSpinner.start(text),
    };

    // -------------------------------------------------------------------
    // Snapshot manager — undo/redo for file changes
    // -------------------------------------------------------------------
    const snapshotManager = new SnapshotManager(process.cwd());

    // -------------------------------------------------------------------
    // Hook runner — lifecycle hooks for tool execution
    // -------------------------------------------------------------------
    const sessionId = `sess-${Date.now()}`;
    setLoggerSession(sessionId);
    const hookRunner = new HookRunner(sessionId);

    // Fire SessionStart hooks (non-blocking)
    hookRunner.runHooks('SessionStart').catch((err: unknown) => {
      const msg = err instanceof Error ? err.message : String(err);
      logger.error(`SessionStart hook error: ${msg}`);
    });

    const aiTools = adaptTools(
      allTools,
      (toolName, _args, message) => hitlConfirm(toolName, message as string | undefined),
      spinnerFns,
      hookRunner,
      snapshotManager,
    );

    // Sprint 29: Populate lazy ref so SubagentTool can access the full ToolSet at execute() time
    Object.assign(aiToolsRef, aiTools);

    logger.info(`Session ready — sessionId: ${sessionId}, provider: ${providerName}, model: ${modelName ?? providerName}, tools: ${allTools.length} (${coreTools.length} core + ${allTools.length - coreTools.length} mcp)`);

    // LLM-level hook chain — register hooks here to transform system prompts,
    // LLM params, or HTTP headers on every call (Sprint 23).
    const llmHooks = new LLMHooks();

    const agent = new AgentCoreV2(
      model,
      contextManager.getProjectContext(),
      contextManager.getSkills(),
      aiTools,
      { maxSteps: config.get('maxSteps'), llmHooks },
    );

    // -------------------------------------------------------------------
    // Ink rendering — replaces the old while(true) loop + raw mode
    // -------------------------------------------------------------------
    const envVarCount = dotenvResult.parsed ? Object.keys(dotenvResult.parsed).length : 0;
    logger.info('Agent initialized and tools registered — UI rendering starting');

    const React = await import('react');
    const { render } = await import('ink');
    const { App } = await import('./ui/App.js');
    const { needsOnboarding } = await import('./ui/Onboarding.js');

    // Close MCP server processes on exit
    const closeMcpClients = () => {
      for (const client of mcpClients) {
        client.close();
      }
    };
    process.on('exit', closeMcpClients);
    process.on('SIGINT', () => { closeMcpClients(); process.exit(0); });

    render(
      React.createElement(App, {
        agent,
        providerName: String(providerName),
        modelName: String(modelName ?? providerName),
        envVarCount,
        spinnerFns,
        toolStatusFns,
        hitlFns,
        clarificationFns,
        snapshotManager,
        showOnboarding: needsOnboarding(),
      }),
    );
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : String(error);
    logger.error(`Fatal startup error: ${msg}`, {
      stack: error instanceof Error ? error.stack : undefined,
    });
    console.error(chalk.red(`  ${figures.cross} ${msg}`));
    process.exit(1);
  }
};

// ---------------------------------------------------------------------------
// CLI program definition
// ---------------------------------------------------------------------------
program.name('pistachio').description('AI Code Agent CLI').version(VERSION);

program
  .command('chat')
  .description('Start an interactive chat session')
  .option('-p, --provider <provider>', 'LLM provider (gemini, openai, mock)')
  .action(startChat);

const configCmd = program.command('config').description('Manage persistent configuration');

configCmd
  .command('set <key> <value>')
  .description('Set a configuration value')
  .action((key: string, value: string) => {
    try {
      config.set(key as any, value);
      console.log(chalk.green(`${figures.tick} Config "${key}" → "${value}"`));
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : String(error);
      console.error(chalk.red(`${figures.cross} ${msg}`));
    }
  });

configCmd
  .command('get [key]')
  .description('Get a configuration value (or all values)')
  .action((key?: string) => {
    if (key) {
      console.log(`${key}: ${config.get(key as any)}`);
    } else {
      console.log(JSON.stringify(config.store, null, 2));
    }
  });

// Default: show help
program.action(() => program.help());

program.parse(process.argv);
