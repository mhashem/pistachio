/**
 * ProviderTransform — strategy namespace for provider-specific LLM call transforms.
 *
 * Responsibilities:
 *   - Provider-specific LLM option defaults (temperature, topP, maxOutputTokens)
 *   - Anthropic prompt caching middleware (2-part system message with cache_control)
 *
 * What it does NOT do:
 *   - Message storage / history management     → AgentCoreV2
 *   - Token counting / context pruning          → TokenManager
 *   - Tool registration / HITL                  → tools/adapter
 */
import { generateId, type LanguageModelMiddleware } from 'ai';

export type ProviderId = 'anthropic' | 'openai' | 'gemini' | 'ollama' | string;

export interface LLMOptions {
  temperature?: number;
  topP?: number;
  topK?: number;
  maxOutputTokens?: number;
}

// ── Public API ──────────────────────────────────────────────────────────────────

export const ProviderTransform = {
  /**
   * Provider-specific LLM parameter defaults.
   *
   * Only Gemini's override was ever applied: provider IDs from the AI SDK
   * ("anthropic.messages", "ollama.responses") didn't match the old anthropic/ollama
   * entries, so those models always ran on their own defaults. Normalizing IDs (3.6.3)
   * would have switched them on untested, so they were removed instead.
   */
  options(providerId: ProviderId): LLMOptions {
    return providerId === 'gemini' ? { temperature: 0.8 } : {};
  },

  /**
   * Return a provider-specific AI SDK `LanguageModelMiddleware`, or null if the
   * provider doesn't need one.
   *
   * Anthropic: injects `cache_control: ephemeral` into system messages to enable
   * Anthropic prompt caching — saves ~90% of input tokens on repeated turns.
   */
  createMiddleware(providerId: ProviderId): LanguageModelMiddleware | null {
    if (providerId === 'anthropic') {
      return anthropicCacheMiddleware;
    }
    if (providerId === 'ollama') {
      return ollamaMiddleware;
    }
    return null;
  },
};

// ── Ollama quirks ──────────────────────────────────────────────────────────────

type StreamPart =
  Awaited<
    ReturnType<NonNullable<LanguageModelMiddleware['wrapStream']>>
  >['stream'] extends ReadableStream<infer P>
    ? P
    : never;

/**
 * Tool calls written out as text: qwen3-coder sometimes emits `<function=read_file>
 * <parameter=path>src/a.ts</parameter></function>` without the <tool_call> wrapper Ollama's
 * parser looks for, so the step ends with no tool call. Returns those calls to known tools.
 * ponytail: qwen3-coder's XML format only; add others when a model needs it.
 */
export function toolCallsInText(
  text: string,
  toolNames: string[],
): { toolName: string; input: string }[] {
  const calls: { toolName: string; input: string }[] = [];
  for (const [, toolName, body] of text.matchAll(/<function=([\w-]+)>([\s\S]*?)<\/function>/g)) {
    if (!toolNames.includes(toolName)) continue;
    const input: Record<string, string> = {};
    for (const [, key, value] of body.matchAll(
      /<parameter=([\w-]+)>\n?([\s\S]*?)\n?<\/parameter>/g,
    )) {
      input[key] = value;
    }
    calls.push({ toolName, input: JSON.stringify(input) });
  }
  return calls;
}

/**
 * - ollama-ai-provider-v2 (3.3) closes the open text/reasoning part when Ollama's final chunk
 *   arrives and only then emits the content that chunk carries. The AI SDK rejects that late
 *   delta ("text part … not found") and the step fails. End parts are held until `finish`.
 * - A step with no tool calls whose text holds some (toolCallsInText) gets them as real calls.
 */
