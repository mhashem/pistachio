/**
 * SubagentTool — S46: Enhanced sub-agent framework.
 *
 * Upgrades from Sprint 29:
 *   - Agent profiles: sub-agents get profile-appropriate tools and personas
 *   - Subagent types: "explore" (read-only), "general" (broad), "plan" (plan mode)
 *   - Parallel execution: AI SDK can emit multiple task_agent calls per turn
 *   - Session persistence: child sessions linked via parent_id in SQLite
 *   - Tool filtering: profile-based tool access (not just task_agent removal)
 *   - Depth limit: max 1 level (sub-agents cannot spawn further sub-agents)
 *
 * Circular dependency solution: cli.ts passes a lazy `() => ToolSet` getter.
 * The getter is called only at execute() time, after the full ToolSet is built.
 */
import * as path from 'path';
import type { LanguageModel, ToolSet } from 'ai';
import type { Tool } from '../types/tools.js';
import { AgentCoreV2 } from '../core/agent.js';
import type { ProjectContext } from '../types/agent.js';
import { logger } from '../core/logger.js';
import {
  BUILT_IN_PROFILES,
  GENERAL_PROFILE,
  isToolAllowed,
  type AgentProfile,
} from '../core/agent-profiles.js';
import type { AgentRegistry } from '../core/agent-registry.js';
import type { SessionStore } from '../core/session-store.js';
import type { OrchestratorConfig } from '../core/orchestration/types.js';

/** Maximum concurrent sub-agents per parent turn. */
const MAX_CONCURRENT = 3;

/** Active sub-agent count for concurrency control. */
let activeSubagents = 0;

/** HITL confirmation function signature (matches cli.ts hitlConfirm). */
export type HitlFn = (
  toolName: string,
  args: Record<string, unknown>,
  message?: string,
  diffPreview?: string,
) => Promise<boolean>;

export interface SubagentToolOptions {
  /** Lazy getter — called at execute() time to access the fully-built ToolSet. */
  getTools: () => ToolSet;
  /** Parent session ID — used for linking child sessions. */
  parentSessionId?: string;
  /** SQLite session store for child session persistence. */
  sessionStore?: SessionStore;
  /** Optional orchestrator config factory — enables multi-agent pipeline delegation. */
  orchestratorConfig?: () => OrchestratorConfig | undefined;
  /** Callback for orchestration events (bubbled to UI). */
  onOrchestratorEvent?: (event: import('../core/orchestration/types.js').PipelineEvent) => void;
  /** Parent project context — passed to subagents for workspace awareness. */
  parentContext?: ProjectContext;
  /** Repository root path — enables worktree isolation for general subagents. */
  repoRoot?: string;
  /** T1-4: HITL function for subagent tool approval. */
  hitlFn?: HitlFn;
  /** T1-4: Reference to current permission mode (allows runtime checking). */
  permissionModeRef?: { current: string };
  /** M1: Agent registry for resolving custom agent profiles by name. */
  agentRegistry?: AgentRegistry;
  /** Callback for granular feedback events (subagent start/end/step). */
  emitFeedback?: (event: import('../ui/state/types.js').FeedbackEvent) => void;
}

export class SubagentTool implements Tool {
  name = 'task_agent';
  description =
    'Spawn a focused subagent to execute a self-contained task autonomously. ' +
    'The subagent runs in its own context window with its own tool calls. ' +
    'Available subagent types:\n' +
    '- "explore": Read-only agent for codebase exploration and analysis. ' +
    'Use this when you need to understand an unfamiliar area, map dependencies, or research before planning.\n' +
    '- "general": General-purpose agent for multi-step tasks (can read, write, execute)\n' +
    '- Any custom agent name defined in .agent/agents/ (e.g. "security-reviewer")\n' +
    'Up to 3 subagents can run in parallel — emit multiple task_agent calls in one turn.\n\n' +
    'Prefer launching explore subagents BEFORE implementing when you are unsure about:\n' +
    '- Where a feature lives in the codebase\n' +
    '- What patterns or conventions the project uses\n' +
    '- What dependencies exist between modules';
  isSafe = true;
  parameters = {
    type: 'object',
    properties: {
      subagent_type: {
        type: 'string',
        description:
          'Type of subagent: "explore" for read-only research, "general" for broad tasks, ' +
          'or a custom agent name defined in .agent/agents/.',
      },
      description: {
        type: 'string',
        description: '3-5 word summary of what the subagent will do.',
      },
      prompt: {
        type: 'string',
        description:
          'Complete autonomous task instructions. Include all context the subagent needs — ' +
          'it cannot ask follow-up questions.',
      },
    },
    required: ['subagent_type', 'description', 'prompt'],
  };

