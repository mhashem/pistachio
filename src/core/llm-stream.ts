/**
 * LLMStream — pure LLM call layer extracted from AgentCoreV2.
 *
 * Responsibilities:
 *   - Accept typed StreamInput and produce typed results/chunks
 *   - Loop detection (repeated tool call signatures per turn)
 *   - Step counting and structured logging
 *   - Parallel initialization of call-time metadata
 *   - Provider-specific transforms (Sprint 22: ProviderTransform middleware)
 *   - LLM-level hook chain (Sprint 23: LLMHooks — system/params/headers)
 *   - Layered config resolution (Sprint 24: ConfigPipeline — temperature, topP)
 *
 * What it does NOT do:
 *   - Message storage / history management     → AgentCoreV2
 *   - Token counting / context pruning          → AgentCoreV2 + TokenManager
 *   - Auto-compaction decisions                 → AgentCoreV2
 *   - Tool registration / HITL / snapshots      → ai-sdk-adapter
 */
import type { LanguageModel, ModelMessage, ToolSet } from 'ai';
import {
  generateObject,
  generateText,
  jsonSchema,
  stepCountIs,
  streamText,
  tool,
  wrapLanguageModel,
} from 'ai';
import { logger } from './logger.js';
import { ProviderTransform } from '../providers/transform.js';
import type { LLMHooks } from '../hooks/llm-hooks.js';
import { ConfigPipeline } from './config-pipeline.js';
import { session } from './session.js';
import { createModel, formatGeminiError, parseGeminiError } from '../providers/ai-sdk/index.js';
import { getModelCapabilities } from './model-registry.js';
import { ContextOverflowError, categorizeError } from './errors.js';
import { TokenManager } from './token-manager.js';

import { CircuitBreaker } from './circuit-breaker.js';
import { config } from './config.js';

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
  maxSteps?: number;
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
  /** Fires when the agent exhausts maxSteps or a call-signature loop is detected. */
  onMaxStepsReached?: (summary: StepLimitSummary) => void;
  /**
   * Optional LLM-level hook chain (Sprint 23).
   * Runs system/params/headers transforms before each LLM call.
   */
  hooks?: LLMHooks;
  /** Fires after each step with current progress. */
  onStepProgress?: (step: number, maxSteps: number, toolName?: string) => void;
}

/** Metadata resolved after any LLM call completes. */
export interface StreamMeta {
  responseMessages: ModelMessage[];
  finishReason: string;
  /** True when the exact same set of tool calls was seen twice in a single turn. */
  loopDetected: boolean;
  /** True if the turn stopped due to step limit, token length, or loop. */
  interrupted: boolean;
  stepCount: number;
  /** Token counts — available after stream/generate completes. */
  inputTokens?: number;
  outputTokens?: number;
}

/** Return value of LLMStream.generate(). */
export interface GenerateResult extends StreamMeta {
  text: string;
}

