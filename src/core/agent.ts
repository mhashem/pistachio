import type { LanguageModel, ModelMessage, ToolSet } from 'ai';
import { generateText } from 'ai';
import { ProjectContext, Skill } from '../types/agent.js';
import { PromptBuilder } from './prompt-builder.js';
import { logger } from './logger.js';
import { TokenManager } from './token-manager.js';
import { LLMStream, type StepLimitSummary } from './llm-stream.js';
import { Message } from '../types/provider.js';
import type { LLMHooks } from '../hooks/llm-hooks.js';
import { ContextOverflowError } from './errors.js';
import { DoomLoopDetector } from './doom-loop-detector.js';
import type { HookRunner } from '../hooks/hook-runner.js';
import { session } from './session.js';
import type { AgentProfile } from './agent-profiles.js';
import { SessionStore } from './session-store.js';
import * as fsSync from 'fs';
import * as path from 'path';
import { getModelCapabilities, selectCompactionModel } from './model-registry.js';
import { ConversationWindow } from './conversation-window.js';
import { traceAgentTurn } from './telemetry/spans.js';
import { supportsVision } from './vision.js';
import { filterToolSchemas } from '../tools/tool-filter.js';

/** Phase 6: Image data from browser_screenshot tool, buffered for next LLM call. */
export interface BufferedImage {
  base64: string;
  mimeType: string;
  description: string;
  width: number;
  height: number;
}

/** G4: Graduated compaction stages — progressive context reduction. */
/** Stage 1: Aggressive microcompaction (lower protection threshold). */
export const COMPACTION_STAGE1_PCT = 0.7;
/** Stage 2: Fast pruning — drop lowest-scored message groups. */
export const COMPACTION_STAGE2_PCT = 0.8;
/** Stage 3: Full LLM compaction (summarization). */
export const COMPACTION_AUTO_PCT = 0.9;

/**
 * Default maximum number of tool-call round-trips per user turn.
 * Can be overridden via AgentCoreV2 constructor options or pistachio config.
 */
const DEFAULT_MAX_STEPS = 25;

/**
 * AgentCoreV2 — AI SDK-powered agent core.
 *
 * Replaces the hand-rolled tool loop and provider wire-format code
 * with AI SDK's `generateText()` / `streamText()` + `maxSteps`.
 *
 * Key differences from AgentCore v1:
 * - Messages are stored in AI SDK `ModelMessage[]` format
 * - Tool loop is handled by `maxSteps` (no manual while-loop)
 * - Provider wire-format conversion is handled by AI SDK internally
 * - HITL, truncation, and spinner are handled by tool adapter wrappers
 */
export interface AgentOptions {
  /** Maximum tool-call round-trips per turn. Defaults to 25. */
  maxSteps?: number;
  /** Optional LLM-level hook chain (system/params/headers transforms). */
  llmHooks?: LLMHooks;
  /** Agent profile — defines persona, tool restrictions, and behavior. Defaults to 'build'. */
  profile?: AgentProfile;
  /** S45: SQLite session store for persistence. */
  sessionStore?: SessionStore;
  /** S45: Session ID for persistence. Required if sessionStore is provided. */
  sessionId?: string;
  /** Optional cheaper model for compaction (summarization). Auto-selected if omitted. */
  compactionModel?: LanguageModel;
  /** G14: Todo store reference for completion validation. */
  todoStore?: import('../tools/todo.js').TodoStore;
  /** Optional hook runner for lifecycle events (PostCompact, etc.). */
  hookRunner?: HookRunner;
}

