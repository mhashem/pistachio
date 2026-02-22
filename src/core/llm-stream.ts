/**
 * LLMStream — pure LLM call layer extracted from AgentCoreV2.
 *
 * Responsibilities:
 *   - Accept typed StreamInput and produce typed results/chunks
 *   - Loop detection (repeated tool call signatures per turn)
 *   - Step counting and structured logging
 *   - Parallel initialization of call-time metadata
 *
 * What it does NOT do:
 *   - Message storage / history management     → AgentCoreV2
 *   - Token counting / context pruning          → AgentCoreV2 + TokenManager
 *   - Auto-compaction decisions                 → AgentCoreV2
 *   - Tool registration / HITL / snapshots      → ai-sdk-adapter
 */
import type { LanguageModel, ModelMessage, ToolSet } from 'ai';
import { generateText, stepCountIs, streamText } from 'ai';
import { logger } from './logger.js';

// ── Types ─────────────────────────────────────────────────────────────────────

/** Base inputs shared by both generate and stream calls. */
interface CallInput {
  model: LanguageModel;
  system: string;
  messages: ModelMessage[];
  tools: ToolSet;
  maxSteps: number;
  /** Turn number, used only for structured log messages. */
  turn: number;
  /**
   * Fires with reasoning/thinking chunks on models that support extended thinking.
   * For generate() it fires once with the full reasoning text;
   * for stream() it fires per chunk as they arrive.
   */
  onReasoning?: (chunk: string) => void;
  /** Fires when the agent exhausts maxSteps or a call-signature loop is detected. */
  onMaxStepsReached?: () => void;
}

/** Metadata resolved after any LLM call completes. */
export interface StreamMeta {
  responseMessages: ModelMessage[];
  finishReason: string;
  /** True when the exact same set of tool calls was seen twice in a single turn. */
  loopDetected: boolean;
  stepCount: number;
}

/** Return value of LLMStream.generate(). */
export interface GenerateResult extends StreamMeta {
  text: string;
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

// ── Internal helpers ──────────────────────────────────────────────────────────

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
  const [providerId, modelId] = await Promise.all([
    Promise.resolve((model as any).provider ?? 'unknown'),
    Promise.resolve((model as any).modelId ?? 'unknown'),
  ]);
  return { providerId, modelId };
}

/**
 * Build an onStepFinish callback that tracks loop detection and step count.
 * Returns the callback plus getters so the caller can read final state.
 * Extracted to eliminate the duplication between generate() and stream().
 */
function makeStepHandler(turn: number) {
  const seenSignatures = new Set<string>();
  let loopDetected = false;
  let stepCount = 0;

  function onStepFinish({ toolCalls }: { toolCalls?: any[] }) {
    stepCount++;
    if (!toolCalls || toolCalls.length === 0) {
      logger.debug(`[Turn ${turn} / Step ${stepCount}] No tool calls — generating final response`);
      return;
    }

    const callSummary = toolCalls
      .map((tc: any) => {
        const args = tc.input ?? tc.args ?? {};
        return `${tc.toolName}(${JSON.stringify(args).slice(0, 120)})`;
      })
      .join(', ');
    logger.info(`[Turn ${turn} / Step ${stepCount}] Tool calls: ${callSummary}`);

    const sig = JSON.stringify(toolCalls.map((tc: any) => [tc.toolName, tc.input ?? tc.args]));
    if (seenSignatures.has(sig)) {
      loopDetected = true;
      logger.warn(
        `[Turn ${turn} / Step ${stepCount}] Loop detected — repeated signature: ${sig.slice(0, 120)}`,
      );
    }
    seenSignatures.add(sig);
  }

  return {
    onStepFinish,
    getLoopDetected: () => loopDetected,
    getStepCount: () => stepCount,
  };
}

// ── Public API ─────────────────────────────────────────────────────────────────

