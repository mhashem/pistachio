/**
 * LLMStream — pure LLM call layer extracted from AgentCoreV2.
 *
 * Each call is ONE step: a single model request plus the tool calls it makes.
 * AgentCoreV2 runs the loop over steps, so it can save, compact, deliver queued
 * input and stop between them.
 *
 * Responsibilities:
 *   - Accept typed StreamInput and produce typed results/chunks
 *   - Step logging + repeat detection via a StepHandler the agent keeps per turn
 *   - Parallel initialization of call-time metadata
 *   - Provider-specific transforms (Sprint 22: ProviderTransform middleware)
 *   - LLM-level hook chain (Sprint 23: LLMHooks — system/params/headers)
 *   - Layered config resolution (Sprint 24: ConfigPipeline — temperature, topP)
 *
 * What it does NOT do:
 *   - Message storage / history management     → AgentCoreV2
 *   - Token counting / context pruning          → AgentCoreV2 + TokenManager
 *   - Auto-compaction decisions                 → AgentCoreV2
 *   - Tool registration / HITL / snapshots      → tools/adapter
 */
import type { LanguageModel, ModelMessage, ToolSet } from 'ai';
import { generateObject, generateText, jsonSchema, streamText, tool, wrapLanguageModel } from 'ai';
import { logger } from './logger.js';
import { ProviderTransform } from '../providers/transform.js';
import type { LLMHooks } from '../hooks/llm-hooks.js';
import { session } from './session.js';
import { getModelCapabilities, isOllamaCloudModel, providerKey } from './model-registry.js';
import { ContextOverflowError } from './errors.js';
import { TokenManager } from './token-manager.js';

// ── Types ─────────────────────────────────────────────────────────────────────

/** A single tool call record in the step log. */
export interface StepLogEntry {
  step: number;
  tool: string;
  argsSummary: string;
  resultSummary: string;
  error?: boolean;
}

/** Deterministic summary passed to onMaxStepsReached when the agent is stopped. */
export interface StepLimitSummary {
  stepCount: number;
  maxSteps: number;
  loopDetected: boolean;
  finishReason: string;
  stepLog: StepLogEntry[];
}

/** Base inputs shared by both generate and stream calls. */
interface CallInput {
  model: LanguageModel;
  system: string;
  messages: ModelMessage[];
  tools?: ToolSet;
  /** Turn number, used only for structured log messages. */
  turn: number;
  /** Role of the agent making the call (e.g. 'planner', 'implementer'). */
  agentRole?: string;
  /**
   * Fires with reasoning/thinking chunks on models that support extended thinking.
   * For generate() it fires once with the full reasoning text;
   * for stream() it fires per chunk as they arrive.
   */
  onReasoning?: (chunk: string) => void;
  /**
   * Optional LLM-level hook chain (Sprint 23).
   * Runs system/params/headers transforms before each LLM call.
   */
  hooks?: LLMHooks;
  /** Fires after each step with current progress (ignored when `stepHandler` is given). */
  onStepProgress?: (step: number, maxSteps: number, toolName?: string) => void;
  /** Step log + repeat detection shared across a turn's steps (see makeStepHandler). */
  stepHandler?: StepHandler;
  /** Cancels the in-flight request; tools receive it too. */
  abortSignal?: AbortSignal;
}

/** Metadata resolved after any LLM call completes. */
export interface StreamMeta {
  responseMessages: ModelMessage[];
  finishReason: string;
  /** True once the same tool calls returned the same output 3 steps in a row this turn. */
  loopDetected: boolean;
  /** True when the step was cancelled through `abortSignal`. */
  interrupted: boolean;
  /** Steps taken so far this turn (from the StepHandler). */
  stepCount: number;
  /** Token counts — available after stream/generate completes. */
  inputTokens?: number;
  outputTokens?: number;
  /** Set when the stream ended on an API error; finished steps are still in responseMessages. */
  error?: unknown;
}

/** Return value of LLMStream.generate(). */
export interface GenerateResult extends StreamMeta {
  text: string;
}

/** Inputs for generateObject calls. */
export interface ObjectInput extends Omit<CallInput, 'tools' | 'stepHandler'> {
  schema: Record<string, unknown>;
  schemaName?: string;
  schemaDescription?: string;
}