export class AgentCoreV2 {
  public onThought?: (text: string) => void;
  /** Fires with each reasoning/thinking chunk from models that support extended thinking. */
  public onReasoning?: (chunk: string) => void;
  /**
   * Fires when the agent exhausts its maxSteps budget without reaching a final answer.
   * Receives a deterministic summary of all tool calls made during the turn.
   */
  public onMaxStepsReached?: (summary: StepLimitSummary) => void;
  /** Fires when doom loop detector reaches L3 (4+ consecutive interrupted turns). */
  public onDoomLoopPause?: () => void;
  /** Fires after stream completes with final token counts. */
  public onTokens?: (inputTokens: number, outputTokens: number) => void;
  /** Fires after each tool-call step with progress. */
  public onStepProgress?: (step: number, maxSteps: number, toolName?: string) => void;
  /** Fires at the start of each turn with context usage. */
  public onTurnStart?: (turn: number, agentRole?: string, contextPct?: number) => void;
  /** Fires for granular feedback events (compaction, doom loop, etc.). */
  public onFeedback?: (event: import('../ui/state/types.js').FeedbackEvent) => void;
  /** Fires for orchestration/pipeline events (S46+). */
  public onPipelineEvent?: (event: import('./orchestration/types.js').PipelineEvent) => void;
  private sharedState: import('./orchestration/types.js').SharedState;
  private messages: ModelMessage[] = [];
  private systemPrompt: string;
  private tokenManager: TokenManager = new TokenManager();
  private maxSteps: number;
  private llmHooks?: LLMHooks;
  private turnCount = 0;
  private lastTurnInterrupted = false;
  /** Resolved model ID for capability lookups. */
  private modelId: string;
  /** Resolved provider ID for capability lookups. */
  private providerId: string;
  /** Cheaper model used for compaction/summarization. Falls back to this.model. */
  private compactionModel: LanguageModel;
  /** Rolling-window conversation management for incremental compaction. */
  private window: ConversationWindow = new ConversationWindow();
  /** Cross-turn doom loop detector with escalating interventions. */
  private doomLoopDetector: DoomLoopDetector = new DoomLoopDetector();
  /** Optional hook runner for lifecycle events. */
  private hookRunner?: HookRunner;
  /** C3: Stored for post-compaction system prompt rebuild. */
  private context: ProjectContext;
  private skills: Skill[];
  /** The active agent profile. Exposed for UI display. */
  public readonly profile?: AgentProfile;
  /** S45: SQLite session store for persistence. */
  private sessionStore?: SessionStore;
  /** S45: Session ID for persistence. */
  public readonly sessionId?: string;
  /** Phase 6: Buffered images from browser_screenshot, drained before next LLM call. */
  public imageBuffer: BufferedImage[] = [];
  /** G14: Todo store reference for completion validation. */
  private todoStore?: import('../tools/todo.js').TodoStore;

  constructor(
    private model: LanguageModel,
    context: ProjectContext,
    skills: Skill[],
    private tools: ToolSet,
    options: AgentOptions = {},
  ) {
    this.profile = options.profile;
    this.sessionStore = options.sessionStore;
    this.sessionId = options.sessionId;
    this.modelId = (model as any).modelId ?? 'unknown';
    this.providerId = (model as any).provider ?? 'unknown';
    this.compactionModel = options.compactionModel ?? model;
    this.hookRunner = options.hookRunner;
    this.todoStore = options.todoStore;
    this.sharedState = {
      triageResult: {
        complexity: 'moderate',
        obvious: false,
        risk: 'medium',
        rationale: 'Initial state',
        strategy: 'full-pipeline',
      },
      stepResults: new Map(),
      reflections: { entries: [], maxEntries: 10 },
      reasoningTraces: new Map(),
      userTask: '',
    };

    // C3: Store context and skills for post-compaction system prompt refresh
    this.context = context;
    this.skills = skills;

    // Profile maxSteps < explicit option < default
    this.maxSteps = options.maxSteps ?? options.profile?.maxSteps ?? DEFAULT_MAX_STEPS;
    this.llmHooks = options.llmHooks;
    const promptBuilder = new PromptBuilder();
    this.systemPrompt = promptBuilder.buildSystemPrompt(context, skills, options.profile);
    logger.info(
      `AgentCoreV2 initialized — profile: ${options.profile?.name ?? 'default'}, maxSteps: ${this.maxSteps}, sessionId: ${this.sessionId ?? 'none'}, systemPromptLen: ${this.systemPrompt.length} chars`,
    );

    // Sprint 54: Wire pipeline events to state
    this.onPipelineEvent = (event) => {
      if (event.type === 'state-update' && event.data) {
        this.sharedState = event.data as import('./orchestration/types.js').SharedState;
      }
    };
  }

  public getSharedState(): import('./orchestration/types.js').SharedState {
    return this.sharedState;
  }

  public wasLastTurnInterrupted(): boolean {
    return this.lastTurnInterrupted;
  }