const ollamaMiddleware: LanguageModelMiddleware = {
  specificationVersion: 'v3',

  async wrapGenerate({ doGenerate, params }) {
    const result = await doGenerate();
    if (result.content.some((c) => c.type === 'tool-call')) return result;
    const text = result.content.map((c) => (c.type === 'text' ? c.text : '')).join('');
    const calls = toolCallsInText(
      text,
      (params.tools ?? []).map((t) => t.name),
    );
    if (calls.length === 0) return result;
    return {
      ...result,
      content: [
        ...result.content,
        ...calls.map((c) => ({ type: 'tool-call' as const, toolCallId: generateId(), ...c })),
      ],
      finishReason: { ...result.finishReason, unified: 'tool-calls' as const },
    };
  },

  async wrapStream({ doStream, params }) {
    const { stream, ...rest } = await doStream();
    const held: StreamPart[] = [];
    let text = '';
    let sawToolCall = false;
    return {
      ...rest,
      stream: stream.pipeThrough(
        new TransformStream<StreamPart, StreamPart>({
          transform(part, controller) {
            if (part.type === 'text-end' || part.type === 'reasoning-end') {
              held.push(part);
              return;
            }
            if (part.type === 'text-delta') text += part.delta;
            if (part.type === 'tool-call') sawToolCall = true;
            if (part.type === 'finish') {
              held.splice(0).forEach((p) => controller.enqueue(p));
              const names = (params.tools ?? []).map((t) => t.name);
              const calls = sawToolCall ? [] : toolCallsInText(text, names);
              for (const c of calls) {
                controller.enqueue({ type: 'tool-call', toolCallId: generateId(), ...c });
              }
              if (calls.length > 0) {
                part = { ...part, finishReason: { ...part.finishReason, unified: 'tool-calls' } };
              }
            }
            controller.enqueue(part);
          },
          flush(controller) {
            held.splice(0).forEach((p) => controller.enqueue(p));
          },
        }),
      ),
    };
  },
};

// ── Anthropic prompt caching middleware ────────────────────────────────────────

/**
 * Middleware that injects `cache_control: { type: 'ephemeral' }` into Anthropic
 * system messages.
 *
 * Split strategy:
 *   1. If the system prompt contains a `## Project Memory` section (inserted by
 *      PromptBuilder), split into two system messages:
 *        - Part 1: static agent instructions (no cache tag — changes rarely)
 *        - Part 2: dynamic project context (cache_control — largest block)
 *   2. Otherwise: apply cache_control to the entire system message.
 *
 * The Anthropic @ai-sdk/anthropic adapter maps multiple consecutive system
 * messages into a `system[]` array on the Anthropic API call, preserving the
 * `cache_control` property set via `providerOptions.anthropic`.
 */
const anthropicCacheMiddleware: LanguageModelMiddleware = {
  specificationVersion: 'v3',

  async transformParams({ params }) {
    const newPrompt: (typeof params.prompt)[number][] = [];

    for (const msg of params.prompt) {
      if (msg.role !== 'system') {
        newPrompt.push(msg);
        continue;
      }

      // AI SDK encodes system as `content: string` at the V3 prompt level.
      const content = msg.content as string;
      const boundary = content.indexOf('\n## Project Memory');

      if (boundary > -1) {
        // Two-block split: static part (no cache tag) + dynamic part (cached)
        newPrompt.push({ ...msg, content: content.slice(0, boundary) });
        newPrompt.push({
          ...msg,
          content: content.slice(boundary),
          providerOptions: {
            anthropic: { cacheControl: { type: 'ephemeral', ttl: '1h' } },
          },
        });
      } else {
        // No landmark: cache the full system message
        newPrompt.push({
          ...msg,
          providerOptions: {
            anthropic: { cacheControl: { type: 'ephemeral', ttl: '1h' } },
          },
        });
      }
    }

    // Enhanced caching: mark the second-to-last user message with cache_control.
    // This message is stable across tool-call steps within a turn, so caching it
    // saves input tokens on multi-step turns.
    let lastUserIdx = -1;
    let penultimateUserIdx = -1;
    for (let i = newPrompt.length - 1; i >= 0; i--) {
      if ((newPrompt[i] as any).role === 'user') {
        if (lastUserIdx === -1) {
          lastUserIdx = i;
        } else {
          penultimateUserIdx = i;
          break;
        }
      }
    }
    if (penultimateUserIdx >= 0) {
      const msg = newPrompt[penultimateUserIdx] as any;
      newPrompt[penultimateUserIdx] = {
        ...msg,
        providerOptions: {
          ...msg.providerOptions,
          anthropic: {
            ...(msg.providerOptions?.anthropic ?? {}),
            cacheControl: { type: 'ephemeral', ttl: '1h' },
          },
        },
      };
    }

    return { ...params, prompt: newPrompt };
  },
};