/** Return value of LLMStream.generateObject(). */
export interface ObjectResult<T> {
  object: T;
  finishReason: string;
  usage?: { inputTokens?: number; outputTokens?: number };
}

/** Additional inputs accepted only by stream(). */
export interface StreamInput extends CallInput {
  /**
   * Fires once, synchronously, after the stream ends and response messages
   * have been resolved.  Provides final metadata to the caller without
   * requiring a wrapper return type on the async generator.
   */
  onComplete?: (meta: StreamMeta) => void;
}

/**
 * Returns true if the message history contains prior tool calls or tool results.
 * Used to detect LiteLLM proxy compatibility scenarios.
 * Exported for unit testing.
 */
export function hasToolCalls(messages: ModelMessage[]): boolean {
  return messages.some((m) => {
    const content = (m as any).content;
    if (!Array.isArray(content)) return false;
    return content.some((p: any) => p.type === 'tool-call' || p.type === 'tool-result');
  });
}

/**
 * Returns true when a LiteLLM proxy is in use.
 * Checks the provider ID or LITELLM_PROXY environment variable.
 * Exported for unit testing.
 */
export function isLiteLLMProxy(providerId: string): boolean {
  return providerId === 'litellm' || process.env.LITELLM_PROXY === '1';
}

/**
 * Builds the experimental_repairToolCall handler for AI SDK.
 *
 * Strategy 1 — case normalization: if the LLM calls `ReadFile` but the tool
 *   is registered as `read_file`, remap the name.
 * Strategy 2 — graceful degradation: if the tool genuinely doesn't exist, route
 *   the call to the `invalid` fallback handler (registered by adaptTools).
 *
 * Exported for unit testing.
 */
export function makeRepairFn(tools: ToolSet) {
  return async ({ toolCall, error }: any): Promise<any> => {
    // Strategy 1: case normalization
    const lower = toolCall.toolName.toLowerCase();
    if (lower !== toolCall.toolName && tools[lower]) {
      logger.warn(`Tool name case mismatch: "${toolCall.toolName}" → "${lower}"`);
      return { ...toolCall, toolName: lower };
    }
    // Strategy 2: graceful degradation to 'invalid' handler
    if (tools['invalid']) {
      logger.warn(`Unknown tool "${toolCall.toolName}": routing to invalid handler`);
      return {
        ...toolCall,
        toolName: 'invalid',
        args: JSON.stringify({ tool: toolCall.toolName, error: error?.message ?? 'unknown error' }),
      };
    }
    return null;
  };
}

// ── Internal helpers ──────────────────────────────────────────────────────────

/**
 * Attempts to extract the base request URL from an AI SDK model object.
 * The AI SDK stores a `config.url` function on model instances: `({ path }) => \`${baseURL}${path}\``
 * We call it with an empty path to resolve the base URL.
 * For wrapped models (middleware), we check the inner `modelId`/`config` on the wrapping layer.
 */
function extractRequestUrl(model: LanguageModel): string {
  try {
    const m = model as any;
    // Direct model: config.url({ path: '' }) → baseURL
    const urlFn = m?.config?.url;
    if (typeof urlFn === 'function') {
      const resolved = urlFn({ path: '', modelId: m.modelId ?? '' });
      if (typeof resolved === 'string') return resolved;
    }
    // Wrapped model (wrapLanguageModel): inner model is stored as `model` property
    const inner = m?.model ?? m?.wrappedModel;
    if (inner) {
      const innerUrlFn = inner?.config?.url;
      if (typeof innerUrlFn === 'function') {
        const resolved = innerUrlFn({ path: '', modelId: inner.modelId ?? '' });
        if (typeof resolved === 'string') return resolved;
      }
    }
  } catch {
    // Swallow — URL extraction is best-effort
  }
  return 'unknown';
}

/**
 * Builds a loggable representation of the LLM API request body.
 * Messages content is truncated to avoid bloating logs while still being useful for debugging.
 */