/** Inputs for generateObject calls. */
export interface ObjectInput extends Omit<CallInput, 'tools' | 'maxSteps' | 'onMaxStepsReached'> {
  schema: Record<string, unknown>;
  schemaName?: string;
  schemaDescription?: string;
  /** Optional abort signal for cancellation. */
  abortSignal?: AbortSignal;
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

// ── Resilience helpers ────────────────────────────────────────────────────────

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

// T3-8: Per-provider circuit breaker map (replaces singleton)
const circuitBreakers = new Map<string, CircuitBreaker>();
const cbConfig = (config as any).get?.('circuitBreaker') ?? undefined;

/** Get or create a circuit breaker for a specific provider. */
function getOrCreateBreaker(providerId: string): CircuitBreaker {
  let cb = circuitBreakers.get(providerId);
  if (!cb) {
    cb = new CircuitBreaker(cbConfig);
    circuitBreakers.set(providerId, cb);
  }
  return cb;
}

/** Get a circuit breaker instance. If no providerId, returns first or creates default. */
export function getCircuitBreaker(providerId?: string): CircuitBreaker {
  if (providerId) return getOrCreateBreaker(providerId);
  // Backward compat: return first breaker or create a default
  const first = circuitBreakers.values().next();
  if (!first.done) return first.value;
  return getOrCreateBreaker('default');
}

/** Reset circuit breaker state. If no providerId, resets all. */
export function resetCircuitBreaker(providerId?: string): void {
  if (providerId) {
    circuitBreakers.get(providerId)?.reset();
  } else {
    for (const cb of circuitBreakers.values()) cb.reset();
  }
}

// ── Auto-fallback helpers ─────────────────────────────────────────────────────

/**
 * Parse a fallback model spec string into provider + model ID.
 * Format: "provider:model" (e.g. "openai:gpt-4o") or just "model" (inherits current provider).
 * Exported for unit testing.
 */
export function parseFallbackSpec(
  spec: string,
  currentProvider: string,
): { provider: string; model: string } {
  const colonIdx = spec.indexOf(':');
  if (colonIdx > 0) {
    return { provider: spec.slice(0, colonIdx), model: spec.slice(colonIdx + 1) };
  }
  return { provider: currentProvider, model: spec };
}

/**
 * Create a fallback LanguageModel from the configured fallbackModel string.
 * Returns undefined if no fallback is configured.
 * Exported for unit testing.
 */
export function createFallbackModel(currentProvider: string): LanguageModel | undefined {
  const fallbackSpec = config.get('fallbackModel');
  if (!fallbackSpec) return undefined;

  const { provider, model } = parseFallbackSpec(fallbackSpec, currentProvider);

  // Resolve API key / host for the fallback provider
  const apiKey =
    config.get('apiKey') || process.env.OPENAI_API_KEY || process.env.ANTHROPIC_API_KEY;
  const host =
    provider === 'ollama' ? (process.env.OLLAMA_HOST ?? config.get('ollamaHost')) : undefined;

  // For Gemini fallback, resolve OAuth2 config
  let geminiOptions: any;
  if (provider === 'gemini') {
    const tokenUrl = process.env.GEMINI_OAUTH2_TOKEN_URL ?? config.get('geminiOAuth2')?.tokenUrl;
    const clientId = process.env.GEMINI_OAUTH2_CLIENT_ID ?? config.get('geminiOAuth2')?.clientId;
    const clientSecret =
      process.env.GEMINI_OAUTH2_CLIENT_SECRET ?? config.get('geminiOAuth2')?.clientSecret;
    const geminiBaseURL = process.env.GEMINI_BASE_URL ?? config.get('geminiBaseURL') ?? undefined;
    const geminiProject = process.env.GEMINI_PROJECT ?? config.get('geminiProject') ?? undefined;
    const geminiLocation = process.env.GEMINI_LOCATION ?? config.get('geminiLocation') ?? undefined;
    if (tokenUrl && clientId && clientSecret) {
      geminiOptions = {
        baseURL: geminiBaseURL,
        project: geminiProject,
        location: geminiLocation,
        oauth2: { tokenUrl, clientId, clientSecret },
      };
    }
  }

  try {
    return createModel({
      provider: provider as any,
      apiKey,
      model,
      host,
      geminiOptions,
    });
  } catch (err) {
    logger.warn(`Failed to create fallback model (${provider}:${model}): ${err}`);
    return undefined;
  }
}

/**
 * Returns true when the given error is a rate-limit error.
 */
function isRateLimitError(error: unknown, providerId?: string): boolean {
  return categorizeError(error, providerId).category === 'rate-limit';
}

/**
 * Returns true for transient API errors that are safe to retry.
 * Checks Gemini-specific error structure first, then falls back to generic HTTP status codes.
 * Exported for unit testing.
 */
export function isRetryable(error: any, providerId?: string): boolean {
  // Check Gemini-specific error classification first if we know it is gemini
  if (providerId === 'gemini') {
    const geminiError = parseGeminiError(error);
    if (geminiError) return geminiError.retryable;
  }

  // Generic fallback
  const retryableStatus = [429, 500, 502, 503, 529];
  return retryableStatus.includes(error?.status) || error?.code === 'ECONNRESET';
}

/**
 * Wraps an async function with exponential backoff retry logic.
 * Uses categorizeError() for structured error classification.
 * Non-retryable errors (auth, refusal, budget) are rethrown immediately.
 * Exported for unit testing.
 */
export async function withRetry<T>(
  fn: () => Promise<T>,
  providerId?: string,
  maxRetries = 3,
): Promise<T> {
  const breaker = getOrCreateBreaker(providerId ?? 'default');
  let lastError: any;
  for (let attempt = 0; attempt < maxRetries; attempt++) {
    try {
      // Circuit breaker gate — throws CircuitOpenError if open
      breaker.canProceed();

      const result = await fn();
      breaker.recordSuccess();
      return result;
    } catch (error: any) {
      const classified = categorizeError(error, providerId);

      if (!classified.retryable) {
        // Record failure for circuit breaker (unless it's the circuit itself)
        if (classified.category !== 'circuit-open') {
          breaker.recordFailure();
        }
        // Log details for non-retryable errors
        logger.error(
          `LLM call failed (${classified.category}): ${classified.message}${classified.suggestion ? ` — ${classified.suggestion}` : ''}`,
        );
        if (providerId === 'gemini') {
          const geminiErr = parseGeminiError(error);
          if (geminiErr) {
            logger.error(`Gemini error (${geminiErr.category}): ${geminiErr.message}`);
          }
        }
        throw error;
      }

      // Record retryable failure for circuit breaker
      breaker.recordFailure();
      lastError = error;
      // Rate limits get longer backoff
      const baseDelay = classified.category === 'rate-limit' ? 2000 : 1000;
      const jitter = Math.random() * baseDelay * 0.5;
      const delay = Math.min(baseDelay * 2 ** attempt + jitter, 30_000);
      const detail =
        (providerId === 'gemini' ? formatGeminiError(error) : undefined) ||
        `${classified.category}: ${error?.status ?? error?.code ?? 'unknown'}`;
      logger.warn(
        `LLM call failed (attempt ${attempt + 1}/${maxRetries}, ${classified.category}), retrying in ${delay}ms — ${detail}`,
      );
      await sleep(delay);
    }
  }
  throw lastError;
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
  maxSteps: number;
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
    maxSteps: params.maxSteps,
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
): Promise<{ providerId: string; rawProviderId: string; modelId: string }> {
  const [rawProviderId, modelId] = await Promise.all([
    Promise.resolve((model as any).provider ?? 'unknown'),
    Promise.resolve((model as any).modelId ?? 'unknown'),
  ]);
  // Normalize Vertex AI provider ID to 'gemini' for downstream consumers
  const providerId = rawProviderId.startsWith('google.vertex') ? 'gemini' : rawProviderId;
  return { providerId, rawProviderId, modelId };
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
 */
function makeStepHandler(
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
  const { providerId, rawProviderId, modelId } = await resolveCallContext(input.model);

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

  // Sprint 24: Resolve layered config options
  const llmOptions = ConfigPipeline.resolve({
    base: ProviderTransform.options(providerId),
    model: ConfigPipeline.getModelOverrides(modelId),
  });

  // Resolve provider-specific options (Gemini safety, thinking, etc.)
  // Uses `any` to satisfy the AI SDK's JSONObject constraint — the actual
  // values are valid JSON structures from the config store.
  let providerOptions: any;
  if (providerId === 'gemini') {
    const geminiOpts = ConfigPipeline.getGeminiProviderOptions();
    if (geminiOpts) {
      // Use 'vertex' key for @ai-sdk/google-vertex provider
      providerOptions = { vertex: geminiOpts };
    }
  } else if (providerId === 'anthropic') {
    const anthropicOpts = ConfigPipeline.getAnthropicProviderOptions();
    if (anthropicOpts) {
      providerOptions = { anthropic: anthropicOpts };
    }
  }

  // Pre-call overflow guard: estimate payload size vs model context window
  const caps = getModelCapabilities(modelId, providerId);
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
      maxSteps: 0,
      turn: input.turn,
      agentRole: input.agentRole,
      llmOptions,
      providerOptions,
    });
    logger.info(`[Turn ${input.turn}] LLM API request: ${JSON.stringify(requestBodyLog, null, 2)}`);