  async chat(userInput: string): Promise<string> {
    this.turnCount++;
    const turn = this.turnCount;
    const tokensBefore = this.getTokenUsagePct();
    logger.info(
      `[Turn ${turn}] User input (${userInput.length} chars, history: ${this.messages.length} msgs, ctx: ${(tokensBefore * 100).toFixed(1)}%): ${userInput.slice(0, 200)}${userInput.length > 200 ? '…' : ''}`,
    );
    this.messages.push({ role: 'user', content: userInput });

    // S45: Persist user message to SQLite
    this.persistMessage({ role: 'user', content: userInput });

    // Auto-title on first user message
    if (this.turnCount === 1) {
      this.autoTitle(userInput);
    }

    // Emit turn-start event
    this.onTurnStart?.(turn, this.profile?.name, Math.round(tokensBefore * 100));

    // G4: Graduated compaction — progressive context reduction
    if (tokensBefore >= COMPACTION_AUTO_PCT) {
      logger.info(`[Turn ${turn}] Token usage ≥90% — Stage 3: full LLM compaction`);
      this.onFeedback?.({ type: 'compaction-triggered', stage: 3, contextPct: Math.round(tokensBefore * 100), timestamp: Date.now() });
      await this.compact();
    } else if (tokensBefore >= COMPACTION_STAGE2_PCT) {
      logger.info(
        `[Turn ${turn}] Token usage ≥80% — Stage 2: aggressive microcompaction + pruning`,
      );
      this.onFeedback?.({ type: 'compaction-triggered', stage: 2, contextPct: Math.round(tokensBefore * 100), timestamp: Date.now() });
      this.microcompact(20_000); // Lower protection threshold
    } else if (tokensBefore >= COMPACTION_STAGE1_PCT) {
      logger.info(`[Turn ${turn}] Token usage ≥70% — Stage 1: microcompaction`);
      this.onFeedback?.({ type: 'compaction-triggered', stage: 1, contextPct: Math.round(tokensBefore * 100), timestamp: Date.now() });
      this.microcompact();
    }

    // Doom loop: inject escalation context if needed (including fuzzy detection)
    const doomContext = this.doomLoopDetector.getContextInjection();
    if (doomContext) {
      this.messages.push({ role: 'user', content: doomContext });
      logger.info(
        `[Turn ${turn}] Doom loop escalation (level ${this.doomLoopDetector.getLevel()}, fuzzyScore: ${this.doomLoopDetector.getFuzzyScore().toFixed(1)})`,
      );
      this.onFeedback?.({ type: 'doom-loop-escalation', level: this.doomLoopDetector.getLevel(), fuzzyScore: this.doomLoopDetector.getFuzzyScore(), timestamp: Date.now() });
    }

    const pruned = this.pruneForAISDK();

    // Phase 6: Inject buffered images as multimodal user message parts
    if (this.imageBuffer.length > 0 && supportsVision(this.modelId, this.providerId)) {
      const imageParts: any[] = this.imageBuffer.map((img) => ({
        type: 'image',
        image: Buffer.from(img.base64, 'base64'),
        mimeType: img.mimeType,
      }));
      // Add description text
      const descriptions = this.imageBuffer.map((img) => img.description).join('\n');
      const multimodalMsg: ModelMessage = {
        role: 'user',
        content: [
          { type: 'text', text: `[Screenshots attached]\n${descriptions}` },
          ...imageParts,
        ] as any,
      };
      pruned.push(multimodalMsg);
      this.messages.push(multimodalMsg);
      logger.info(`[Turn ${turn}] Injected ${this.imageBuffer.length} image(s) into LLM context`);
      this.imageBuffer = [];
    }

    logger.debug(
      `[Turn ${turn}] Sending ${pruned.length} msgs to LLM (pruned from ${this.messages.length})`,
    );

    // I4: Filter tool schemas based on agent profile context
    const activeTools = filterToolSchemas(this.tools, { planMode: this.profile?.name === 'plan' });

    let result;
    try {
      result = await traceAgentTurn(this.profile?.name ?? 'build', turn, () =>
        LLMStream.generate({
          model: this.model,
          system: this.systemPrompt,
          messages: pruned,
          tools: activeTools,
          maxSteps: this.maxSteps,
          turn,
          agentRole: this.profile?.name,
          onReasoning: this.onReasoning,
          onMaxStepsReached: this.onMaxStepsReached,
          onStepProgress: this.onStepProgress,
          hooks: this.llmHooks,
        }),
      );
    } catch (error) {
      if (error instanceof ContextOverflowError) {
        logger.warn(`[Turn ${turn}] ContextOverflow caught — compacting and retrying`);
        await this.compact();
        const retryPruned = this.pruneForAISDK();
        result = await traceAgentTurn(this.profile?.name ?? 'build', turn, () =>
          LLMStream.generate({
            model: this.model,
            system: this.systemPrompt,
            messages: retryPruned,
            tools: activeTools,
            maxSteps: this.maxSteps,
            turn,
            agentRole: this.profile?.name,
            onReasoning: this.onReasoning,
            onMaxStepsReached: this.onMaxStepsReached,
            onStepProgress: this.onStepProgress,
            hooks: this.llmHooks,
          }),
        );
      } else {
        throw error;
      }
    }

    this.lastTurnInterrupted = result.interrupted;
    this.doomLoopDetector.recordTurn(result.interrupted);

    // C1: Hard UI pause when doom loop reaches L3
    if (this.doomLoopDetector.getLevel() === 3) {
      this.onDoomLoopPause?.();
    }

    // Persist all response messages (assistant + tool results from all steps)
    this.messages.push(...result.responseMessages);

    // S45: Persist response messages to SQLite
    this.persistResponseMessages(result.responseMessages);

    // T2-4: Record tool calls for fuzzy loop detection
    this.recordToolCallsFromResponse(result.responseMessages);

    // G2: Record tool types for exploration spiral detection
    this.recordToolTypesFromResponse(result.responseMessages);

    // G2: Inject exploration spiral reminder if triggered
    const explorationReminder = this.doomLoopDetector.getExplorationReminder();
    if (explorationReminder) {
      this.messages.push({ role: 'user', content: explorationReminder });
      logger.info(`[Turn ${turn}] Exploration spiral reminder injected`);
    }

    // T2-2: Microcompaction — prune old tool outputs when context > 50%
    const postTurnUsage = this.getTokenUsagePct();
    if (postTurnUsage > 0.5) {
      this.microcompact();
    }

    const tokensAfter = this.getTokenUsagePct();
    logger.info(
      `[Turn ${turn}] Done — finishReason: ${result.finishReason}, steps: ${result.stepCount}, responseLen: ${result.text?.length ?? 0} chars, ctx: ${(tokensAfter * 100).toFixed(1)}%`,
    );

    if (result.text) {
      logger.info(
        `[Turn ${turn}] Assistant: ${result.text.slice(0, 300)}${result.text.length > 300 ? '…' : ''}`,
      );

      // G14: Inject todo completion reminder if agent seems done but todos remain
      if (this.todoStore) {
        const pending = this.todoStore.list().filter((i) => !i.done);
        if (pending.length > 0 && this.looksLikeCompletion(result.text)) {
          const summary = pending.map((i) => `[${i.id}] ${i.text}`).join(', ');
          const nudge = this.doomLoopDetector.getTodoCompletionReminder(pending.length, summary);
          if (nudge) {
            this.messages.push({ role: 'user', content: nudge });
            logger.info(
              `[Turn ${turn}] G14: Todo completion reminder injected (${pending.length} pending)`,
            );
          }
        }
      }

      return result.text;
    }

    return "I'm not sure how to respond to that.";
  }