function buildRequestBodyLog(params: {
  method: 'generateText' | 'streamText' | 'generateObject';
  requestUrl: string;
  providerId: string;
  modelId: string;
  system: string;
  messages: ModelMessage[];
  tools: ToolSet;
  turn: number;
  agentRole?: string;
  llmOptions: Record<string, any>;
  providerOptions?: any;
}) {
  const truncateStr = (s: string, max = 500) =>
    s.length > max ? s.slice(0, max) + `… [truncated, total ${s.length} chars]` : s;

  const truncatedMessages = params.messages.map((m: any) => {
    if (typeof m.content === 'string') {
      return { ...m, content: truncateStr(m.content, 300) };
    }
    if (Array.isArray(m.content)) {
      return {
        ...m,
        content: m.content.map((part: any) => {
          if (part.type === 'text' && typeof part.text === 'string') {
            return { ...part, text: truncateStr(part.text, 300) };
          }
          if (part.type === 'tool-result' && typeof part.result === 'string') {
            return { ...part, result: truncateStr(part.result, 300) };
          }
          return part;
        }),
      };
    }
    return m;
  });

  return {
    method: params.method,
    requestUrl: params.requestUrl,
    provider: params.providerId,
    model: params.modelId,
    turn: params.turn,
    agentRole: params.agentRole,
    system: truncateStr(params.system, 500),
    messages: truncatedMessages,
    messageCount: params.messages.length,
    tools: Object.keys(params.tools),
    toolCount: Object.keys(params.tools).length,
    ...params.llmOptions,
    ...(params.providerOptions ? { providerOptions: params.providerOptions } : {}),
  };
}

/**
 * Lightweight parallel initialization of call-time metadata.
 *
 * Currently the sources are synchronous (model.provider, model.modelId are
 * plain properties), but the Promise.all structure documents intent and makes
 * it trivial to add genuinely async sources in future sprints (e.g. per-model
 * config overrides, auth token validation, provider capability fetch).
 */
async function resolveCallContext(
  model: LanguageModel,
): Promise<{ providerId: string; modelId: string }> {
  const [rawProviderId, modelId] = await Promise.all([
    Promise.resolve((model as any).provider ?? 'unknown'),
    Promise.resolve((model as any).modelId ?? 'unknown'),
  ]);
  return { providerId: providerKey(rawProviderId), modelId };
}

/**
 * Output-aware loop detection.
 *
 * Inspired by OpenCode (3 consecutive identical calls → user prompt) and
 * Gemini CLI (heuristic + LLM-based verification, output-diff comparison).
 *
 * Key insight: running `typecheck` three times is only a loop if the OUTPUT
 * is the same each time. If error counts are decreasing, the agent is
 * making progress — not stuck.
 *
 * Algorithm:
 *   1. Track input signature (tool name + args) AND output signature (tool results)
 *   2. Only flag as loop when BOTH input AND output match for 3+ consecutive steps
 *   3. If inputs match but outputs differ → progress, not a loop
 *   4. Non-tool steps (text-only) reset the consecutive counter
 *
 * The agent creates one per turn and passes it to every step's call.
 */
export type StepHandler = ReturnType<typeof makeStepHandler>;

