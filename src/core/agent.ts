import type { LanguageModel, ModelMessage, ToolSet } from 'ai';
import { generateText, stepCountIs, streamText } from 'ai';
import { ProjectContext, Skill } from '../types/agent.js';
import { PromptBuilder } from './prompt-builder.js';
import { logger } from './logger.js';
import { TokenManager } from './token-manager.js';
import { Message } from '../types/provider.js';

const MAX_TOKENS = 100_000;
/** Warn the user when token usage passes this fraction. */
export const COMPACTION_WARN_PCT = 0.70;
/** Auto-compact before a turn when token usage passes this fraction. */
export const COMPACTION_AUTO_PCT = 0.90;

/**
 * Default maximum number of tool-call round-trips per user turn.
 * Can be overridden via AgentCoreV2 constructor options or pistachio config.
 */
const DEFAULT_MAX_STEPS = 10;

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
  /** Maximum tool-call round-trips per turn. Defaults to 10. */
  maxSteps?: number;
}

export class AgentCoreV2 {
  public onThought?: (text: string) => void;
  /** Fires with each reasoning/thinking chunk from models that support extended thinking. */
  public onReasoning?: (chunk: string) => void;
  /**
   * Fires when the agent exhausts its maxSteps budget without reaching a final answer.
   * Use this to show a warning in the UI ("Agent hit the step limit — it may be looping").
   */
  public onMaxStepsReached?: () => void;
  private messages: ModelMessage[] = [];
  private systemPrompt: string;
  private tokenManager: TokenManager = new TokenManager();
  private maxSteps: number;

  constructor(
    private model: LanguageModel,
    context: ProjectContext,
    skills: Skill[],
    private tools: ToolSet,
    options: AgentOptions = {},
  ) {
    this.maxSteps = options.maxSteps ?? DEFAULT_MAX_STEPS;
    const promptBuilder = new PromptBuilder();
    this.systemPrompt = promptBuilder.buildSystemPrompt(context, skills);
    logger.debug('AgentCoreV2 initialized with AI SDK');
  }

  async chat(userInput: string): Promise<string> {
    logger.info(`User: ${userInput}`);
    this.messages.push({ role: 'user', content: userInput });

    // Auto-compact when context is critically full before pruning
    if (this.getTokenUsagePct() >= COMPACTION_AUTO_PCT) {
      logger.info('Token usage ≥90% — triggering auto-compaction');
      await this.compact();
    }

    const pruned = this.pruneForAISDK();

    const seenSignatures = new Set<string>();
    let loopDetected = false;

    const result = await generateText({
      model: this.model,
      system: this.systemPrompt,
      messages: pruned,
      tools: this.tools,
      stopWhen: stepCountIs(this.maxSteps),
      onStepFinish: ({ toolCalls }) => {
        if (!toolCalls || toolCalls.length === 0) return;
        logger.debug(`Tool calls: ${JSON.stringify(toolCalls.map((tc: any) => tc.toolName))}`);
        const sig = JSON.stringify(toolCalls.map((tc: any) => [tc.toolName, tc.args]));
        if (seenSignatures.has(sig)) {
          loopDetected = true;
          logger.warn(`Loop detected — repeated tool call signature: ${sig.slice(0, 120)}`);
        }
        seenSignatures.add(sig);
      },
    });

    // Persist all response messages (assistant + tool results from all steps)
    this.messages.push(...result.response.messages);

    // Surface full reasoning text for models that support extended thinking
    const reasoning = (result as any).reasoning as string | undefined;
    if (reasoning && this.onReasoning) {
      this.onReasoning(reasoning);
    }

    if (result.finishReason === 'length' || loopDetected) {
      this.onMaxStepsReached?.();
    }

    if (result.text) {
      logger.info(`Assistant: ${result.text}`);
      return result.text;
    }

    return "I'm not sure how to respond to that.";
  }