    const makeObjectCall = (callModel: any, callProviderOptions: any) =>
      generateObject({
        model: callModel,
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
        ...(callProviderOptions && { providerOptions: callProviderOptions }),
      });

    let result: Awaited<ReturnType<typeof generateObject>>;
    let effectiveProviderId = providerId;
    let effectiveModelId = modelId;

    try {
      result = await withRetry(() => makeObjectCall(model as any, providerOptions), providerId);
    } catch (primaryError: any) {
      if (!isRateLimitError(primaryError, providerId)) throw primaryError;
      const fallbackModel = createFallbackModel(providerId);
      if (!fallbackModel) throw primaryError;

      const fbCtx = await resolveCallContext(fallbackModel);
      effectiveProviderId = fbCtx.providerId;
      effectiveModelId = fbCtx.modelId;
      logger.warn(
        `Rate limit exhausted on ${providerId}/${modelId} — falling back to ${effectiveProviderId}/${effectiveModelId}`,
      );
      result = await withRetry(
        () => makeObjectCall(fallbackModel as any, undefined),
        effectiveProviderId,
      );
    }

    const usage = result.usage;
    session.recordUsage(
      usage?.inputTokens ?? 0,
      usage?.outputTokens ?? 0,
      effectiveProviderId,
      effectiveModelId,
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
   * Blocking LLM call via generateText().
   *
   * Use for: compact/summarise flows, tests, any scenario where streaming
   * is not needed.  The agent's normal streaming chat path uses stream() below.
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

    const maxSteps = input.maxSteps ?? 1;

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
      maxSteps,
      turn: input.turn,
      agentRole: input.agentRole,
      llmOptions,
      providerOptions,
    });
    logger.info(`[Turn ${input.turn}] LLM API request: ${JSON.stringify(requestBodyLog, null, 2)}`);

    const { onStepFinish, getLoopDetected, getStepCount, getStepLog } = makeStepHandler(
      input.turn,
      input.agentRole,
      input.onStepProgress,
      maxSteps,
    );

    const makeGenerateCall = (callModel: any, callProviderOptions: any) =>
      generateText({
        model: callModel,
        system,
        messages: input.messages,
        tools: resolvedTools,
        stopWhen: stepCountIs(maxSteps),
        onStepFinish,
        experimental_repairToolCall: makeRepairFn(resolvedTools) as any,
        ...(llmOptions.temperature !== undefined && { temperature: llmOptions.temperature }),
        ...(llmOptions.topP !== undefined && { topP: llmOptions.topP }),
        ...(llmOptions.topK !== undefined && { topK: llmOptions.topK }),
        ...(llmOptions.maxOutputTokens !== undefined && {
          maxOutputTokens: llmOptions.maxOutputTokens,
        }),
        ...(callProviderOptions && { providerOptions: callProviderOptions }),
      });

    let result: Awaited<ReturnType<typeof generateText>>;
    let effectiveProviderId = providerId;
    let effectiveModelId = modelId;

    try {
      result = await withRetry(() => makeGenerateCall(model as any, providerOptions), providerId);
    } catch (primaryError: any) {
      // Auto-fallback: if rate-limited and a fallback model is configured, retry once with it
      if (!isRateLimitError(primaryError, providerId)) throw primaryError;
      const fallbackModel = createFallbackModel(providerId);
      if (!fallbackModel) throw primaryError;

      const fbCtx = await resolveCallContext(fallbackModel);
      effectiveProviderId = fbCtx.providerId;
      effectiveModelId = fbCtx.modelId;
      logger.warn(
        `Rate limit exhausted on ${providerId}/${modelId} — falling back to ${effectiveProviderId}/${effectiveModelId}`,
      );
      result = await withRetry(
        () => makeGenerateCall(fallbackModel as any, undefined),
        effectiveProviderId,
      );
    }

    const loopDetected = getLoopDetected();
    const stepCount = getStepCount();

    // Sprint 28: Record token usage for session cost tracking
    const usage = result.usage;
    session.recordUsage(
      usage?.inputTokens ?? 0,
      usage?.outputTokens ?? 0,
      effectiveProviderId,
      effectiveModelId,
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

    // Detect when the agent was stopped mid-progress:
    // - finishReason 'length' = token limit hit
    // - stepCount >= maxSteps = model wanted more steps but was capped (finishReason might be 'tool-calls' or 'stop')
    // - loopDetected = 3+ consecutive identical tool calls
    const stoppedMidProgress =
      result.finishReason === 'length' || stepCount >= maxSteps || loopDetected;

    if (stoppedMidProgress) {
      logger.warn(
        `[Turn ${input.turn}] Max steps reached — finishReason: ${result.finishReason}, steps: ${stepCount}/${maxSteps}, loopDetected: ${loopDetected}`,
      );
      input.onMaxStepsReached?.({
        stepCount,
        maxSteps,
        loopDetected,
        finishReason: result.finishReason,
        stepLog: getStepLog(),
      });
    }

    return {
      text: result.text ?? '',
      finishReason: result.finishReason,
      responseMessages: result.response.messages,
      loopDetected,
      interrupted: stoppedMidProgress,
      stepCount,
    };
  },

  /**
   * Streaming LLM call via streamText().
   *
   * Yields text chunks as they arrive from the model.
   * Fires input.onReasoning for each reasoning-delta part (extended thinking).
   * Fires input.onComplete with final StreamMeta after the stream ends.
   * Fires input.onMaxStepsReached if maxSteps or a loop is detected.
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

    const maxSteps = input.maxSteps ?? 1;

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
      maxSteps,
      turn: input.turn,
      agentRole: input.agentRole,
      llmOptions,
      providerOptions,
    });
    logger.info(`[Turn ${input.turn}] LLM API request: ${JSON.stringify(requestBodyLog, null, 2)}`);

    const { onStepFinish, getLoopDetected, getStepCount, getStepLog } = makeStepHandler(
      input.turn,
      input.agentRole,
      input.onStepProgress,
      maxSteps,
    );

    // Retry loop for stream — wraps streamText + fullStream iteration
    let lastStreamError: any;
    const maxStreamRetries = 3;
    let response: Awaited<ReturnType<typeof streamText>['response']> | undefined;
    let finishReason: string | undefined;
    let streamUsage: Awaited<ReturnType<typeof streamText>['usage']> | undefined;
    let effectiveProviderId = providerId;
    let effectiveModelId = modelId;

    const makeStreamCall = (callModel: any, callProviderOptions: any) =>
      streamText({
        model: callModel,
        system,
        messages: input.messages,
        tools: resolvedTools,
        stopWhen: stepCountIs(maxSteps),
        onStepFinish,
        experimental_repairToolCall: makeRepairFn(resolvedTools) as any,
        ...(llmOptions.temperature !== undefined && { temperature: llmOptions.temperature }),
        ...(llmOptions.topP !== undefined && { topP: llmOptions.topP }),
        ...(llmOptions.topK !== undefined && { topK: llmOptions.topK }),
        ...(llmOptions.maxOutputTokens !== undefined && {
          maxOutputTokens: llmOptions.maxOutputTokens,
        }),
        ...(callProviderOptions && { providerOptions: callProviderOptions }),
      });

    /** Run the stream loop with retries for a given model. Returns true on success. */
    const runStreamLoop = async function* (
      callModel: any,
      callProviderOptions: any,
      callProviderId: string,
      retries: number,
    ): AsyncGenerator<string, boolean> {
      for (let streamAttempt = 0; streamAttempt < retries; streamAttempt++) {
        try {
          const result = makeStreamCall(callModel, callProviderOptions);

          for await (const part of result.fullStream) {
            const p = part as any;
            if (p.type === 'text-delta') {
              const chunk = (p.text ?? '') as string;
              if (chunk) yield chunk;
            } else if (p.type === 'reasoning-delta' && input.onReasoning) {
              input.onReasoning((p.delta ?? '') as string);
            }
          }

          // Stream complete — resolve final state
          response = await result.response;
          finishReason = await result.finishReason;
          streamUsage = await result.usage;
          lastStreamError = null;
          return true; // Success
        } catch (streamError: any) {
          const classified = categorizeError(streamError, callProviderId);
          if (!classified.retryable || streamAttempt >= retries - 1) {
            lastStreamError = streamError;
            return false; // Failed — caller decides what to do
          }
          lastStreamError = streamError;
          const baseDelay = classified.category === 'rate-limit' ? 2000 : 1000;
          const jitter = Math.random() * baseDelay * 0.5;
          const delay = Math.min(baseDelay * 2 ** streamAttempt + jitter, 30_000);
          logger.warn(
            `Stream failed (attempt ${streamAttempt + 1}/${retries}, ${classified.category}), retrying in ${Math.round(delay)}ms`,
          );
          await sleep(delay);
        }
      }
      return false;
    };

    // Run primary model stream with retries
    const primaryStream = runStreamLoop(
      model as any,
      providerOptions,
      providerId,
      maxStreamRetries,
    );
    let primaryDone = false;
    // Exhaust the async generator, yielding text chunks along the way
    while (true) {
      const next = await primaryStream.next();
      if (next.done) {
        primaryDone = next.value as boolean;
        break;
      }
      yield next.value;
    }

    // If primary failed due to rate limit, attempt fallback
    if (!primaryDone && lastStreamError && isRateLimitError(lastStreamError, providerId)) {
      const fallbackModel = createFallbackModel(providerId);
      if (fallbackModel) {
        const fbCtx = await resolveCallContext(fallbackModel);
        effectiveProviderId = fbCtx.providerId;
        effectiveModelId = fbCtx.modelId;
        logger.warn(
          `Rate limit exhausted on ${providerId}/${modelId} — falling back to ${effectiveProviderId}/${effectiveModelId}`,
        );

        const fallbackStream = runStreamLoop(
          fallbackModel as any,
          undefined,
          effectiveProviderId,
          maxStreamRetries,
        );
        let fallbackDone = false;
        while (true) {
          const next = await fallbackStream.next();
          if (next.done) {
            fallbackDone = next.value as boolean;
            break;
          }
          yield next.value;
        }

        if (!fallbackDone && lastStreamError) throw lastStreamError;
      } else {
        throw lastStreamError;
      }
    } else if (!primaryDone && lastStreamError) {
      throw lastStreamError;
    }

    const loopDetected = getLoopDetected();
    const stepCount = getStepCount();
    const resolvedFinishReason = finishReason ?? 'unknown';

    // Sprint 28: Record token usage for session cost tracking
    session.recordUsage(
      streamUsage?.inputTokens ?? 0,
      streamUsage?.outputTokens ?? 0,
      effectiveProviderId,
      effectiveModelId,
      (streamUsage as any)?.cachedInputTokens,
    );
    session.checkBudget();

    logger.info(
      `[Turn ${input.turn}] LLMStream.stream done — finishReason: ${resolvedFinishReason}, steps: ${stepCount}, tokens: ${streamUsage?.inputTokens ?? 0}in/${streamUsage?.outputTokens ?? 0}out`,
    );

    const stoppedMidProgress =
      resolvedFinishReason === 'length' || stepCount >= maxSteps || loopDetected;

    if (stoppedMidProgress) {
      logger.warn(
        `[Turn ${input.turn}] Max steps reached — finishReason: ${resolvedFinishReason}, steps: ${stepCount}/${maxSteps}, loopDetected: ${loopDetected}`,
      );
      input.onMaxStepsReached?.({
        stepCount,
        maxSteps,
        loopDetected,
        finishReason: resolvedFinishReason,
        stepLog: getStepLog(),
      });
    }

    const meta: StreamMeta = {
      responseMessages: response?.messages ?? [],
      finishReason: resolvedFinishReason,
      loopDetected,
      interrupted: stoppedMidProgress,
      stepCount,
      inputTokens: streamUsage?.inputTokens,
      outputTokens: streamUsage?.outputTokens,
    };

    input.onComplete?.(meta);
  },
};