  async *streamChat(userInput: string): AsyncIterable<string> {
    this.turnCount++;
    const turn = this.turnCount;
    const tokensBefore = this.getTokenUsagePct();
    logger.info(
      `[Turn ${turn}] User input/stream (${userInput.length} chars, history: ${this.messages.length} msgs, ctx: ${(tokensBefore * 100).toFixed(1)}%): ${userInput.slice(0, 200)}${userInput.length > 200 ? '…' : ''}`,
    );
    this.messages.push({ role: 'user', content: userInput });

    // S45: Persist user message to SQLite
    this.persistMessage({ role: 'user', content: userInput });

    // Auto-title on first user message
    if (this.turnCount === 1) {
      this.autoTitle(userInput);
    }

    // Emit turn-start event
    this.onTurnStart?.(turn, this.profile?.name, Math.round(tokensBefore * 100));

    // G4: Graduated compaction — progressive context reduction (stream path)
    if (tokensBefore >= COMPACTION_AUTO_PCT) {
      logger.info(`[Turn ${turn}] Token usage ≥90% — Stage 3: full LLM compaction`);
      this.onFeedback?.({ type: 'compaction-triggered', stage: 3, contextPct: Math.round(tokensBefore * 100), timestamp: Date.now() });
      await this.compact();
    } else if (tokensBefore >= COMPACTION_STAGE2_PCT) {
      logger.info(
        `[Turn ${turn}] Token usage ≥80% — Stage 2: aggressive microcompaction + pruning`,
      );
      this.onFeedback?.({ type: 'compaction-triggered', stage: 2, contextPct: Math.round(tokensBefore * 100), timestamp: Date.now() });
      this.microcompact(20_000);
    } else if (tokensBefore >= COMPACTION_STAGE1_PCT) {
      logger.info(`[Turn ${turn}] Token usage ≥70% — Stage 1: microcompaction`);
      this.onFeedback?.({ type: 'compaction-triggered', stage: 1, contextPct: Math.round(tokensBefore * 100), timestamp: Date.now() });
      this.microcompact();
    }

    // Doom loop: inject escalation context if needed
    const streamDoomContext = this.doomLoopDetector.getContextInjection();
    if (streamDoomContext) {
      this.messages.push({ role: 'user', content: streamDoomContext });
      logger.info(
        `[Turn ${turn}] Doom loop escalation (level ${this.doomLoopDetector.getLevel()})`,
      );
      this.onFeedback?.({ type: 'doom-loop-escalation', level: this.doomLoopDetector.getLevel(), fuzzyScore: this.doomLoopDetector.getFuzzyScore(), timestamp: Date.now() });
    }

    const pruned = this.pruneForAISDK();
    logger.debug(
      `[Turn ${turn}] Sending ${pruned.length} msgs to LLM (pruned from ${this.messages.length})`,
    );

    // onComplete fires synchronously after the stream ends — captures response messages
    // without requiring a complex return type on the async generator.
    let streamMeta:
      | {
          responseMessages: ModelMessage[];
          finishReason: string;
          stepCount: number;
          interrupted: boolean;
        }
      | undefined;

    // I4: Filter tool schemas based on agent profile context
    const streamActiveTools = filterToolSchemas(this.tools, {
      planMode: this.profile?.name === 'plan',
    });

    let fullContent = '';
    const makeStreamInput = (msgs: ModelMessage[]) => ({
      model: this.model,
      system: this.systemPrompt,
      messages: msgs,
      tools: streamActiveTools,
      maxSteps: this.maxSteps,
      turn,
      agentRole: this.profile?.name,
      onReasoning: this.onReasoning,
      onMaxStepsReached: this.onMaxStepsReached,
      onStepProgress: this.onStepProgress,
      onComplete: (meta: import('./llm-stream.js').StreamMeta) => {
        streamMeta = meta;
        if (meta.inputTokens !== undefined && meta.outputTokens !== undefined) {
          this.onTokens?.(meta.inputTokens, meta.outputTokens);
        }
      },
      hooks: this.llmHooks,
    });
    try {
      for await (const chunk of LLMStream.stream(makeStreamInput(pruned))) {
        fullContent += chunk;
        yield chunk;
      }
    } catch (error) {
      if (error instanceof ContextOverflowError) {
        logger.warn(`[Turn ${turn}] ContextOverflow in stream — compacting and retrying`);
        await this.compact();
        const retryPruned = this.pruneForAISDK();
        for await (const chunk of LLMStream.stream(makeStreamInput(retryPruned))) {
          fullContent += chunk;
          yield chunk;
        }
      } else {
        throw error;
      }
    }

    // Persist all response messages (set by onComplete above)
    if (streamMeta) {
      this.messages.push(...streamMeta.responseMessages);

      // S45: Persist response messages to SQLite
      this.persistResponseMessages(streamMeta.responseMessages);
      this.lastTurnInterrupted = streamMeta.interrupted;
      this.doomLoopDetector.recordTurn(streamMeta.interrupted);

      // T2-4: Record tool calls for fuzzy loop detection
      this.recordToolCallsFromResponse(streamMeta.responseMessages);

      // C1: Hard UI pause when doom loop reaches L3
      if (this.doomLoopDetector.getLevel() === 3) {
        this.onDoomLoopPause?.();
      }

      // T2-2: Microcompaction — prune old tool outputs when context > 50%
      const postStreamUsage = this.getTokenUsagePct();
      if (postStreamUsage > 0.5) {
        this.microcompact();
      }
    }

    const tokensAfter = this.getTokenUsagePct();
    logger.info(
      `[Turn ${turn}] Done — finishReason: ${streamMeta?.finishReason ?? 'unknown'}, steps: ${streamMeta?.stepCount ?? 0}, responseLen: ${fullContent.length} chars, ctx: ${(tokensAfter * 100).toFixed(1)}%`,
    );

    if (fullContent) {
      logger.info(
        `[Turn ${turn}] Assistant (stream): ${fullContent.slice(0, 300)}${fullContent.length > 300 ? '…' : ''}`,
      );
    }
  }

