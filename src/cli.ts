#!/usr/bin/env node
import { Command } from 'commander';
import chalk from 'chalk';
import { AgentCoreV2 } from './core/agent.js';
import { ContextManager } from './core/context-manager.js';
import { createModel } from './providers/ai-sdk/index.js';
import { selectCompactionModel } from './core/model-registry.js';
import { adaptTools } from './tools/adapter/index.js';
import type { SpinnerFns } from './tools/ai-sdk-adapter.js';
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
import { ShellSession } from './tools/shell-session.js';
import {
  isSandboxAvailable,
  type SandboxConfig,
  DEFAULT_SANDBOX_CONFIG,
} from './sandbox/sandbox.js';
import { TodoStore, TodoWriteTool, TodoReadTool } from './tools/todo.js';
import { WebFetchTool } from './tools/web.js';
import { WebSearchTool } from './tools/web-search.js';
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
import { MultiEditTool } from './tools/multi-edit.js';
import { NotebookTool } from './tools/notebook.js';
import { PlanEnterTool } from './tools/plan-enter.js';
import { PlanExitTool } from './tools/plan-exit.js';
import { PlanAdvanceTool } from './tools/plan-advance.js';
import {
  LspDiagnosticsTool,
  LspHoverTool,
  LspDefinitionTool,
  LspReferencesTool,
  type LspClientRef,
} from './tools/lsp-tools.js';
import { detectPrimaryLanguageServer } from './lsp/detector.js';
import { LspClient } from './lsp/client.js';
import { type Tool } from './types/tools.js';
import type { ToolSet } from 'ai';
import { config } from './core/config.js';
import { validateConfig } from './core/config-validator.js';
import { AgentRegistry } from './core/agent-registry.js';
import { BUILD_PROFILE, PLAN_PROFILE, type AgentProfile } from './core/agent-profiles.js';
import { loadAgentDefinitions } from './core/agent-loader.js';
import {
  REVIEWER_PROFILE,
  PLANNER_DEFINITION,
  REVIEWER_DEFINITION,
  IMPLEMENTER_DEFINITION,
  VERIFIER_DEFINITION,
} from './core/orchestration/profiles.js';
import { SessionStore } from './core/session-store.js';
import { logger, setLoggerSession } from './core/logger.js';
import * as dotenv from 'dotenv';
import figures from 'figures';
import type { ClarificationFns, HitlFns, ToolStatusFns } from './ui/helpers.js';
import { HookRunner } from './hooks/hook-runner.js';
import { LLMHooks } from './hooks/llm-hooks.js';
import { SnapshotManager } from './snapshots/snapshot-manager.js';
import { loadMcpConfig, buildMcpTools } from './mcp/loader.js';
import type { McpClient } from './mcp/client.js';
import { WorktreeManager, isGitRepo, getGitRoot } from './core/worktree.js';
import { PermissionManager } from './core/permissions.js';
import { loadCustomCommands } from './core/command-loader.js';
import { SemanticSearchTool } from './tools/semantic-search.js';
import { createEmbeddingModel } from './providers/ai-sdk/index.js';
import { BrowserScreenshotTool } from './tools/browser.js';
import { ThinkTool } from './tools/think.js';
import * as fs from 'fs/promises';
import * as path from 'path';

// Suppress dotenv's own console output; we surface env info in the session header.
const dotenvResult = dotenv.config({ quiet: true } as any);

import { VERSION } from './version.js';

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
// Stdin reader for pipe input (headless mode)
// ---------------------------------------------------------------------------
async function readStdin(): Promise<string> {
  return new Promise((resolve) => {
    let data = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (chunk) => {
      data += chunk;
    });
    process.stdin.on('end', () => resolve(data.trim()));
    // Timeout if no data arrives within 100ms (means no pipe)
    setTimeout(() => {
      if (!data) resolve('');
    }, 100);
  });
}

// ---------------------------------------------------------------------------
// First-run onboarding check
// ---------------------------------------------------------------------------

const ENV_KEY_MAP: Record<string, string[]> = {
  openai: ['OPENAI_API_KEY'],
  claude: ['ANTHROPIC_API_KEY'],
};

// ---------------------------------------------------------------------------
// Main chat session
// ---------------------------------------------------------------------------
interface ChatOptions {
  provider?: string;
  worktree?: string | true;
  print?: string;
  continue?: boolean;
  outputFormat?: 'text' | 'json';
}