  private model: LanguageModel;
  private getTools: () => ToolSet;
  /** Set after construction once SessionStore is initialized. */
  public parentSessionId?: string;
  /** Set after construction once SessionStore is initialized. */
  public sessionStore?: SessionStore;
  /** Optional orchestrator config factory. */
  private orchestratorConfig?: () => OrchestratorConfig | undefined;
  /** Callback for orchestration events. */
  private onOrchestratorEvent?: (
    event: import('../core/orchestration/types.js').PipelineEvent,
  ) => void;
  /** Parent project context for subagent workspace awareness. */
  private parentContext?: ProjectContext;
  /** Repository root path for worktree isolation. */
  private repoRoot?: string;
  /** T1-4: HITL function inherited from parent. */
  private hitlFn?: HitlFn;
  /** T1-4: Reference to current permission mode. */
  private permissionModeRef?: { current: string };
  /** M1: Agent registry for resolving custom agent profiles. Set after construction. */
  public agentRegistry?: AgentRegistry;
  /** Callback for feedback events. */
  private emitFeedback?: (event: import('../ui/state/types.js').FeedbackEvent) => void;

  constructor(model: LanguageModel, options: SubagentToolOptions) {
    this.model = model;
    this.getTools = options.getTools;
    this.parentSessionId = options.parentSessionId;
    this.sessionStore = options.sessionStore;
    this.orchestratorConfig = options.orchestratorConfig;
    this.onOrchestratorEvent = options.onOrchestratorEvent;
    this.parentContext = options.parentContext;
    this.repoRoot = options.repoRoot;
    this.hitlFn = options.hitlFn;
    this.permissionModeRef = options.permissionModeRef;
    this.agentRegistry = options.agentRegistry;
    this.emitFeedback = options.emitFeedback;
  }