  /**
   * Structured LLM call via LLMStream.generateObject.
   * Does NOT persist messages to history (stateless role-based calls).
   */
  async generateObject<T>(
    userInput: string,
    schema: Record<string, unknown>,
    options: { schemaName?: string; schemaDescription?: string; abortSignal?: AbortSignal } = {},
  ): Promise<T> {
    const turn = ++this.turnCount;
    const pruned = this.pruneForAISDK();

    const result = await LLMStream.generateObject<T>({
      model: this.model,
      system: this.systemPrompt,
      messages: [...pruned, { role: 'user', content: userInput }],
      schema,
      schemaName: options.schemaName,
      schemaDescription: options.schemaDescription,
      abortSignal: options.abortSignal,
      turn,
      agentRole: this.profile?.name,
      hooks: this.llmHooks,
    });

    return result.object;
  }

  getMessages(): Message[] {
    return this.coreToLegacyMessages(this.messages);
  }

  /**
   * Returns the estimated API cost (USD) for the most recent turn.
   * Reads from the session singleton populated by LLMStream. Returns 0
   * when pricing is unknown for the current provider/model (Sprint 28).
   */
  getLastTurnCost(): number {
    const providerId = (this.model as any).provider ?? 'unknown';
    const modelId = (this.model as any).modelId ?? 'unknown';
    return session.getLastCallCost(providerId, modelId);
  }