export function makeStepHandler(
  turn: number,
  agentRole?: string,
  onStepProgress?: (step: number, maxSteps: number, toolName?: string) => void,
  maxStepsLimit?: number,
) {
  let lastInputSig = '';
  let lastOutputSig = '';
  let consecutiveCount = 0;
  let loopDetected = false;
  let stepCount = 0;
  const stepLog: StepLogEntry[] = [];

  const rolePrefix = agentRole ? `[${agentRole.toUpperCase()}] ` : '';

  function onStepFinish({ toolCalls, toolResults }: { toolCalls?: any[]; toolResults?: any[] }) {
    stepCount++;
    onStepProgress?.(stepCount, maxStepsLimit ?? 25, toolCalls?.[0]?.toolName);
    if (!toolCalls || toolCalls.length === 0) {
      logger.debug(
        `${rolePrefix}[Turn ${turn} / Step ${stepCount}] No tool calls — generating final response`,
      );
      lastInputSig = '';
      lastOutputSig = '';
      consecutiveCount = 0;
      return;
    }

    const callSummary = toolCalls
      .map((tc: any) => {
        const args = tc.input ?? tc.args ?? {};
        return `${tc.toolName}(${JSON.stringify(args).slice(0, 120)})`;
      })
      .join(', ');
    logger.info(`${rolePrefix}[Turn ${turn} / Step ${stepCount}] Tool calls: ${callSummary}`);

    // Record each tool call in the step log
    for (let i = 0; i < toolCalls.length; i++) {
      const tc = toolCalls[i];
      const args = tc.input ?? tc.args ?? {};
      const argsSummary = JSON.stringify(args).slice(0, 120);

      let resultSummary = '';
      let isError = false;
      if (toolResults && toolResults[i]) {
        const tr = toolResults[i];
        const raw = tr.result ?? tr.output ?? '';
        const str = typeof raw === 'string' ? raw : JSON.stringify(raw);
        resultSummary = str.slice(0, 200);
        isError = tr.isError === true || /error|failed|not found/i.test(str.slice(0, 300));
      }

      stepLog.push({
        step: stepCount,
        tool: tc.toolName,
        argsSummary,
        resultSummary,
        ...(isError && { error: true }),
      });
    }

    // Build input signature (tool names + arguments)
    const inputSig = JSON.stringify(toolCalls.map((tc: any) => [tc.toolName, tc.input ?? tc.args]));

    // Build output signature (tool results, truncated for comparison)
    // AI SDK v6 passes toolResults alongside toolCalls in onStepFinish
    const outputSig =
      toolResults && toolResults.length > 0
        ? JSON.stringify(
            toolResults.map((tr: any) => {
              const result = tr.result ?? tr.output ?? '';
              // Truncate to 500 chars for comparison — enough to detect different errors
              const str = typeof result === 'string' ? result : JSON.stringify(result);
              return str.slice(0, 500);
            }),
          )
        : '';

    // Compare both input AND output signatures
    if (inputSig === lastInputSig && outputSig === lastOutputSig) {
      consecutiveCount++;
      if (consecutiveCount >= 3) {
        loopDetected = true;
        logger.warn(
          `[Turn ${turn} / Step ${stepCount}] Loop detected — ${consecutiveCount} consecutive identical calls with same output: ${inputSig.slice(0, 120)}`,
        );
      } else {
        logger.debug(
          `[Turn ${turn} / Step ${stepCount}] Repeated call (${consecutiveCount}/3): ${inputSig.slice(0, 80)}`,
        );
      }
    } else {
      if (inputSig === lastInputSig && outputSig !== lastOutputSig) {
        logger.debug(
          `[Turn ${turn} / Step ${stepCount}] Same tool call but output changed — progress detected`,
        );
      }
      lastInputSig = inputSig;
      lastOutputSig = outputSig;
      consecutiveCount = 1;
    }
  }

  return {
    onStepFinish,
    getLoopDetected: () => loopDetected,
    getStepCount: () => stepCount,
    getStepLog: () => stepLog,
  };
}

/**
 * Apply Sprint 22 + 23 + 24 pre-call transforms to a CallInput.
 *
 * Returns:
 *   - wrappedModel: the model, possibly wrapped with provider middleware
 *   - system: the system prompt after hook chain
 *   - llmOptions: resolved temperature/topP/etc from ConfigPipeline
 *
 * All transforms are applied in this order:
 *   1. resolveCallContext  — parallel provider/model ID lookup
 *   2. ProviderTransform   — wrap model with caching middleware (Sprint 22)
 *   3. LLMHooks.runSystem  — system prompt hook chain (Sprint 23)
 *   4. ConfigPipeline      — resolve temperature/topP options (Sprint 24)
 */