  async execute({
    subagent_type,
    description,
    prompt,
  }: {
    subagent_type: string;
    description: string;
    prompt: string;
  }): Promise<string> {
    // Orchestrator delegation path — if configured, route through multi-agent pipeline
    if (this.orchestratorConfig) {
      const orchConfig = this.orchestratorConfig();
      if (orchConfig) {
        try {
          const { orchestrate } = await import('../core/orchestration/orchestrator.js');
          const { result } = await orchestrate(prompt, orchConfig, (event) => {
            if (this.onOrchestratorEvent) {
              this.onOrchestratorEvent(event);
            }
          });
          return result;
        } catch (error: unknown) {
          const errorMsg = error instanceof Error ? error.message : String(error);
          logger.warn(`Orchestrator failed, falling back to simple subagent: ${errorMsg}`);
          // Fall through to original behavior
        }
      }
    }

    // Concurrency check
    if (activeSubagents >= MAX_CONCURRENT) {
      return `Error: Maximum ${MAX_CONCURRENT} concurrent subagents reached. Wait for existing subagents to complete.`;
    }

    // Resolve profile — check built-in profiles first, then custom registry
    const profileName = subagent_type || 'general';
    const profile: AgentProfile =
      BUILT_IN_PROFILES[profileName] ?? this.agentRegistry?.get(profileName) ?? GENERAL_PROFILE;

    // Filter tools based on profile
    const parentTools = this.getTools();
    const subTools: ToolSet = {};
    for (const [key, val] of Object.entries(parentTools)) {
      // Always exclude task_agent from sub-agents (depth limit = 1)
      if (key === 'task_agent') continue;
      // Check if the profile allows this tool
      if (isToolAllowed(profile, key)) {
        subTools[key] = val;
      }
    }

    // Create child session ID
    const childSessionId = `sub-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    // Create child session in SQLite
    if (this.sessionStore) {
      try {
        this.sessionStore.create({
          id: childSessionId,
          title: description,
          agentName: profile.name,
          parentId: this.parentSessionId,
        });
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        logger.warn(`Failed to create child session: ${msg}`);
      }
    }

    // T1-5: Enrich subagent context — explicitly propagate all fields
    const subContext: ProjectContext = this.parentContext
      ? {
          ...this.parentContext,
          instructions: this.parentContext.instructions,
          fileTree: this.parentContext.fileTree,
          gitContext: this.parentContext.gitContext,
          repoMap: this.parentContext.repoMap,
        }
      : {};

    // T1-5: Load unconditional rules from .agent/rules/*.md
    if (this.repoRoot) {
      try {
        const { readdirSync, readFileSync } = await import('fs');
        const rulesDir = path.join(this.repoRoot, '.agent', 'rules');
        const ruleFiles = readdirSync(rulesDir).filter(
          (f: string) => f.endsWith('.md') && !f.startsWith('_'),
        );
        const ruleContent = ruleFiles
          .map((f: string) => readFileSync(path.join(rulesDir, f), 'utf-8').trim())
          .filter(Boolean)
          .join('\n\n');
        if (ruleContent) {
          subContext.instructions = subContext.instructions
            ? `${subContext.instructions}\n\n${ruleContent}`
            : ruleContent;
        }
      } catch {
        // No rules directory — that's fine
      }
    }

    // N4: Load subagent persistent memory from .agent/memory/{profile}/MEMORY.md
    if (this.repoRoot) {
      try {
        const memPath = path.join(this.repoRoot, '.agent', 'memory', profileName, 'MEMORY.md');
        const { readFileSync } = await import('fs');
        const memContent = readFileSync(memPath, 'utf-8');
        if (memContent.trim()) {
          subContext.memory = subContext.memory
            ? `${subContext.memory}\n\n## Subagent Memory (${profileName})\n${memContent.trim()}`
            : `## Subagent Memory (${profileName})\n${memContent.trim()}`;
        }
      } catch {
        // No subagent memory file — that's fine
      }
    }

    // Worktree isolation for general subagents
    let worktreeManager: import('../core/worktree.js').WorktreeManager | undefined;
    let worktreeDir: string | undefined;

    if (profileName === 'general' && this.repoRoot) {
      try {
        const { WorktreeManager, isGitRepo } = await import('../core/worktree.js');
        if (await isGitRepo(this.repoRoot)) {
          worktreeManager = new WorktreeManager(this.repoRoot, `sub-${childSessionId}`);
          worktreeDir = await worktreeManager.create();
          logger.info(`SubagentTool: Created worktree for "${description}" at ${worktreeDir}`);
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        logger.warn(
          `SubagentTool: Worktree creation failed (continuing without isolation): ${msg}`,
        );
      }
    }

    logger.info(
      `SubagentTool: spawning "${profile.name}" subagent — "${description}" (${Object.keys(subTools).length} tools)`,
    );

    const subAgent = new AgentCoreV2(
      this.model,
      subContext,
      [], // no skills — subagents execute, not customise
      subTools,
      {
        maxSteps: profile.maxSteps ?? 10,
        profile,
        sessionStore: this.sessionStore,
        sessionId: childSessionId,
      },
    );

    activeSubagents++;
    const startMs = Date.now();
    this.emitFeedback?.({ type: 'subagent-start', profileName: profile.name, description, childSessionId, timestamp: Date.now() });

    // Wire step progress on child agent
    subAgent.onStepProgress = (step, max, toolName) => {
      this.emitFeedback?.({ type: 'step-progress', step, maxSteps: max, toolName, agentRole: profile.name, timestamp: Date.now() });
    };

    try {
      // T3-7: Enforce timeout per profile (default 5 minutes)
      const timeoutMs = profile.timeout ?? 300_000;
      const abortController = new AbortController();
      const timeoutId = setTimeout(() => abortController.abort(), timeoutMs);

      let result: string;
      try {
        result = await Promise.race([
          subAgent.chat(prompt),
          new Promise<never>((_, reject) => {
            abortController.signal.addEventListener('abort', () =>
              reject(new Error(`Subagent "${description}" timed out after ${timeoutMs / 1000}s`)),
            );
          }),
        ]);
      } finally {
        clearTimeout(timeoutId);
      }

      // Mark child session as completed
      if (this.sessionStore) {
        try {
          this.sessionStore.updateStatus(childSessionId, 'completed');
        } catch {
          // Non-critical
        }
      }

      logger.info(
        `SubagentTool: "${profile.name}" subagent "${description}" done — ${result.length} chars returned`,
      );
      this.emitFeedback?.({ type: 'subagent-end', profileName: profile.name, description, success: true, durationMs: Date.now() - startMs, timestamp: Date.now() });

      // Append worktree info to result if worktree has changes
      if (worktreeManager) {
        try {
          if (await worktreeManager.hasChanges()) {
            const branch = worktreeManager.getBranch();
            logger.info(`SubagentTool: Worktree has changes, keeping branch: ${branch}`);
            result += `\n\n[Worktree: Changes on branch "${branch}" at ${worktreeManager.getPath()}]`;
          } else {
            await worktreeManager.remove();
            logger.info(`SubagentTool: Worktree removed (no changes)`);
          }
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : String(err);
          logger.warn(`SubagentTool: Worktree cleanup failed: ${msg}`);
        }
      }

      // N1: Prefix result with agent profile for visual coloring in UI
      return `[subagent:${profile.name}] ${result}`;
    } catch (error: unknown) {
      const errorMsg = error instanceof Error ? error.message : String(error);
      logger.error(`SubagentTool: "${profile.name}" subagent "${description}" failed: ${errorMsg}`);
      this.emitFeedback?.({ type: 'subagent-end', profileName: profile.name, description, success: false, durationMs: Date.now() - startMs, timestamp: Date.now() });

      // Clean up worktree on error
      if (worktreeManager) {
        try {
          await worktreeManager.remove();
          logger.info(`SubagentTool: Worktree removed after error`);
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : String(err);
          logger.warn(`SubagentTool: Worktree cleanup failed: ${msg}`);
        }
      }

      return `Error: Subagent "${description}" failed: ${errorMsg}`;
    } finally {
      activeSubagents--;
    }
  }
}