export namespace LLMStream {
  /**
   * Blocking LLM call via generateText().
   *
   * Use for: compact/summarise flows, tests, any scenario where streaming
   * is not needed.  The agent's normal streaming chat path uses stream() below.
   */
  export async function generate(input: CallInput): Promise<GenerateResult> {
    const ctx = await resolveCallContext(input.model);
    logger.debug(
      `[Turn ${input.turn}] LLMStream.generate — provider: ${ctx.providerId}, model: ${ctx.modelId}, messages: ${input.messages.length}`,
    );

    const { onStepFinish, getLoopDetected, getStepCount } = makeStepHandler(input.turn);

    const result = await generateText({
      model: input.model,
      system: input.system,
      messages: input.messages,
      tools: input.tools,
      stopWhen: stepCountIs(input.maxSteps),
      onStepFinish,
    });

    const loopDetected = getLoopDetected();
    const stepCount = getStepCount();

    logger.info(
      `[Turn ${input.turn}] LLMStream.generate done — finishReason: ${result.finishReason}, steps: ${stepCount}, responseLen: ${result.text?.length ?? 0}`,
    );

    // Surface reasoning for extended thinking models (fires once, full text).
    // In AI SDK v6, result.reasoning is ReasoningDetail[] (not a string).
    // An empty array means no reasoning was produced — don't fire the callback.
    const rawReasoning = (result as any).reasoning;
    if (rawReasoning && input.onReasoning) {
      const reasoningText = typeof rawReasoning === 'string'
        ? rawReasoning
        : (rawReasoning as any[]).map((r: any) => r.text ?? r.reasoning ?? '').filter(Boolean).join('');
      if (reasoningText) {
        logger.debug(
          `[Turn ${input.turn}] Reasoning: ${reasoningText.slice(0, 200)}${reasoningText.length > 200 ? '…' : ''}`,
        );
        input.onReasoning(reasoningText);
      }
    }

    if (result.finishReason === 'length' || loopDetected) {
      logger.warn(
        `[Turn ${input.turn}] Max steps reached — finishReason: ${result.finishReason}, loopDetected: ${loopDetected}`,
      );
      input.onMaxStepsReached?.();
    }

    return {
      text: result.text ?? '',
      finishReason: result.finishReason,
      responseMessages: result.response.messages,
      loopDetected,
      stepCount,
    };
  }

  /**
   * Streaming LLM call via streamText().
   *
   * Yields text chunks as they arrive from the model.
   * Fires input.onReasoning for each reasoning-delta part (extended thinking).
   * Fires input.onComplete with final StreamMeta after the stream ends.
   * Fires input.onMaxStepsReached if maxSteps or a loop is detected.
   */
  export async function* stream(input: StreamInput): AsyncIterable<string> {
    const ctx = await resolveCallContext(input.model);
    logger.debug(
      `[Turn ${input.turn}] LLMStream.stream — provider: ${ctx.providerId}, model: ${ctx.modelId}, messages: ${input.messages.length}`,
    );

    const { onStepFinish, getLoopDetected, getStepCount } = makeStepHandler(input.turn);

    const result = streamText({
      model: input.model,
      system: input.system,
      messages: input.messages,
      tools: input.tools,
      stopWhen: stepCountIs(input.maxSteps),
      onStepFinish,
    });

    for await (const part of result.fullStream) {
      const p = part as any;
      if (p.type === 'text-delta') {
        // AI SDK v6 fullStream: text-delta parts carry content in `text` field
        const chunk = (p.text ?? '') as string;
        if (chunk) yield chunk;
      } else if (p.type === 'reasoning-delta' && input.onReasoning) {
        // AI SDK v6 fullStream: reasoning-delta parts carry content in `delta` field
        input.onReasoning((p.delta ?? '') as string);
      }
    }

    // Stream complete — resolve final state
    const response = await result.response;
    const finishReason = await result.finishReason;
    const loopDetected = getLoopDetected();
    const stepCount = getStepCount();

    logger.info(
      `[Turn ${input.turn}] LLMStream.stream done — finishReason: ${finishReason}, steps: ${stepCount}`,
    );

    if (finishReason === 'length' || loopDetected) {
      logger.warn(
        `[Turn ${input.turn}] Max steps reached — finishReason: ${finishReason}, loopDetected: ${loopDetected}`,
      );
      input.onMaxStepsReached?.();
    }

    const meta: StreamMeta = {
      responseMessages: response.messages,
      finishReason,
      loopDetected,
      stepCount,
    };

    input.onComplete?.(meta);
  }
}