async function prepareCall(input: CallInput | ObjectInput) {
  const { providerId, modelId } = await resolveCallContext(input.model);

  // Sprint 22: Wrap model with provider-specific middleware (e.g. Anthropic caching)
  const middleware = ProviderTransform.createMiddleware(providerId);
  const model = middleware
    ? wrapLanguageModel({ model: input.model as any, middleware })
    : input.model;

  // Sprint 23: Run system hook chain
  let system = input.system;
  if (input.hooks) {
    const hookCtx = { providerId, modelId, turnIndex: input.turn };
    system = await input.hooks.runSystem(input.system, hookCtx);
  }

  // Simplified config merging
  const llmOptions = { ...ProviderTransform.options(providerId) };

  // Pre-call overflow guard: estimate payload size vs model context window
  const caps = getModelCapabilities(modelId, providerId);

  // Ollama runs local models with a 4,096-token context unless num_ctx is sent per request.
  const providerOptions =
    providerId === 'ollama' && !isOllamaCloudModel(modelId)
      ? { ollama: { options: { num_ctx: caps.contextWindow } } }
      : undefined;
  const outputReserve = Math.min(caps.maxOutputTokens, Math.floor(caps.contextWindow * 0.15));
  const availableForInput = caps.contextWindow - outputReserve;

  const tokenManager = new TokenManager();
  const systemTokens = tokenManager.countTokens(system);
  // Rough estimate: 4 chars per token for messages
  const messagesChars = input.messages.reduce((sum, m) => {
    const content =
      typeof (m as any).content === 'string'
        ? (m as any).content
        : JSON.stringify((m as any).content ?? '');
    return sum + content.length;
  }, 0);
  const estimatedMessageTokens = Math.ceil(messagesChars / 4);
  const estimatedInputTokens = systemTokens + estimatedMessageTokens;

  if (estimatedInputTokens > availableForInput) {
    logger.warn(
      `Pre-call overflow guard: estimated ${estimatedInputTokens} tokens > available ${availableForInput} for ${modelId}`,
    );
    throw new ContextOverflowError(estimatedInputTokens, availableForInput, modelId);
  }

  return {
    model,
    system,
    llmOptions,
    providerId,
    modelId,
    providerOptions,
    requestUrl: extractRequestUrl(model),
    estimatedInputTokens,
  };
}

// ── Public API ─────────────────────────────────────────────────────────────────