const startChat = async (options: ChatOptions) => {
  try {
    logger.info('Starting Pistachio session');

    // -------------------------------------------------------------------
    // Worktree isolation — create an isolated git worktree if requested
    // -------------------------------------------------------------------
    let worktreeManager: WorktreeManager | undefined;
    let workingDir = process.cwd();

    if (options.worktree !== undefined) {
      if (!(await isGitRepo(workingDir))) {
        console.error(chalk.red(`${figures.cross} --worktree requires a git repository`));
        process.exit(1);
      }
      const repoRoot = await getGitRoot(workingDir);
      const worktreeName = typeof options.worktree === 'string' ? options.worktree : undefined;
      worktreeManager = new WorktreeManager(repoRoot, worktreeName);
      workingDir = await worktreeManager.create();
      process.chdir(workingDir);
      console.log(chalk.green(`${figures.tick} Working in isolated worktree: ${workingDir}`));
      console.log(chalk.dim(`  Branch: ${worktreeManager.getBranch()}`));
    }

    // Phase 5: OpenTelemetry tracing initialization
    const tracingConf = config.get('tracing');
    const tracingEnabled = process.env.PISTACHIO_TRACE_ENABLED === '1' || tracingConf?.enabled;
    if (tracingEnabled) {
      try {
        const { initTracer } = await import('./core/telemetry/index.js');
        await initTracer({
          enabled: true,
          endpoint: process.env.PISTACHIO_TRACE_URL || tracingConf?.endpoint || '',
          serviceName: tracingConf?.serviceName || 'pistachio',
          headers: tracingConf?.headers || {},
        });
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        logger.debug(`Tracing init skipped: ${msg}`);
      }
    }

    // S52: Config validation at startup
    const configIssues = validateConfig();
    const configErrors = configIssues.filter((i) => i.level === 'error');
    const configWarnings = configIssues.filter((i) => i.level === 'warning');
    for (const w of configWarnings) {
      logger.warn(`Config: ${w.message}`);
    }
    if (configErrors.length > 0) {
      for (const e of configErrors) {
        console.error(chalk.red(`${figures.cross} Config error [${e.key}]: ${e.message}`));
      }
    }

    const contextManager = new ContextManager();
    await contextManager.loadContext(process.cwd());

    const providerName = options.provider ?? config.get('provider');

    // Resolve Gemini OAuth2 config (env vars → config store fallback)
    const geminiOAuth2 =
      providerName === 'gemini'
        ? (() => {
            const tokenUrl =
              process.env.GEMINI_OAUTH2_TOKEN_URL ?? config.get('geminiOAuth2')?.tokenUrl;
            const clientId =
              process.env.GEMINI_OAUTH2_CLIENT_ID ?? config.get('geminiOAuth2')?.clientId;
            const clientSecret =
              process.env.GEMINI_OAUTH2_CLIENT_SECRET ?? config.get('geminiOAuth2')?.clientSecret;
            if (tokenUrl && clientId && clientSecret) {
              return { tokenUrl, clientId, clientSecret };
            }
            return undefined;
          })()
        : undefined;

    // Resolve Gemini base URL
    const geminiBaseURL =
      providerName === 'gemini'
        ? (process.env.GEMINI_BASE_URL ?? config.get('geminiBaseURL') ?? undefined)
        : undefined;

    // Resolve Gemini Project and Location
    const geminiProject =
      providerName === 'gemini'
        ? (process.env.GEMINI_PROJECT ?? config.get('geminiProject') ?? undefined)
        : undefined;
    const geminiLocation =
      providerName === 'gemini'
        ? (process.env.GEMINI_LOCATION ?? config.get('geminiLocation') ?? undefined)
        : undefined;

    // Gemini requires OAuth2
    if (providerName === 'gemini' && !geminiOAuth2) {
      console.error(chalk.red(`${figures.cross} OAuth2 config required for Gemini.`));
      console.log(
        chalk.dim(
          '  Set env: GEMINI_OAUTH2_TOKEN_URL, GEMINI_OAUTH2_CLIENT_ID, GEMINI_OAUTH2_CLIENT_SECRET',
        ),
      );
      process.exit(1);
    }

    // Resolve API key (all providers except mock, ollama, and gemini)
    let apiKey: string | undefined;
    if (providerName !== 'mock' && providerName !== 'gemini') {
      const envKeys = ENV_KEY_MAP[providerName as string] ?? [];
      apiKey =
        config.get('apiKey') ||
        envKeys.reduce<string | undefined>((found, key) => found || process.env[key], undefined);
      if (!apiKey && providerName !== 'ollama') {
        console.error(chalk.red(`${figures.cross} API key not set for "${providerName}".`));
        console.log(chalk.dim('  Run: pistachio config set apiKey <your-key>'));
        if (envKeys.length > 0) {
          console.log(chalk.dim(`  Or set env: ${envKeys.join(' or ')}`));
        }
        process.exit(1);
      }
    }

    // Resolve model name
    const modelName =
      providerName === 'gemini'
        ? (process.env.GEMINI_MODEL ?? config.get('model') ?? 'gemini-2.5-flash')
        : providerName === 'ollama'
          ? (process.env.OLLAMA_MODEL ?? config.get('model') ?? 'llama3.2')
          : (config.get('model') ?? undefined);

    const geminiOptions =
      providerName === 'gemini'
        ? {
            baseURL: geminiBaseURL,
            project: geminiProject,
            location: geminiLocation,
            oauth2: geminiOAuth2!, // Guaranteed by guard above
          }
        : undefined;

    // Ollama-specific: host configuration
    const host =
      providerName === 'ollama' ? (process.env.OLLAMA_HOST ?? config.get('ollamaHost')) : undefined;

    if (providerName === 'gemini') {
      logger.debug(
        `Gemini: model=${modelName} project=${geminiProject} location=${geminiLocation} baseURL=${geminiBaseURL ?? 'default'} auth=oauth2`,
      );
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

    // G12: Set provider ID on context for provider-specific prompt sections
    contextManager.getProjectContext().providerId = providerName;

    // -------------------------------------------------------------------
    // Global spinner — shared across the session
    // -------------------------------------------------------------------
    const globalSpinner = new NoOpSpinner();

    // -------------------------------------------------------------------
    // Agent + tool registration
    // -------------------------------------------------------------------

    // HITL callback — wired to React state in App.tsx via HitlConfirm component
    const hitlFns: HitlFns = {
      request: () => Promise.resolve({ confirmed: false }), // default deny, overridden by App
    };

    // Sprint 33: Granular permission manager
    const permissionManager = new PermissionManager();

    const hitlConfirm = async (
      toolName: string,
      message?: string,
      args?: unknown,
      diffPreview?: string,
    ): Promise<boolean> => {
      globalSpinner.stop();

      // Check granular permissions first (includes session-scoped allows)
      const decision = permissionManager.evaluate(toolName, args);
      if (decision === 'allow') return true;
      if (decision === 'deny') return false;
      // 'ask' or undefined → fall through to HITL

      if (!process.stdin.isTTY) return false;
      const response = await hitlFns.request(toolName, message, diffPreview);

      // I1: Session-scoped permission handling
      if (response.confirmed && response.allowTool) {
        permissionManager.addSessionAllow(toolName);
      }
      // allowAll is handled by App.tsx dispatch (SET_AUTO_APPROVE)

      return response.confirmed;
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

    const wrapWithToolStatus = (t: Tool): Tool => {
      const originalExecute = t.execute.bind(t);
      return {
        ...t,
        execute: async (args: any) => {
          const execId = `exec-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
          const startTime = Date.now();
          toolStatusFns.onStart(execId, t.name, args);
          try {
            const result = await originalExecute(args);
            const durationMs = Date.now() - startTime;
            const output = typeof result === 'string' ? result : JSON.stringify(result);

            // Enrich with extra metadata for specialized tool blocks
            const extra: Record<string, any> = { durationMs };
            if (t.name === 'run_shell_command' && args?.command) {
              extra.command = args.command;

              // Sprint 42: Track test failures for context injection
              const cmd = args.command.toLowerCase();
              const isTest =
                /\b(vitest|jest|mocha|tap|pytest|cargo test|go test)\b/.test(cmd) ||
                /\bnpm (run )?test\b/.test(cmd);
              if (isTest) {
                if (output.includes('✘ Tests FAILED') || output.includes('FAIL')) {
                  toolStatusFns.lastTestFailure = output;
                } else {
                  toolStatusFns.lastTestFailure = undefined;
                }
              }
            }
            if ((t.name === 'edit_file' || t.name === 'write_file') && output) {
              // Count +/- lines if output looks like a diff
              const lines = output.split('\n');
              let added = 0;
              let removed = 0;
              for (const line of lines) {
                if (line.startsWith('+') && !line.startsWith('+++')) added++;
                else if (line.startsWith('-') && !line.startsWith('---')) removed++;
              }
              if (added > 0 || removed > 0) {
                extra.addedLines = added;
                extra.removedLines = removed;
              }
            }

            toolStatusFns.onEnd(execId, t.name, true, undefined, output, extra);
            return result;
          } catch (error: unknown) {
            const msg = error instanceof Error ? error.message : String(error);
            toolStatusFns.onEnd(execId, t.name, false, msg);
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

    // S44: Agent profile ref — declared early so plan tools can reference it at construction
    const profileRef: { current: AgentProfile | undefined } = { current: BUILD_PROFILE };

    // S48: Plan session ref — shared between plan tools and UI
    const planSessionRef: { current: import('./core/plan-session.js').PlanSession | null } = {
      current: null,
    };

    // -------------------------------------------------------------------
    // Sandbox configuration
    // -------------------------------------------------------------------
    const sandboxConf = config.get('sandbox') ?? DEFAULT_SANDBOX_CONFIG;
    const sandboxConfig: SandboxConfig = {
      enabled: sandboxConf.enabled ?? false,
      allowNetwork: sandboxConf.allowNetwork ?? false,
      additionalReadPaths: sandboxConf.additionalReadPaths ?? [],
      additionalWritePaths: sandboxConf.additionalWritePaths ?? [],
      destructivePatterns: sandboxConf.destructivePatterns ?? [],
    };

    if (sandboxConfig.enabled) {
      const platform = isSandboxAvailable();
      if (platform) {
        logger.info(`Sandbox enabled — using ${platform}`);
        console.log(chalk.green(`${figures.tick} Sandbox enabled (${platform})`));
      } else {
        logger.warn('Sandbox enabled in config but no sandbox runtime found (sandbox-exec/bwrap)');
        console.log(
          chalk.yellow(
            `${figures.warning ?? '!'} Sandbox enabled but no runtime found — commands will run unsandboxed`,
          ),
        );
      }
    }

    // Session ID — needed early for Docker container naming
    const sessionId = `sess-${Date.now()}`;
    setLoggerSession(sessionId);

    // Phase 2: Docker sandbox setup
    const shellSession = new ShellSession(process.cwd(), sandboxConfig);
    const sandboxType = config.get('sandboxType') ?? 'auto';
    if (
      sandboxType === 'docker' ||
      (sandboxType === 'auto' && sandboxConfig.enabled && !isSandboxAvailable())
    ) {
      try {
        const { DockerRuntime } = await import('./sandbox/docker-runtime.js');
        if (DockerRuntime.isAvailable()) {
          const dockerConf = config.get('docker');
          const dockerRuntime = new DockerRuntime(sessionId, process.cwd(), {
            image: dockerConf?.image ?? 'node:20-slim',
            memoryLimit: dockerConf?.memoryLimit ?? '512m',
            cpuLimit: dockerConf?.cpuLimit ?? '1',
            allowNetwork: sandboxConfig.allowNetwork,
          });
          shellSession.setDockerRuntime(dockerRuntime);
          logger.info('Docker sandbox enabled');
          console.log(chalk.green(`${figures.tick} Docker sandbox enabled`));
        } else if (sandboxType === 'docker') {
          console.error(chalk.red(`${figures.cross} Docker not available but sandbox.type=docker`));
          process.exit(1);
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        logger.warn(`Docker sandbox init failed: ${msg}`);
      }
    }

    const todoStore = new TodoStore();
    const todoStoreRef: { current: TodoStore } = { current: todoStore };

    // S51: LSP client ref — lazily initialized when a language server is detected
    const lspClientRef: LspClientRef = { current: null };

    // Phase 1: Semantic Index ref — lazily populated after background indexing
    const semanticIndexRef: {
      current: import('./core/indexer/semantic-index.js').SemanticIndex | null;
    } = { current: null };

    // Phase 6: Browser screenshot tool ref
    const browserToolRef: { current: BrowserScreenshotTool | null } = { current: null };

    // Sprint 57: Notebook tool ref — for cleanup on exit
    const notebookToolRef: { current: NotebookTool | null } = { current: null };

    // Lazy ref for the root agent — populated after construction
    const rootAgentRef: { current: AgentCoreV2 | null } = { current: null };

    const coreTools: Tool[] = [
      new ReadFileTool(),
      new ReadFileWindowTool(),
      new WriteFileTool(),
      new ListDirectoryTool(),
      new RunShellCommandTool(shellSession),
      new WebFetchTool(),
      new WebSearchTool(),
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
      // Sprint 29 → S46: SubagentTool with profiles, session persistence, and orchestration
      // parentSessionId and sessionStore are set later, after SessionStore is created
      new SubagentTool(model, {
        getTools: () => aiToolsRef,
        parentContext: contextManager.getProjectContext(),
        repoRoot: process.cwd(),
        orchestratorConfig: () => ({
          model,
          context: contextManager.getProjectContext(),
          skills: contextManager.getSkills(),
          tools: aiToolsRef,
          llmHooks,
          sessionStore,
          parentSessionId: sessionId,
          snapshotManager,
          emitFeedback: (event: import('./ui/state/types.js').FeedbackEvent) => (toolStatusFns as any).onEvent?.(event),
        }),
        onOrchestratorEvent: (event) => {
          if (rootAgentRef.current?.onPipelineEvent) {
            rootAgentRef.current.onPipelineEvent(event);
          }
        },
        emitFeedback: (event) => (toolStatusFns as any).onEvent?.(event),
      }),
      // S48: Plan workflow tools
      new PlanEnterTool({
        profileRef,
        planSessionRef,
        planProfile: PLAN_PROFILE,
        projectRoot: process.cwd(),
      }),
      new PlanExitTool({
        profileRef,
        planSessionRef,
        buildProfile: BUILD_PROFILE,
      }),
      new PlanAdvanceTool({ planSessionRef }),
      // S51: LSP-powered code intelligence tools
      new LspDiagnosticsTool(process.cwd(), lspClientRef),
      new LspHoverTool(process.cwd(), lspClientRef),
      new LspDefinitionTool(process.cwd(), lspClientRef),
      new LspReferencesTool(process.cwd(), lspClientRef),
      // Phase 1: Semantic search (RAG)
      new SemanticSearchTool(semanticIndexRef),
      // Think tool — structured reasoning scratchpad
      new ThinkTool(),
      // Phase 6: Browser screenshots
      (() => {
        const bt = new BrowserScreenshotTool();
        browserToolRef.current = bt;
        return bt;
      })(),
      // Sprint 57: Multi-file batch edit
      new MultiEditTool(),
      // Sprint 57: Persistent REPL notebook
      (() => {
        const nt = new NotebookTool();
        notebookToolRef.current = nt;
        return nt;
      })(),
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

    // -------------------------------------------------------------------
    // S51: LSP auto-detection and startup (non-blocking)
    // -------------------------------------------------------------------
    detectPrimaryLanguageServer(process.cwd())
      .then(async (lspConfig) => {
        if (!lspConfig) return;
        logger.info(`LSP: Detected ${lspConfig.language} project — starting ${lspConfig.command}`);
        try {
          const client = new LspClient(lspConfig);
          await client.start();
          lspClientRef.current = client;
          logger.info(`LSP: ${lspConfig.language} language server ready`);
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : String(err);
          logger.warn(`LSP: Failed to start ${lspConfig.command}: ${msg}`);
        }
      })
      .catch((err: unknown) => {
        const msg = err instanceof Error ? err.message : String(err);
        logger.debug(`LSP detection skipped: ${msg}`);
      });

    // Phase 1: Background semantic indexing (fire-and-forget)
    const embeddingConf = config.get('embedding');
    if (embeddingConf?.enabled !== false) {
      const embModel = createEmbeddingModel();
      if (embModel) {
        (async () => {
          try {
            const { SemanticIndex } = await import('./core/indexer/semantic-index.js');
            const dbPath = path.join(process.cwd(), '.agent', 'vectors.db');
            await fs.mkdir(path.join(process.cwd(), '.agent'), { recursive: true });
            const semIndex = new SemanticIndex(embModel, dbPath, contextManager.getIndexer());
            semanticIndexRef.current = semIndex;
            contextManager.setSemanticIndex(semIndex);
            await semIndex.index(process.cwd(), contextManager.getWorkspaceFiles());
            logger.info('Semantic index ready');
          } catch (err: unknown) {
            const msg = err instanceof Error ? err.message : String(err);
            logger.debug(`Semantic indexing skipped: ${msg}`);
          }
        })();
      }
    }

    const allTools: Tool[] = coreTools.map(wrapWithToolStatus);

    const spinnerFns: SpinnerFns = {
      stop: () => globalSpinner.stop(),
      start: (text: string) => globalSpinner.start(text),
    };

    // Sprint 42: Plan mode ref — shared with adaptTools to block mutating tools
    const planModeRef = { current: false };

    // Phase 4: Pause gate for cooperative pause/resume
    const { PauseGate } = await import('./core/pause-gate.js');
    const pauseGate = new PauseGate();

    // -------------------------------------------------------------------
    // S44: Agent profile system — registry + active profile ref
    // -------------------------------------------------------------------
    const agentRegistry = new AgentRegistry();
    agentRegistry.loadCustomProfiles(process.cwd());

    // Orchestration: register reviewer profile + agent definitions
    agentRegistry.register(REVIEWER_PROFILE);
    agentRegistry.registerDefinition(PLANNER_DEFINITION);
    agentRegistry.registerDefinition(REVIEWER_DEFINITION);
    agentRegistry.registerDefinition(IMPLEMENTER_DEFINITION);
    agentRegistry.registerDefinition(VERIFIER_DEFINITION);

    // I1: Load declarative agent definitions from .agent/agents/*.md
    // Note: loadCustomProfiles() above also loads .md files synchronously.
    // This async path is kept for backward compatibility; duplicate registers are harmless.
    const agentDefsDir = path.join(process.cwd(), '.agent', 'agents');
    const customAgentDefs = await loadAgentDefinitions(agentDefsDir);
    for (const def of customAgentDefs) {
      agentRegistry.register(def.profile);
    }

    // M1: Wire agentRegistry to SubagentTool so custom agent types are resolvable
    const subagentToolForRegistry = coreTools.find((t) => t.name === 'task_agent') as
      | SubagentTool
      | undefined;
    if (subagentToolForRegistry) {
      subagentToolForRegistry.agentRegistry = agentRegistry;
    }

    // profileRef and planSessionRef declared earlier (before coreTools construction)

    // -------------------------------------------------------------------
    // Snapshot manager — undo/redo for file changes
    // -------------------------------------------------------------------
    const snapshotManager = new SnapshotManager(process.cwd());

    // -------------------------------------------------------------------
    // Hook runner — lifecycle hooks for tool execution
    // -------------------------------------------------------------------
    const hookRunner = new HookRunner(sessionId);

    // Fire SessionStart hooks (non-blocking)
    hookRunner.runHooks('SessionStart').catch((err: unknown) => {
      const msg = err instanceof Error ? err.message : String(err);
      logger.error(`SessionStart hook error: ${msg}`);
    });

    // Phase 6: Image buffer ref — populated after agent is created
    const imageBufferRef: { current: import('./core/agent.js').BufferedImage[] | null } = {
      current: null,
    };

    const aiTools = adaptTools(
      allTools,
      (toolName, _args, message, diffPreview) =>
        hitlConfirm(toolName, message as string | undefined, _args, diffPreview),
      spinnerFns,
      hookRunner,
      snapshotManager,
      planModeRef,
      sandboxConfig.destructivePatterns,
      profileRef,
      pauseGate,
      imageBufferRef,
      (event) => toolStatusFns.onEvent?.(event),
    );

    // Sprint 29: Populate lazy ref so SubagentTool can access the full ToolSet at execute() time
    Object.assign(aiToolsRef, aiTools);

    logger.info(
      `Session ready — sessionId: ${sessionId}, provider: ${providerName}, model: ${modelName ?? providerName}, tools: ${allTools.length} (${coreTools.length} core + ${allTools.length - coreTools.length} mcp)`,
    );

    // LLM-level hook chain — register hooks here to transform system prompts,
    // LLM params, or HTTP headers on every call (Sprint 23).
    const llmHooks = new LLMHooks();

    // -------------------------------------------------------------------
    // S45: SQLite session persistence
    // -------------------------------------------------------------------
    let sessionStore: SessionStore | undefined;
    try {
      sessionStore = new SessionStore();
      sessionStore.create({ id: sessionId, agentName: 'build' });
      logger.info(`SQLite session created: ${sessionId}`);

      // S46: Wire sessionStore and parentSessionId to SubagentTool
      const subagentTool = coreTools.find((t) => t.name === 'task_agent') as
        | SubagentTool
        | undefined;
      if (subagentTool) {
        subagentTool.sessionStore = sessionStore;
        subagentTool.parentSessionId = sessionId;
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.warn(`SessionStore init failed (falling back to in-memory): ${msg}`);
      sessionStore = undefined;
    }

    // G7: Auto-select cheaper model for compaction/summarization
    let compactionModel;
    const compactionModelId = selectCompactionModel(providerName);
    if (compactionModelId && compactionModelId !== modelName) {
      try {
        compactionModel = createModel({
          provider: providerName as any,
          apiKey,
          model: compactionModelId,
          geminiOptions,
          host,
        });
        logger.info(`G7: Using ${compactionModelId} for compaction (cheaper than ${modelName})`);
      } catch {
        // Fall back to primary model if cheaper model creation fails
        logger.info(`G7: Compaction model ${compactionModelId} unavailable, using primary model`);
      }
    }

    const agent = new AgentCoreV2(
      model,
      contextManager.getProjectContext(),
      contextManager.getSkills(),
      aiTools,
      {
        maxSteps: config.get('maxSteps'),
        llmHooks,
        profile: BUILD_PROFILE,
        sessionStore,
        sessionId,
        hookRunner,
        compactionModel,
        todoStore,
      },
    );
    rootAgentRef.current = agent;
    // Phase 6: Wire image buffer to agent
    imageBufferRef.current = agent.imageBuffer;

    // -------------------------------------------------------------------
    // Session continue — restore last session if -c flag used
    // S45: Try SQLite first, fall back to JSON files
    // -------------------------------------------------------------------
    if (options.continue) {
      let resumed = false;

      // Try SQLite first
      if (sessionStore) {
        try {
          const latest = sessionStore.getLatest();
          if (latest && latest.id !== sessionId) {
            const messages = sessionStore.getMessages(latest.id);
            if (messages.length > 0) {
              agent.loadHistory(messages as any);
              logger.info(`Resumed session from SQLite: ${latest.id} (${latest.title})`);
              if (!options.print) {
                console.log(chalk.green(`${figures.tick} Resumed session: ${latest.title}`));
              }
              resumed = true;
            }
          }
        } catch {
          // Fall through to JSON
        }
      }

      // Fall back to JSON files
      if (!resumed) {
        const sessDir = path.join(process.cwd(), '.agent', 'sessions');
        try {
          const files = (await fs.readdir(sessDir))
            .filter((f) => f.endsWith('.json'))
            .sort()
            .reverse();
          if (files.length > 0) {
            const lastSession = path.join(sessDir, files[0]);
            const raw = await fs.readFile(lastSession, 'utf-8');
            const messages = JSON.parse(raw);
            agent.loadHistory(messages);
            logger.info(`Resumed session from JSON: ${files[0]}`);
            if (!options.print) {
              console.log(chalk.green(`${figures.tick} Resumed session: ${files[0]}`));
            }
          }
        } catch {
          // No sessions to resume — continue fresh
        }
      }
    }

    // -------------------------------------------------------------------
    // Sprint 31: Headless mode — non-interactive, single-prompt execution
    // -------------------------------------------------------------------
    const headlessPrompt = options.print ?? (!process.stdin.isTTY ? await readStdin() : undefined);

    if (headlessPrompt) {
      logger.info(`Headless mode: prompt="${headlessPrompt.slice(0, 100)}"`);

      // In headless mode, auto-approve all tools (no TTY for HITL)
      hitlFns.request = () => Promise.resolve({ confirmed: true });

      try {
        const response = await agent.chat(headlessPrompt);

        if (options.outputFormat === 'json') {
          const result = {
            response,
            model: modelName ?? providerName,
            provider: providerName,
            cost: agent.getSessionCost(),
          };
          process.stdout.write(JSON.stringify(result, null, 2) + '\n');
        } else {
          process.stdout.write(response + '\n');
        }
      } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : String(error);
        if (options.outputFormat === 'json') {
          process.stdout.write(JSON.stringify({ error: msg }) + '\n');
        } else {
          process.stderr.write(chalk.red(`Error: ${msg}\n`));
        }
        process.exit(1);
      }

      // Clean up and exit
      for (const client of mcpClients) client.close();
      process.exit(0);
    }

    // -------------------------------------------------------------------
    // Interactive mode — Ink rendering
    // -------------------------------------------------------------------
    const envVarCount = dotenvResult.parsed ? Object.keys(dotenvResult.parsed).length : 0;
    logger.info('Agent initialized and tools registered — UI rendering starting');

    // Sprint 34: Load custom slash commands
    const customCommands = await loadCustomCommands(process.cwd());

    const React = await import('react');
    const { render } = await import('ink');
    const { App } = await import('./ui/App.js');
    const { needsOnboarding } = await import('./ui/Onboarding.js');

    // Clean up worktree on exit
    if (worktreeManager) {
      const wm = worktreeManager;
      const cleanupWorktree = async () => {
        if (await wm.hasChanges()) {
          console.log(chalk.yellow(`\n  Worktree kept (has changes): ${wm.getPath()}`));
          console.log(chalk.dim(`  Branch: ${wm.getBranch()}`));
        } else {
          await wm.remove();
        }
      };
      process.on('exit', () => {
        cleanupWorktree().catch(() => {});
      });
    }

    // Close MCP server processes and SQLite on exit
    let cleanedUp = false;
    const cleanup = () => {
      if (cleanedUp) return;
      cleanedUp = true;

      for (const client of mcpClients) {
        client.close();
      }
      // S51: Stop LSP server
      if (lspClientRef.current) {
        lspClientRef.current.stop().catch(() => {});
        lspClientRef.current = null;
      }
      if (sessionStore) {
        sessionStore.updateStatus(sessionId, 'idle');
        sessionStore.close();
      }
      // Phase 2: Cleanup Docker container
      shellSession.cleanup().catch(() => {});
      // Phase 1: Close semantic index DB
      if (semanticIndexRef.current) {
        semanticIndexRef.current.close();
        semanticIndexRef.current = null;
      }
      // Phase 6: Close browser
      if (browserToolRef.current) {
        browserToolRef.current.dispose().catch(() => {});
        browserToolRef.current = null;
      }
      // Sprint 57: Kill notebook REPL process
      if (notebookToolRef.current) {
        notebookToolRef.current.dispose();
        notebookToolRef.current = null;
      }
    };
    process.on('exit', cleanup);
    process.on('SIGINT', () => {
      cleanup();
      process.exit(0);
    });

    // Phase 4: Pause/resume callback bridge
    const pauseFns = {
      pause: () => {
        pauseGate.pause();
        contextManager.snapshotMtimes().catch(() => {});
      },
      resume: async () => {
        const changedFiles = await contextManager.diffWorkspaceFiles();
        if (changedFiles.length > 0) {
          agent.injectSyntheticContext(
            `[SYSTEM] Files changed while paused: ${changedFiles.join(', ')}. Review these changes.`,
          );
        }
        pauseGate.resume();
        return changedFiles;
      },
      cancel: () => {
        pauseGate.resume(); // Unblock any waiting tools
      },
      isPaused: () => pauseGate.isPaused,
    };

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
        customCommands,
        planModeRef,
        profileRef,
        sessionStore,
        planSessionRef,
        pauseFns,
        hookRunner,
        agentRegistry,
        skills: contextManager.getSkills(),
        todoStoreRef,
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
  .command('chat', { isDefault: true })
  .description('Start an interactive chat session')
  .option('--provider <provider>', 'LLM provider (gemini, openai, mock)')
  .option('-p, --print <prompt>', 'Run a single prompt non-interactively (headless mode)')
  .option('-c, --continue', 'Continue the most recent session')
  .option('-w, --worktree [name]', 'Run in an isolated git worktree')
  .option('--output-format <format>', 'Output format: text (default) or json', 'text')
  .action(startChat);

const configCmd = program.command('config').description('Manage persistent configuration');

configCmd
  .command('set <key> <value>')
  .description('Set a configuration value')
  .action((key: string, value: string) => {
    try {
      // Coerce CLI strings to native types so JSON Schema validation passes.
      // JSON.parse handles booleans, numbers, arrays, and objects natively.
      let coerced: unknown;
      try {
        coerced = JSON.parse(value);
      } catch {
        coerced = value;
      }

      config.set(key as any, coerced as any);
      console.log(chalk.green(`${figures.tick} Config "${key}" → ${JSON.stringify(coerced)}`));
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

// S49: Server mode
program
  .command('serve')
  .description('Start the Pistachio server (REST + SSE API)')
  .option('--port <port>', 'Port to listen on', '3141')
  .action(async (opts) => {
    const port = Number(opts.port);
    const { SessionStore } = await import('./core/session-store.js');
    const { PistachioServer } = await import('./server/index.js');

    let sessionStore: SessionStore;
    try {
      sessionStore = new SessionStore();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error(chalk.red(`${figures.cross} Failed to open session store: ${msg}`));
      process.exit(1);
    }

    const server = new PistachioServer({
      sessionStore,
      processMessage: async (_sessionId, content, channel) => {
        channel.emit('message.text', { text: `Echo: ${content}` });
        channel.emit('message.done', {});
        return `Echo: ${content}`;
      },
    });

    const handle = server.listen(port);
    console.log(
      chalk.green(`${figures.tick} Pistachio server listening on http://localhost:${handle.port}`),
    );
    console.log(chalk.dim('  Press Ctrl+C to stop'));

    process.on('SIGINT', () => {
      handle.close();
      sessionStore.close();
      process.exit(0);
    });
  });

// Default: show help
program.action(() => program.help());

program.parse(process.argv);