  /**
   * Returns the cumulative estimated API cost (USD) for the entire session.
   * Returns 0 when pricing is unknown for the current provider/model (Sprint 28).
   */
  getSessionCost(): number {
    const providerId = (this.model as any).provider ?? 'unknown';
    const modelId = (this.model as any).modelId ?? 'unknown';
    return session.estimateCost(providerId, modelId);
  }

  /**
   * Returns the current token usage as a fraction of the model's context window (0–1).
   * Includes the system prompt so the estimate matches what gets sent to the API.
   */
  getTokenUsagePct(): number {
    const caps = getModelCapabilities(this.modelId, this.providerId);
    const legacy: Message[] = [
      { role: 'system', content: this.systemPrompt },
      ...this.coreToLegacyMessages(this.messages),
    ];
    return this.tokenManager.countMessagesTokens(legacy) / caps.contextWindow;
  }

  /**
   * Returns a detailed breakdown of context window usage.
   * Useful for the /context command to inspect token allocation.
   */
  getContextBreakdown(): {
    system: number;
    messages: number;
    messageCount: number;
    contextWindow: number;
    usedPct: number;
    summary: string;
  } {
    const caps = getModelCapabilities(this.modelId, this.providerId);
    const systemTokens = this.tokenManager.countTokens(this.systemPrompt);
    const legacyMessages = this.coreToLegacyMessages(this.messages);
    const messageTokens = this.tokenManager.countMessagesTokens(
      legacyMessages.map((m) => ({ role: m.role, content: m.content })),
    );
    const totalUsed = systemTokens + messageTokens;
    return {
      system: systemTokens,
      messages: messageTokens,
      messageCount: this.messages.length,
      contextWindow: caps.contextWindow,
      usedPct: totalUsed / caps.contextWindow,
      summary: this.window.getSummary(),
    };
  }

  /**
   * Compacts the conversation by asking the LLM to summarise the full history,
   * then replaces all messages with a single user+assistant exchange that
   * carries the summary. Useful when the context window is nearly full.
   *
   * Returns the summary text so the caller can display it.
   */
  async compact(focus?: string): Promise<string> {
    if (this.messages.length === 0) return '';

    const tokensBeforeCompact = this.getTokenUsagePct();
    logger.info(
      `Compacting conversation history — ${this.messages.length} msgs, ctx: ${(tokensBeforeCompact * 100).toFixed(1)}%${focus ? `, focus: "${focus}"` : ''}`,
    );

    // Use incremental rolling-window summarization
    const summary = await this.window.summarizeOldTurns(
      this.messages,
      { recentWindowSize: 10, summaryBudgetTokens: 2000 },
      this.compactionModel,
      focus,
    );

    if (!summary) {
      logger.info('Compaction skipped — all messages fit within recent window');
      return '';
    }

    // Replace full history with window-managed messages (summary + recent)
    this.messages = this.window.toMessages(this.messages);

    // C3+: Re-read memory from disk before rebuilding system prompt.
    // memory_write and user edits may have changed .agent/memory.md since startup.
    try {
      const memPath = path.join(process.cwd(), '.agent', 'memory.md');
      const memContent = fsSync.readFileSync(memPath, 'utf-8');
      if (memContent.trim()) {
        this.context.memory = memContent.trim();
      }
    } catch {
      // No memory file or read error — keep existing context.memory
    }

    // C3: Re-build system prompt to ensure instructions survive compaction
    const refreshBuilder = new PromptBuilder();
    this.systemPrompt = refreshBuilder.buildSystemPrompt(this.context, this.skills, this.profile);
    logger.info('Post-compaction: system prompt refreshed (memory re-read from disk)');

    const tokensAfterCompact = this.getTokenUsagePct();
    logger.info(
      `Compaction complete — ctx: ${(tokensAfterCompact * 100).toFixed(1)}%. Summary: ${summary.slice(0, 120)}…`,
    );
    this.onFeedback?.({ type: 'compaction-complete', beforePct: Math.round(tokensBeforeCompact * 100), afterPct: Math.round(tokensAfterCompact * 100), timestamp: Date.now() });

    // Fire PostCompact hook (fire-and-forget)
    this.hookRunner?.runHooks('PostCompact').catch((err: unknown) => {
      const msg = err instanceof Error ? err.message : String(err);
      logger.warn(`PostCompact hook error: ${msg}`);
    });

    return summary;
  }

  /**
   * Replaces the conversation history with provided legacy messages.
   * Used by /resume to restore a previous session.
   */
  loadHistory(messages: Message[]): void {
    this.messages = this.legacyToModelMessages(messages);
    logger.info(
      `History loaded: ${messages.length} messages restored, ctx: ${(this.getTokenUsagePct() * 100).toFixed(1)}%`,
    );
  }