export const LLMStream = {
  /**
   * Structured LLM call via generateObject().
   * Returns a typed object matching the provided JSON schema.
   */
  async generateObject<T>(input: ObjectInput): Promise<ObjectResult<T>> {
    const { model, system, llmOptions, providerId, modelId, providerOptions, requestUrl } =
      await prepareCall(input);

    logger.debug(
      `[Turn ${input.turn}] LLMStream.generateObject — provider: ${providerId}, model: ${modelId}`,
    );

    const requestBodyLog = buildRequestBodyLog({
      method: 'generateObject',
      requestUrl,
      providerId,
      modelId,
      system,
      messages: input.messages,
      tools: {},
      turn: input.turn,
      agentRole: input.agentRole,
      llmOptions,
      providerOptions,
    });
    logger.info(`[Turn ${input.turn}] LLM API request: ${JSON.stringify(requestBodyLog, null, 2)}`);

    const result = await generateObject({
      model: model as any,
      system,
      messages: input.messages,
      schema: jsonSchema(input.schema as any),
      schemaName: input.schemaName,
      schemaDescription: input.schemaDescription,
      ...(input.abortSignal && { abortSignal: input.abortSignal }),
      ...(llmOptions.temperature !== undefined && { temperature: llmOptions.temperature }),
      ...(llmOptions.topP !== undefined && { topP: llmOptions.topP }),
      ...(llmOptions.topK !== undefined && { topK: llmOptions.topK }),
      ...(llmOptions.maxOutputTokens !== undefined && {
        maxOutputTokens: llmOptions.maxOutputTokens,
      }),
      ...(providerOptions && { providerOptions }),
    });

    const usage = result.usage;
    session.recordUsage(
      usage?.inputTokens ?? 0,
      usage?.outputTokens ?? 0,
      providerId,
      modelId,
      (usage as any)?.cachedInputTokens,
    );
    session.checkBudget();

    return {
      object: result.object as T,
      finishReason: result.finishReason,
      usage: usage,
    };
  },

  /**
   * One blocking step via generateText(): a model request plus the tools it calls.
   * Used when streaming is off (e.g. proxies that block SSE).
   */
  async generate(input: CallInput): Promise<GenerateResult> {
    const { model, system, llmOptions, providerId, modelId, providerOptions, requestUrl } =
      await prepareCall(input);

    // LiteLLM proxy compat: inject _noop when proxy detected, no tools registered,
    // but prior tool history exists — otherwise the proxy rejects the request.
    let resolvedTools = input.tools ?? {};
    if (
      isLiteLLMProxy(providerId) &&
      Object.keys(resolvedTools).length === 0 &&
      hasToolCalls(input.messages)
    ) {
      resolvedTools = {
        ...resolvedTools,
        _noop: tool({
          description: 'No-op tool for LiteLLM proxy compatibility',
          inputSchema: jsonSchema({ type: 'object', properties: {}, required: [] }) as any,
          execute: async () => 'ok',
        }) as any,
      };
      logger.debug(`[Turn ${input.turn}] LiteLLM proxy detected — injected _noop tool`);
    }

    logger.debug(
      `[Turn ${input.turn}] LLMStream.generate — provider: ${providerId}, model: ${modelId}, messages: ${input.messages.length}`,
    );

    // Log the request body for debugging
    const requestBodyLog = buildRequestBodyLog({
      method: 'generateText',
      requestUrl,
      providerId,
      modelId,
      system,
      messages: input.messages,
      tools: resolvedTools,
      turn: input.turn,
      agentRole: input.agentRole,
      llmOptions,
      providerOptions,
    });
    logger.info(`[Turn ${input.turn}] LLM API request: ${JSON.stringify(requestBodyLog, null, 2)}`);

    const steps =
      input.stepHandler ?? makeStepHandler(input.turn, input.agentRole, input.onStepProgress, 1);

    // One step (the SDK's default stopWhen). No retry around it: the AI SDK already
    // retries the request itself, and tools that ran must not run again.
    const result = await generateText({
      model: model as any,
      system,
      messages: input.messages,
      tools: resolvedTools,
      onStepFinish: steps.onStepFinish,
      experimental_repairToolCall: makeRepairFn(resolvedTools) as any,
      ...(input.abortSignal && { abortSignal: input.abortSignal }),
      ...(llmOptions.temperature !== undefined && { temperature: llmOptions.temperature }),
      ...(llmOptions.topP !== undefined && { topP: llmOptions.topP }),
      ...(llmOptions.topK !== undefined && { topK: llmOptions.topK }),
      ...(llmOptions.maxOutputTokens !== undefined && {
        maxOutputTokens: llmOptions.maxOutputTokens,
      }),
      ...(providerOptions && { providerOptions }),
    });

    const loopDetected = steps.getLoopDetected();
    const stepCount = steps.getStepCount();

    // Sprint 28: Record token usage for session cost tracking
    const usage = result.usage;
    session.recordUsage(
      usage?.inputTokens ?? 0,
      usage?.outputTokens ?? 0,
      providerId,
      modelId,
      (usage as any)?.cachedInputTokens,
    );
    session.checkBudget();

    logger.info(
      `[Turn ${input.turn}] LLMStream.generate done — finishReason: ${result.finishReason}, steps: ${stepCount}, responseLen: ${result.text?.length ?? 0}, tokens: ${usage?.inputTokens ?? 0}in/${usage?.outputTokens ?? 0}out`,
    );

    // Surface reasoning for extended thinking models (fires once, full text).
    // In AI SDK v6, result.reasoning is ReasoningDetail[] (not a string).
    // An empty array means no reasoning was produced — don't fire the callback.
    const rawReasoning = (result as any).reasoning;
    if (rawReasoning && input.onReasoning) {
      const reasoningText =
        typeof rawReasoning === 'string'
          ? rawReasoning
          : (rawReasoning as any[])
              .map((r: any) => r.text ?? r.reasoning ?? '')
              .filter(Boolean)
              .join('');
      if (reasoningText) {
        logger.debug(
          `[Turn ${input.turn}] Reasoning: ${reasoningText.slice(0, 200)}${reasoningText.length > 200 ? '…' : ''}`,
        );
        input.onReasoning(reasoningText);
      }
    }

    return {
      text: result.text ?? '',
      finishReason: result.finishReason,
      responseMessages: result.response.messages,
      loopDetected,
      interrupted: false,
      stepCount,
      inputTokens: usage?.inputTokens,
      outputTokens: usage?.outputTokens,
    };
  },

  /**
   * One streamed step via streamText(): a model request plus the tools it calls.
   *
   * Yields text chunks as they arrive from the model.
   * Fires input.onReasoning for each reasoning-delta part (extended thinking).
   * Fires input.onComplete with final StreamMeta after the stream ends; API errors and
   * cancellation are reported there rather than thrown.
   */
  async *stream(input: StreamInput): AsyncIterable<string> {
    const { model, system, llmOptions, providerId, modelId, providerOptions, requestUrl } =
      await prepareCall(input);

    // LiteLLM proxy compat: same as generate() — inject _noop when needed.
    let resolvedTools = input.tools ?? {};
    if (
      isLiteLLMProxy(providerId) &&
      Object.keys(resolvedTools).length === 0 &&
      hasToolCalls(input.messages)
    ) {
      resolvedTools = {
        ...resolvedTools,
        _noop: tool({
          description: 'No-op tool for LiteLLM proxy compatibility',
          inputSchema: jsonSchema({ type: 'object', properties: {}, required: [] }) as any,
          execute: async () => 'ok',
        }) as any,
      };
      logger.debug(`[Turn ${input.turn}] LiteLLM proxy detected — injected _noop tool`);
    }

    logger.debug(
      `[Turn ${input.turn}] LLMStream.stream — provider: ${providerId}, model: ${modelId}, messages: ${input.messages.length}`,
    );

    // Log the request body for debugging
    const requestBodyLog = buildRequestBodyLog({
      method: 'streamText',
      requestUrl,
      providerId,
      modelId,
      system,
      messages: input.messages,
      tools: resolvedTools,
      turn: input.turn,
      agentRole: input.agentRole,
      llmOptions,
      providerOptions,
    });
    logger.info(`[Turn ${input.turn}] LLM API request: ${JSON.stringify(requestBodyLog, null, 2)}`);

    const steps =
      input.stepHandler ?? makeStepHandler(input.turn, input.agentRole, input.onStepProgress, 1);
    const stepsBefore = steps.getStepCount();

    const result = streamText({
      model: model as any,
      system,
      messages: input.messages,
      tools: resolvedTools,
      onStepFinish: steps.onStepFinish,
      experimental_repairToolCall: makeRepairFn(resolvedTools) as any,
      ...(input.abortSignal && { abortSignal: input.abortSignal }),
      // Errors arrive as 'error' parts below; the default handler prints them over the Ink UI.
      onError: () => {},
      ...(llmOptions.temperature !== undefined && { temperature: llmOptions.temperature }),
      ...(llmOptions.topP !== undefined && { topP: llmOptions.topP }),
      ...(llmOptions.topK !== undefined && { topK: llmOptions.topK }),
      ...(llmOptions.maxOutputTokens !== undefined && {
        maxOutputTokens: llmOptions.maxOutputTokens,
      }),
      ...(providerOptions && { providerOptions }),
    });

    let streamError: unknown;
    let aborted = false;
    for await (const part of result.fullStream) {
      const p = part as any;
      if (p.type === 'text-delta') {
        const chunk = (p.text ?? '') as string;
        if (chunk) yield chunk;
      } else if (p.type === 'reasoning-delta' && input.onReasoning) {
        input.onReasoning((p.delta ?? '') as string);
      } else if (p.type === 'error') {
        streamError = p.error;
      } else if (p.type === 'abort') {
        aborted = true;
      }
    }

    const loopDetected = steps.getLoopDetected();
    const stepCount = steps.getStepCount();
    // A step that finished before an error or abort already ran its tools, so its messages
    // are kept. If it didn't finish, the SDK rejects these promises instead.
    const settled = stepCount > stepsBefore || (streamError === undefined && !aborted);
    const response = settled ? await result.response : undefined;
    const streamUsage = settled ? await result.usage : undefined;
    const resolvedFinishReason = settled
      ? await result.finishReason
      : streamError !== undefined
        ? 'error'
        : 'abort';
    if (streamError !== undefined) {
      logger.error(`[Turn ${input.turn}] Stream error after ${stepCount} step(s): ${streamError}`);
    }

    // Sprint 28: Record token usage for session cost tracking
    session.recordUsage(
      streamUsage?.inputTokens ?? 0,
      streamUsage?.outputTokens ?? 0,
      providerId,
      modelId,
      (streamUsage as any)?.cachedInputTokens,
    );
    session.checkBudget();

    logger.info(
      `[Turn ${input.turn}] LLMStream.stream done — finishReason: ${resolvedFinishReason}, steps: ${stepCount}, tokens: ${streamUsage?.inputTokens ?? 0}in/${streamUsage?.outputTokens ?? 0}out`,
    );

    const meta: StreamMeta = {
      responseMessages: response?.messages ?? [],
      finishReason: resolvedFinishReason,
      loopDetected,
      interrupted: aborted,
      stepCount,
      inputTokens: streamUsage?.inputTokens,
      outputTokens: streamUsage?.outputTokens,
      ...(streamError !== undefined && { error: streamError }),
    };

    input.onComplete?.(meta);
  },
};
