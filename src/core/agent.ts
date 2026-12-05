import type { LanguageModel, ModelMessage, ToolSet } from 'ai';

import { ProjectContext, Skill } from '../types/agent.js';
import { PromptBuilder } from './prompt-builder.js';
import { logger } from './logger.js';
import { TokenManager } from './token-manager.js';
import {
  LLMStream,
  makeStepHandler,
  type GenerateResult,
  type StepHandler,
  type StepLimitSummary,
  type StreamMeta,
} from './llm-stream.js';
import { Message } from '../types/provider.js';
import type { LLMHooks } from '../hooks/llm-hooks.js';
import { ContextOverflowError } from './errors.js';
import type { HookRunner } from '../hooks/hook-runner.js';
import { session } from './session.js';
import type { AgentProfile } from './agent-profiles.js';
import { SessionStore } from './session-store.js';
import * as fsSync from 'fs';
import * as path from 'path';
import { getModelCapabilities, providerKey } from './model-registry.js';
import { ConversationWindow } from './conversation-window.js';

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

/**
 * Context use at which the history is summarized (checked when a turn starts and between steps).
 * Below the pre-call guard in LLMStream, which keeps 15% of small windows for output.
 */
export const COMPACTION_AUTO_PCT = 0.8;

/**
 * Default maximum number of tool-call round-trips per user turn. Reaching it pauses the
 * turn and lets the user continue. Can be overridden via constructor options or config.
 */
const DEFAULT_MAX_STEPS = 100;

/**
 * AgentCoreV2 — AI SDK-powered agent core.
 *
 * Owns the agent loop (runTurn): each step is one model request plus its tool calls
 * (LLMStream), and between steps the agent saves, compacts, delivers queued user input
 * and decides whether to continue. Provider wire formats are handled by the AI SDK;
 * HITL, truncation and spinner by the tool adapter.
 */
export interface AgentOptions {
  /** Maximum tool-call round-trips per turn. Defaults to 100. */
  maxSteps?: number;
  /** Stream model output. Off for proxies that block SSE; defaults to false. */
  streaming?: boolean;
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