  /**
   * Prune messages for AI SDK consumption using TokenManager.
   * Converts to legacy format for pruning (TokenManager operates on Message[]),
   * then converts back to ModelMessage[].
   */
  private pruneForAISDK(): ModelMessage[] {
    const caps = getModelCapabilities(this.modelId, this.providerId);
    const legacyMessages: Message[] = [
      { role: 'system', content: this.systemPrompt },
      ...this.coreToLegacyMessages(this.messages),
    ];
    const pruned = this.tokenManager.scoredPruneMessages(legacyMessages, caps.contextWindow);
    const dropped = legacyMessages.length - pruned.length;
    if (dropped > 0) {
      logger.debug(
        `pruneForAISDK: dropped ${dropped} msgs (${legacyMessages.length} → ${pruned.length}) to fit context window`,
      );
    }
    // Remove system message (AI SDK handles it separately via `system` param)
    return this.legacyToModelMessages(pruned.filter((m) => m.role !== 'system'));
  }

  /**
   * Convert AI SDK ModelMessage[] to Pistachio legacy Message[].
   * Used for: TokenManager pruning, session export, getMessages().
   */
  private coreToLegacyMessages(messages: ModelMessage[]): Message[] {
    const result: Message[] = [];

    for (const m of messages) {
      if (m.role === 'user') {
        const text =
          typeof m.content === 'string'
            ? m.content
            : (m.content as any[])
                .filter((p: any) => p.type === 'text')
                .map((p: any) => p.text)
                .join('');
        result.push({ role: 'user', content: text });
      } else if (m.role === 'assistant') {
        // Handle both string content and content parts array
        if (typeof m.content === 'string') {
          result.push({ role: 'assistant', content: m.content });
          continue;
        }

        const parts = Array.isArray(m.content) ? m.content : [];
        const textParts = parts.filter((p: any) => p.type === 'text');
        const toolCallParts = parts.filter((p: any) => p.type === 'tool-call');

        const content = textParts.map((p: any) => p.text).join('');

        if (toolCallParts.length > 0) {
          result.push({
            role: 'assistant',
            content,
            tool_calls: toolCallParts.map((p: any) => ({
              id: p.toolCallId,
              name: p.toolName,
              arguments: p.args ?? p.input ?? {},
            })),
          });
        } else {
          result.push({ role: 'assistant', content });
        }
      } else if (m.role === 'tool') {
        const parts = Array.isArray(m.content) ? m.content : [];
        for (const p of parts as any[]) {
          if (p.type === 'tool-result') {
            const raw = p.output ?? p.result ?? '';
            // AI SDK v6 wraps output as { type: 'text', value: string }
            const rawOutput =
              raw && typeof raw === 'object' && raw.type === 'text' ? raw.value : raw;
            const output = typeof rawOutput === 'string' ? rawOutput : JSON.stringify(rawOutput);
            result.push({
              role: 'tool',
              content: output,
              name: p.toolName,
              tool_call_id: p.toolCallId,
            });
          }
        }
      }
    }

    return result;
  }

  /**
   * Convert Pistachio legacy Message[] to AI SDK ModelMessage[].
   * Used for: session resume (loadHistory), feeding pruned messages back.
   */
  private legacyToModelMessages(messages: Message[]): ModelMessage[] {
    const result: ModelMessage[] = [];

    for (const m of messages) {
      if (m.role === 'user') {
        result.push({ role: 'user', content: m.content });
      } else if (m.role === 'assistant') {
        if (m.tool_calls && m.tool_calls.length > 0) {
          const parts: any[] = [];
          if (m.content) {
            parts.push({ type: 'text', text: m.content });
          }
          for (const tc of m.tool_calls) {
            parts.push({
              type: 'tool-call',
              toolCallId: tc.id,
              toolName: tc.name,
              // AI SDK v6 ModelMessage uses `input` (not `args`) for tool call arguments.
              // Using `args` causes the Responses API to produce `arguments: undefined`,
              // which OpenAI rejects with "Missing required parameter: 'input[N].arguments'".
              input:
                typeof tc.arguments === 'string' ? JSON.parse(tc.arguments) : (tc.arguments ?? {}),
            });
          }
          result.push({ role: 'assistant', content: parts });
        } else {
          result.push({ role: 'assistant', content: m.content });
        }
      } else if (m.role === 'tool') {
        // Group consecutive tool results into one tool message
        // But since we process one at a time, push individually —
        // AI SDK accepts multiple tool messages
        result.push({
          role: 'tool',
          content: [
            {
              type: 'tool-result',
              toolCallId: m.tool_call_id!,
              toolName: m.name!,
              output: { type: 'text', value: m.content },
            },
          ],
        } as ModelMessage);
      }
      // system messages are handled separately via `system` param
    }

    return result;
  }