  async *streamChat(userInput: string): AsyncIterable<string> {
    logger.info(`User (stream): ${userInput}`);
    this.messages.push({ role: 'user', content: userInput });

    // Auto-compact when context is critically full before pruning
    if (this.getTokenUsagePct() >= COMPACTION_AUTO_PCT) {
      logger.info('Token usage ≥90% — triggering auto-compaction');
      await this.compact();
    }

    const pruned = this.pruneForAISDK();

    const seenSignatures = new Set<string>();
    let loopDetected = false;

    const result = streamText({
      model: this.model,
      system: this.systemPrompt,
      messages: pruned,
      tools: this.tools,
      stopWhen: stepCountIs(this.maxSteps),
      onStepFinish: ({ toolCalls }) => {
        if (!toolCalls || toolCalls.length === 0) return;
        logger.debug(
          `Tool calls (stream): ${JSON.stringify(toolCalls.map((tc: any) => tc.toolName))}`,
        );
        const sig = JSON.stringify(toolCalls.map((tc: any) => [tc.toolName, tc.args]));
        if (seenSignatures.has(sig)) {
          loopDetected = true;
          logger.warn(`Loop detected — repeated tool call signature: ${sig.slice(0, 120)}`);
        }
        seenSignatures.add(sig);
      },
    });

    let fullContent = '';
    // Consume fullStream to intercept both text and reasoning parts.
    // text-delta parts are yielded as streaming chunks;
    // reasoning parts are emitted via onReasoning (for models that support it).
    for await (const part of result.fullStream) {
      const p = part as any;
      if (p.type === 'text-delta') {
        // AI SDK v6 fullStream: text-delta parts carry content in `text` field
        const textChunk = (p.text ?? '') as string;
        fullContent += textChunk;
        yield textChunk;
      } else if (p.type === 'reasoning-delta' && this.onReasoning) {
        // AI SDK v6 fullStream: reasoning-delta parts carry content in `delta` field
        this.onReasoning((p.delta ?? '') as string);
      }
    }

    // After stream completes, persist response messages
    const response = await result.response;
    this.messages.push(...response.messages);

    const finishReason = await result.finishReason;
    if (finishReason === 'length' || loopDetected) {
      this.onMaxStepsReached?.();
    }

    if (fullContent) {
      logger.info(`Assistant (stream): ${fullContent}`);
    }
  }

  getMessages(): Message[] {
    return this.coreToLegacyMessages(this.messages);
  }

  /**
   * Returns the current token usage as a fraction of MAX_TOKENS (0–1).
   * Includes the system prompt so the estimate matches what gets sent to the API.
   */
  getTokenUsagePct(): number {
    const legacy: Message[] = [
      { role: 'system', content: this.systemPrompt },
      ...this.coreToLegacyMessages(this.messages),
    ];
    return this.tokenManager.countMessagesTokens(legacy) / MAX_TOKENS;
  }

  /**
   * Compacts the conversation by asking the LLM to summarise the full history,
   * then replaces all messages with a single user+assistant exchange that
   * carries the summary. Useful when the context window is nearly full.
   *
   * Returns the summary text so the caller can display it.
   */
  async compact(): Promise<string> {
    const legacy = this.coreToLegacyMessages(this.messages);
    if (legacy.length === 0) return '';

    const conversationText = legacy
      .map((m) => `[${m.role.toUpperCase()}]: ${m.content}`)
      .join('\n\n');

    logger.info('Compacting conversation history…');
    const result = await generateText({
      model: this.model,
      system:
        'You are a conversation summariser. Produce a concise but complete summary of the following conversation, ' +
        'preserving: all key decisions made, code changes and file paths mentioned, important context required to ' +
        'continue the work, and any outstanding tasks. Format as structured bullet points.',
      messages: [{ role: 'user', content: conversationText }],
    });

    const summary = result.text;

    // Replace full history with a lightweight stub carrying the summary
    this.messages = [
      { role: 'user', content: `[Context — previous conversation compacted]\n\n${summary}` },
      {
        role: 'assistant',
        content: 'Understood. I have the context from our previous conversation and am ready to continue.',
      },
    ];

    logger.info(`Compaction complete. Summary: ${summary.slice(0, 120)}…`);
    return summary;
  }

  /**
   * Replaces the conversation history with provided legacy messages.
   * Used by /resume to restore a previous session.
   */
  loadHistory(messages: Message[]): void {
    this.messages = this.legacyToModelMessages(messages);
    logger.debug(`History loaded: ${messages.length} messages restored`);
  }

  /**
   * Prune messages for AI SDK consumption using TokenManager.
   * Converts to legacy format for pruning (TokenManager operates on Message[]),
   * then converts back to ModelMessage[].
   */
  private pruneForAISDK(): ModelMessage[] {
    const legacyMessages: Message[] = [
      { role: 'system', content: this.systemPrompt },
      ...this.coreToLegacyMessages(this.messages),
    ];
    const pruned = this.tokenManager.pruneMessages(legacyMessages, MAX_TOKENS);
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
              input: typeof tc.arguments === 'string'
                ? JSON.parse(tc.arguments)
                : (tc.arguments ?? {}),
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
}