  private messages: ModelMessage[] = [];
  private systemPrompt: string;
  private tokenManager: TokenManager = new TokenManager();
  private maxSteps: number;
  private llmHooks?: LLMHooks;
  private turnCount = 0;
  private lastTurnInterrupted = false;
  private turnAbort?: AbortController;
  private streaming: boolean;
  /** Text typed while a turn runs, delivered before the next step. */
  private queuedInput: string[] = [];
  /** Token count per history message; messages are never mutated, so each is counted once. */
  private messageTokens = new WeakMap<ModelMessage, number>();
  private systemPromptTokens = { text: '', tokens: 0 };
  /** Resolved model ID for capability lookups. */
  private modelId: string;
  /** Resolved provider ID for capability lookups. */
  private providerId: string;
  /** Cheaper model used for compaction/summarization. Falls back to this.model. */
  private compactionModel: LanguageModel;
  /** Rolling-window conversation management for incremental compaction. */
  private window: ConversationWindow = new ConversationWindow();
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
    this.providerId = providerKey((model as any).provider ?? 'unknown');
    this.compactionModel = options.compactionModel ?? model;
    this.hookRunner = options.hookRunner;
    this.todoStore = options.todoStore;
    this.streaming = options.streaming ?? false;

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
  }

  public wasLastTurnInterrupted(): boolean {
    return this.lastTurnInterrupted;
  }

  /** Cancels the running turn: the in-flight LLM request and any tool honouring the signal. */
  abort(): void {
    this.turnAbort?.abort();
  }

  /** Text typed while a turn runs; handed to the model before its next step. */
  enqueue(text: string): void {
    this.queuedInput.push(text);
  }

  /** Runs one user turn and returns the final answer (headless mode, subagents). */
  async chat(userInput: string): Promise<string> {
    const turn = this.runTurn(userInput);
    let next = await turn.next();
    while (!next.done) next = await turn.next();
    if (next.value || this.lastTurnInterrupted) return next.value;
    return "I'm not sure how to respond to that.";
  }

  /** Runs one user turn, yielding the model's text as it is produced. */
  async *streamChat(userInput: string): AsyncIterable<string> {
    yield* this.runTurn(userInput);
  }

  /**
   * The agent loop: one model step at a time until the model stops calling tools.
   * Between steps it saves the step, keeps the context in budget, hands over text the
   * user typed meanwhile, and stops on cancel, a repeating loop or the step cap.
   * Returns the final answer, or the text produced so far when stopped early.
   */
  private async *runTurn(userInput: string): AsyncGenerator<string, string> {
    this.turnAbort = new AbortController();
    const abortSignal = this.turnAbort.signal;
    const turn = ++this.turnCount;
    this.lastTurnInterrupted = false;
    this.queuedInput = [];
    const usageAtStart = this.getTokenUsagePct();
    logger.info(
      `[Turn ${turn}] User input (${userInput.length} chars, history: ${this.messages.length} msgs, ctx: ${(usageAtStart * 100).toFixed(1)}%): ${userInput.slice(0, 200)}${userInput.length > 200 ? '…' : ''}`,
    );
    this.addMessages([{ role: 'user', content: userInput }]);
    if (turn === 1) this.autoTitle(userInput);
    this.onTurnStart?.(turn, this.profile?.name, Math.round(usageAtStart * 100));
    await this.compactIfNeeded(turn);

    // I4: Filter tool schemas based on agent profile context
    const tools = filterToolSchemas(this.tools, { planMode: this.profile?.name === 'plan' });
    const steps = makeStepHandler(turn, this.profile?.name, this.onStepProgress, this.maxSteps);
    let finalText = '';
    let allText = '';

    for (let first = true; ; first = false) {
      if (this.queuedInput.length > 0) {
        this.addMessages([{ role: 'user', content: this.queuedInput.splice(0).join('\n\n') }]);
        if (allText) yield '\n\n';
      }
      if (!first) await this.compactIfNeeded(turn);

      const step = yield* this.runStep(turn, tools, steps, abortSignal);
      this.addMessages(step.responseMessages);
      if (step.inputTokens !== undefined && step.outputTokens !== undefined) {
        this.onTokens?.(step.inputTokens, step.outputTokens);
      }
      // Surface API errors only after the step's messages (its tools already ran) are saved.
      if (step.error !== undefined) throw step.error;
      if (step.text) {
        finalText = step.text;
        allText += step.text;
      }

      if (abortSignal.aborted) {
        logger.info(`[Turn ${turn}] Interrupted by user`);
        this.lastTurnInterrupted = true;
        this.queuedInput = [];
        return allText;
      }
      // Continue while the step ran tools, as the AI SDK's own loop does: finishReason alone
      // is unreliable (Ollama reports 'stop' for steps that called tools).
      const ranTools = step.responseMessages.some((m) => m.role === 'tool');
      const stepCount = steps.getStepCount();
      const loopDetected = steps.getLoopDetected();
      if (
        step.finishReason === 'length' ||
        loopDetected ||
        (ranTools && stepCount >= this.maxSteps)
      ) {
        logger.warn(
          `[Turn ${turn}] Stopped — finishReason: ${step.finishReason}, steps: ${stepCount}/${this.maxSteps}, loopDetected: ${loopDetected}`,
        );
        this.lastTurnInterrupted = true;
        this.onMaxStepsReached?.({
          stepCount,
          maxSteps: this.maxSteps,
          loopDetected,
          finishReason: step.finishReason,
          stepLog: steps.getStepLog(),
        });
        const reason = loopDetected
          ? 'the same tool calls kept returning the same result'
          : step.finishReason === 'length'
            ? 'the output limit was reached'
            : 'the step limit was reached';
        // A subagent's parent gets this as the result, so say why rather than nothing.
        return allText || `(Stopped after ${stepCount} steps: ${reason}.)`;
      }
      // Keep going while the model is calling tools, or the user added something meanwhile.
      if (!ranTools && this.queuedInput.length === 0) break;
    }

    logger.info(
      `[Turn ${turn}] Done — steps: ${steps.getStepCount()}, responseLen: ${finalText.length} chars, ctx: ${(this.getTokenUsagePct() * 100).toFixed(1)}%`,
    );
    if (finalText) {
      logger.info(
        `[Turn ${turn}] Assistant: ${finalText.slice(0, 300)}${finalText.length > 300 ? '…' : ''}`,
      );
      this.nudgeIfTodosRemain(finalText);
    }
    return finalText;
  }

  /** One model request plus the tools it calls; yields text as it arrives. */
  private async *runStep(
    turn: number,
    tools: ToolSet,
    steps: StepHandler,
    abortSignal: AbortSignal,
  ): AsyncGenerator<string, GenerateResult> {
    for (let attempt = 0; ; attempt++) {
      // The history goes out as stored: no per-request pruning or format round-trip, which
      // dropped reasoning parts and provider metadata and changed the cached prefix.
      const messages = [...this.messages];
      this.attachBufferedImages(turn, messages);
      logger.debug(`[Turn ${turn}] Sending ${messages.length} msgs to LLM`);
      const input = {
        model: this.model,
        system: this.systemPrompt,
        messages,
        tools,
        turn,
        agentRole: this.profile?.name,
        onReasoning: this.onReasoning,
        hooks: this.llmHooks,
        stepHandler: steps,
        abortSignal,
      };
      try {
        if (!this.streaming) {
          const result = await LLMStream.generate(input);
          if (result.text) yield result.text;
          return result;
        }
        let meta: StreamMeta | undefined;
        let text = '';
        for await (const chunk of LLMStream.stream({ ...input, onComplete: (m) => (meta = m) })) {
          text += chunk;
          yield chunk;
        }
        return { ...meta!, text };
      } catch (error) {
        // The pre-call guard throws before anything is sent, so the step can be retried:
        // summarize, then once more keeping fewer recent message groups verbatim.
        if (error instanceof ContextOverflowError && attempt < 2) {
          logger.warn(`[Turn ${turn}] ContextOverflow — compacting and retrying the step`);
          await this.compact(undefined, attempt === 0 ? 10 : 2);
          continue;
        }
        if (!abortSignal.aborted) throw error;
        return {
          text: '',
          responseMessages: [],
          finishReason: 'abort',
          loopDetected: false,
          interrupted: true,
          stepCount: steps.getStepCount(),
        };
      }
    }
  }

  /** Summarizes older history once context use reaches COMPACTION_AUTO_PCT. */
  private async compactIfNeeded(turn: number): Promise<void> {
    const usage = this.getTokenUsagePct();
    if (usage < COMPACTION_AUTO_PCT) return;
    logger.info(`[Turn ${turn}] Token usage ${(usage * 100).toFixed(0)}% — compacting`);
    this.onFeedback?.({
      type: 'compaction-triggered',
      stage: 3,
      contextPct: Math.round(usage * 100),
      timestamp: Date.now(),
    });
    await this.compact();
  }

  /**
   * Phase 6: buffered screenshots / @image mentions are sent once, as a user message with
   * image parts appended to this request; history keeps only the text, so later requests
   * don't resend the images.
   */
  private attachBufferedImages(turn: number, messages: ModelMessage[]): void {
    if (this.imageBuffer.length === 0 || !supportsVision(this.modelId, this.providerId)) return;
    // splice, not reassignment: tools hold a reference to this array
    const images = this.imageBuffer.splice(0);
    const text = `[Screenshots attached]\n${images.map((i) => i.description).join('\n')}`;
    messages.push({
      role: 'user',
      content: [
        { type: 'text', text },
        ...images.map((i) => ({
          type: 'image',
          image: Buffer.from(i.base64, 'base64'),
          mimeType: i.mimeType,
        })),
      ] as any,
    });
    this.messages.push({ role: 'user', content: text });
    logger.info(`[Turn ${turn}] Injected ${images.length} image(s) into LLM context`);
  }

  /** G14: the model sounds done but todos remain — remind it at the start of the next turn. */
  private nudgeIfTodosRemain(text: string): void {
    const pending = this.todoStore?.list().filter((i) => !i.done) ?? [];
    if (pending.length === 0 || !this.looksLikeCompletion(text)) return;
    const summary = pending.map((i) => `[${i.id}] ${i.text}`).join(', ');
    this.messages.push({
      role: 'user',
      content: `[SYSTEM REMINDER] You have ${pending.length} incomplete todo item(s): ${summary}. Finish all outstanding work before reporting done.`,
    });
  }

  /** Appends to history and to the session transcript. */
  private addMessages(messages: ModelMessage[]): void {
    if (messages.length === 0) return;
    this.messages.push(...messages);
    this.persistResponseMessages(messages);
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

    const result = await LLMStream.generateObject<T>({
      model: this.model,
      system: this.systemPrompt,
      messages: [...this.messages, { role: 'user', content: userInput }],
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
    // Called before every step and on every UI render, so counts are cached per message
    // instead of re-tokenizing the whole history (that took ~240 ms at ~500 KB).
    const caps = getModelCapabilities(this.modelId, this.providerId);
    if (this.systemPromptTokens.text !== this.systemPrompt) {
      this.systemPromptTokens = {
        text: this.systemPrompt,
        tokens: this.tokenManager.countMessagesTokens([{ role: 'system', content: this.systemPrompt }]),
      };
    }
    let tokens = this.systemPromptTokens.tokens;
    for (const message of this.messages) {
      let count = this.messageTokens.get(message);
      if (count === undefined) {
        // -2: countMessagesTokens adds a once-per-conversation overhead
        count = this.tokenManager.countMessagesTokens(this.coreToLegacyMessages([message])) - 2;
        this.messageTokens.set(message, count);
      }
      tokens += count;
    }
    return tokens / caps.contextWindow;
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
  async compact(focus?: string, recentWindowSize = 10): Promise<string> {
    if (this.messages.length === 0) return '';

    const tokensBeforeCompact = this.getTokenUsagePct();
    logger.info(
      `Compacting conversation history — ${this.messages.length} msgs, ctx: ${(tokensBeforeCompact * 100).toFixed(1)}%${focus ? `, focus: "${focus}"` : ''}`,
    );

    // Use incremental rolling-window summarization
    const summary = await this.window.summarizeOldTurns(
      this.messages,
      { recentWindowSize, summaryBudgetTokens: 2000 },
      this.compactionModel,
      focus,
    );

    if (!summary) {
      logger.info('Compaction skipped — all messages fit within recent window');
      return '';
    }

    // Replace full history with window-managed messages (summary + recent)
    this.messages = this.window.toMessages(this.messages, { recentWindowSize });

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
    this.onFeedback?.({
      type: 'compaction-complete',
      beforePct: Math.round(tokensBeforeCompact * 100),
      afterPct: Math.round(tokensAfterCompact * 100),
      timestamp: Date.now(),
    });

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
   * Convert AI SDK ModelMessage[] to Pistachio legacy Message[].
   * Used for: token counting, session export, getMessages().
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
   * Used for: session resume (loadHistory).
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
}