  /**
   * S52: Inject a synthetic context message into the conversation.
   * Used by the doom loop → ask elevation to redirect the agent.
   */
  injectSyntheticContext(text: string): void {
    this.messages.push({ role: 'user', content: text });
    logger.info(`Injected synthetic context: ${text.slice(0, 120)}…`);
  }

  // ─── S45: Session Persistence Helpers ──────────────────────────────────

  /**
   * Persist a single legacy message to SQLite (fire-and-forget).
   */
  private persistMessage(msg: {
    role: string;
    content: string;
    tool_calls?: any[];
    tool_call_id?: string;
    name?: string;
  }): void {
    if (!this.sessionStore || !this.sessionId) return;
    try {
      this.sessionStore.addMessage(this.sessionId, msg);
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : String(err);
      logger.warn(`Failed to persist message: ${errMsg}`);
    }
  }

  /**
   * Convert ModelMessage[] to legacy format and persist all to SQLite.
   */
  private persistResponseMessages(responseMessages: ModelMessage[]): void {
    if (!this.sessionStore || !this.sessionId) return;
    try {
      const legacy = this.coreToLegacyMessages(responseMessages);
      if (legacy.length > 0) {
        this.sessionStore.addMessages(this.sessionId, legacy);
      }
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : String(err);
      logger.warn(`Failed to persist response messages: ${errMsg}`);
    }
  }

  /**
   * Auto-generate a session title from the first user message.
   */
  private autoTitle(userInput: string): void {
    if (!this.sessionStore || !this.sessionId) return;
    try {
      const title = SessionStore.generateTitle(userInput);
      this.sessionStore.updateTitle(this.sessionId, title);
    } catch {
      // Non-critical
    }
  }

  // ─── T2-2: Microcompaction ─────────────────────────────────────────────

  /**
   * Prune old tool outputs in-place to delay expensive full compaction.
   * Converts to legacy format, prunes, and converts back.
   * @param protectRecentTokens — tokens of recent tool output to protect (default 40k, G4 Stage 2 uses 20k)
   */
  private microcompact(protectRecentTokens?: number): void {
    const legacy = this.coreToLegacyMessages(this.messages);
    const pruned = this.tokenManager.pruneToolOutputs(legacy, protectRecentTokens);
    if (pruned !== legacy) {
      this.messages = this.legacyToModelMessages(pruned);
      logger.info(
        `Microcompaction: pruned old tool outputs (protect: ${protectRecentTokens ?? 40_000} tokens)`,
      );
    }
  }

  // ─── G14: Completion detection ────────────────────────────────────────

  /**
   * Heuristic: does the assistant text look like it's declaring the task done?
   */
  private looksLikeCompletion(text: string): boolean {
    const completionPhrases = [
      /\ball\s+(changes?|tasks?|steps?)\s+(are\s+)?(done|complete|finished)/i,
      /\bI'?ve\s+(finished|completed|done)/i,
      /\bthat'?s\s+(everything|all|it)\b/i,
      /\blet me know if\b/i,
      /\bwork is (done|complete)/i,
      /\bimplementation is (done|complete|finished)/i,
    ];
    return completionPhrases.some((pat) => pat.test(text));
  }

  // ─── G2: Exploration Spiral Detection ─────────────────────────────────

  /**
   * Extract tool types from response messages and feed to doom loop detector.
   */
  private recordToolTypesFromResponse(responseMessages: ModelMessage[]): void {
    for (const msg of responseMessages) {
      if (msg.role !== 'assistant' || !Array.isArray(msg.content)) continue;
      for (const part of msg.content as any[]) {
        if (part.type === 'tool-call') {
          this.doomLoopDetector.recordToolType(part.toolName);
        }
      }
    }
  }

  // ─── T2-4: Fuzzy Loop Detection ───────────────────────────────────────

  /**
   * Extract tool calls from response messages and feed to doom loop detector.
   */
  private recordToolCallsFromResponse(responseMessages: ModelMessage[]): void {
    for (const msg of responseMessages) {
      if (msg.role !== 'assistant' || !Array.isArray(msg.content)) continue;
      for (const part of msg.content as any[]) {
        if (part.type === 'tool-call') {
          const args = part.args ?? part.input ?? {};
          this.doomLoopDetector.recordToolCall(part.toolName, typeof args === 'object' ? args : {});
        }
      }
    }

    // If fuzzy loop detected, escalate to L2 immediately
    if (this.doomLoopDetector.isFuzzyLoopDetected()) {
      logger.warn('Fuzzy loop detected — escalating doom loop to L2');
      // Force consecutive count to trigger L2 strategy change
      while (this.doomLoopDetector.getLevel() < 2) {
        this.doomLoopDetector.recordTurn(true);
      }
    }
  }
}
