import { generateText, streamText, type LanguageModel, type ModelMessage, type ToolSet } from 'ai';
import type { Session } from './session.js';

export type AgentEvent =
  | { type: 'text'; text: string }
  | { type: 'reasoning'; text: string }
  | { type: 'tool-call'; id: string; name: string; args: any }
  | { type: 'tool-result'; id: string; name: string; output: string; isError: boolean }
  | { type: 'compacted'; before: number; after: number };

export interface AgentOptions {
  model: LanguageModel;
  system: string;
  tools: ToolSet;
  contextWindow: number;
  providerOptions?: Record<string, any>;
  session?: Session;
  messages?: ModelMessage[];
  maxSteps?: number;
}

const SUMMARY_PROMPT = `Summarize the conversation so far so you can continue the work without it. Include: the user's requests and goals, decisions made, files read or changed (with paths) and what changed, commands run and their outcome, open problems, and the next step. Be concise but keep every detail needed to continue.`;

export class Agent {
  messages: ModelMessage[];
  usage = { input: 0, output: 0 };
  private lastContextTokens = 0;
  private countedUpTo = 0; // messages already included in lastContextTokens

  constructor(private opts: AgentOptions) {
    this.messages = opts.messages ?? [];
  }

  /** Runs one user turn: model steps and tool calls until the model stops, or the step cap. */
  async prompt(
    text: string,
    onEvent: (e: AgentEvent) => void,
    signal?: AbortSignal,
  ): Promise<void> {
    this.add({ role: 'user', content: text });
    const maxSteps = this.opts.maxSteps ?? 100;
    for (let step = 0; step < maxSteps; step++) {
      if (signal?.aborted) return;
      if (this.contextTokens() > this.opts.contextWindow * 0.8) await this.compact(onEvent, signal);
      if (!(await this.step(onEvent, signal))) return;
    }
    throw new Error(`Stopped after ${maxSteps} steps. Send a message to continue.`);
  }

  /** One model request plus the tool calls it makes. Returns true when the model wants another step. */
  private async step(onEvent: (e: AgentEvent) => void, signal?: AbortSignal): Promise<boolean> {
    const result = streamText({
      model: this.opts.model,
      system: this.opts.system,
      messages: this.messages,
      tools: this.opts.tools,
      providerOptions: this.opts.providerOptions,
      abortSignal: signal,
      onError: () => {}, // errors arrive as stream parts below
    });

    let error: unknown;
    for await (const part of result.fullStream) {
      switch (part.type) {
        case 'text-delta':
          onEvent({ type: 'text', text: part.text });
          break;
        case 'reasoning-delta':
          onEvent({ type: 'reasoning', text: part.text });
          break;
        case 'tool-call':
          onEvent({
            type: 'tool-call',
            id: part.toolCallId,
            name: part.toolName,
            args: part.input,
          });
          break;
        case 'tool-result':
          onEvent({
            type: 'tool-result',
            id: part.toolCallId,
            name: part.toolName,
            output: String(part.output),
            isError: false,
          });
          break;
        case 'tool-error':
          onEvent({
            type: 'tool-result',
            id: part.toolCallId,
            name: part.toolName,
            output: errorText(part.error),
            isError: true,
          });
          break;
        case 'error':
          error = part.error;
          break;
      }
    }

    // Keep whatever the step produced, even when it was cancelled or failed after the tools ran.
    const response = await Promise.resolve(result.response).catch(() => undefined);
    if (response) this.add(...response.messages);
    if (error) throw error instanceof Error ? error : new Error(errorText(error));
    if (signal?.aborted && !response) {
      // Say so, or the model picks the cancelled request up again on the next turn.
      this.add({ role: 'assistant', content: '[Cancelled by the user]' });
    }
    if (signal?.aborted || !response) return false;

    const usage = await result.usage;
    this.usage.input += usage.inputTokens ?? 0;
    this.usage.output += usage.outputTokens ?? 0;
    this.lastContextTokens = (usage.inputTokens ?? 0) + (usage.outputTokens ?? 0);
    this.countedUpTo = this.messages.length;
    // Continue while the step ran tools: finishReason alone is unreliable (Ollama says 'stop').
    if (response.messages.some((m) => m.role === 'tool')) return true;
    // Ollama rejects malformed tool-call JSON (surfaced as text by providers.ts); let the model retry.
    if (JSON.stringify(response.messages).includes('[Ollama error: error parsing tool call')) {
      this.add({
        role: 'user',
        content: 'That tool call was not valid JSON. Call the tool again with valid arguments.',
      });
      return true;
    }
    return false;
  }

  /**
   * Replaces older messages with a summary, keeping the last few. The cut never lands on a
   * tool result, so every kept result still follows its call.
   * ponytail: assumes the old part fits in one summary request; chunk it if that ever fails.
   */
  async compact(onEvent?: (e: AgentEvent) => void, signal?: AbortSignal): Promise<void> {
    let cut = Math.max(0, this.messages.length - 6);
    while (cut > 0 && this.messages[cut].role === 'tool') cut--;
    if (cut === 0) return;
    const before = this.contextTokens();
    const { text } = await generateText({
      model: this.opts.model,
      system: this.opts.system,
      messages: [...this.messages.slice(0, cut), { role: 'user', content: SUMMARY_PROMPT }],
      providerOptions: this.opts.providerOptions,
      abortSignal: signal,
    });
    this.messages = [
      { role: 'user', content: `[Summary of the earlier conversation]\n\n${text}` },
      ...this.messages.slice(cut),
    ];
    this.opts.session?.compacted(this.messages);
    this.lastContextTokens = this.countedUpTo = 0;
    onEvent?.({ type: 'compacted', before, after: this.contextTokens() });
  }

  clear() {
    this.messages = [];
    this.lastContextTokens = this.countedUpTo = 0;
  }

  /** Tokens the next request will send: the last reported usage plus ~4 characters per token since. */
  contextTokens(): number {
    const rest = this.messages.slice(this.lastContextTokens ? this.countedUpTo : 0);
    return this.lastContextTokens + Math.ceil(JSON.stringify(rest).length / 4);
  }

  private add(...messages: ModelMessage[]) {
    this.messages.push(...messages);
    this.opts.session?.append(...messages);
  }
}

export function errorText(e: unknown): string {
  if (e instanceof Error) {
    const last = (e as any).lastError; // AI_RetryError wraps the real cause
    return last instanceof Error ? last.message : e.message;
  }
  return typeof e === 'string' ? e : JSON.stringify(e);
}
