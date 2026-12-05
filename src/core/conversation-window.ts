/**
 * ConversationWindow — Incremental rolling-window summarization.
 *
 * Instead of all-or-nothing compaction (full history → 2-message stub),
 * this maintains a summary of old turns + verbatim recent messages.
 *
 * Architecture:
 *   [summary-stub] + [recent N message groups verbatim]
 *
 * On compaction:
 *   1. Separate messages into old (to summarize) and recent (to keep)
 *   2. Summarize old turns using a (potentially cheaper) model
 *   3. Merge with any existing summary (incremental)
 *   4. Return combined [summary, ...recent] for LLM consumption
 */

import type { LanguageModel, ModelMessage } from 'ai';
import { generateText } from 'ai';
import { TokenManager } from './token-manager.js';
import type { Message } from '../types/provider.js';
import { logger } from './logger.js';

export interface WindowConfig {
  /** Number of message groups to keep verbatim (default: 10). */
  recentWindowSize: number;
  /** Max tokens for the summary section (default: 2000). */
  summaryBudgetTokens: number;
}

const DEFAULT_CONFIG: WindowConfig = {
  recentWindowSize: 10,
  summaryBudgetTokens: 2000,
};

/**
 * Group messages into atomic units:
 *   - assistant(tool_calls) + following tool messages = one group
 *   - everything else = its own group
 */
function groupMessages(messages: ModelMessage[]): ModelMessage[][] {
  const groups: ModelMessage[][] = [];
  let i = 0;
  while (i < messages.length) {
    const msg = messages[i] as any;
    if (msg.role === 'assistant') {
      const parts = Array.isArray(msg.content) ? msg.content : [];
      const hasToolCalls = parts.some((p: any) => p.type === 'tool-call');
      if (hasToolCalls) {
        const group: ModelMessage[] = [messages[i]];
        i++;
        while (i < messages.length && (messages[i] as any).role === 'tool') {
          group.push(messages[i]);
          i++;
        }
        groups.push(group);
        continue;
      }
    }
    groups.push([messages[i]]);
    i++;
  }
  return groups;
}

/**
 * Flatten grouped messages back to a flat array.
 */
function flattenGroups(groups: ModelMessage[][]): ModelMessage[] {
  return groups.reduce((acc, group) => acc.concat(group), []);
}

export class ConversationWindow {
  private summary: string = '';

  /**
   * Returns the current summary text (empty if none).
   */
  getSummary(): string {
    return this.summary;
  }

  /**
   * Perform incremental summarization on old message groups.
   *
   * Splits `allMessages` into:
   *   - Old groups (everything before the recent window) → summarized
   *   - Recent groups → kept verbatim
   *
   * The summary is merged with any existing summary (incremental).
   *
   * @returns The new summary text, or '' when nothing is old enough to summarize.
   */
  async summarizeOldTurns(
    allMessages: ModelMessage[],
    config: Partial<WindowConfig> = {},
    model: LanguageModel,
    focus?: string,
  ): Promise<string> {
    const cfg = { ...DEFAULT_CONFIG, ...config };
    const groups = groupMessages(allMessages);

    if (groups.length <= cfg.recentWindowSize) {
      logger.debug(
        `ConversationWindow: ${groups.length} groups <= window size ${cfg.recentWindowSize}, no summarization needed`,
      );
      // Not this.summary: compact() would then prepend the existing summary stub again.
      return '';
    }

    const oldGroupCount = groups.length - cfg.recentWindowSize;
    const oldGroups = groups.slice(0, oldGroupCount);
    const oldMessages = flattenGroups(oldGroups);

    // Convert to text for summarization
    const tokenManager = new TokenManager();
    const conversationText = this.messagesToText(oldMessages);

    // Merge with existing summary if present
    const inputText = this.summary
      ? `## Existing Summary\n${this.summary}\n\n## New Conversation Turns to Incorporate\n${conversationText}`
      : conversationText;

    logger.info(
      `ConversationWindow: summarizing ${oldGroupCount} groups (${oldMessages.length} msgs), keeping ${cfg.recentWindowSize} recent groups`,
    );

    const focusInstruction = focus ? ` Pay special attention to content related to: ${focus}.` : '';

    // T3-9: Structured compaction prompt with categorized sections
    const result = await generateText({
      model,
      system:
        'You are a conversation summariser. Produce a concise but complete summary ' +
        'organized into the following sections. Omit any section that has no content.\n\n' +
        '## Goal\nWhat the user is trying to accomplish.\n\n' +
        '## Key Decisions\nArchitectural choices, technology selections, approach decisions.\n\n' +
        '## Code Changes\nFiles modified/created, what was changed and why.\n\n' +
        '## File Paths\nImportant file paths referenced in the conversation.\n\n' +
        '## Outstanding Tasks\nWork remaining, TODOs, unresolved issues.\n\n' +
        '## Error Resolutions\nErrors encountered and how they were resolved.\n\n' +
        `Keep the summary under ${cfg.summaryBudgetTokens} tokens. Use bullet points within sections.${focusInstruction}`,
      messages: [{ role: 'user', content: inputText }],
    });

    this.summary = result.text;

    const summaryTokens = tokenManager.countTokens(this.summary);
    logger.info(`ConversationWindow: summary generated (${summaryTokens} tokens)`);

    return this.summary;
  }

  /**
   * Returns messages suitable for LLM consumption:
   *   [summary-stub (if exists), ...recentMessages]
   *
   * Call this after summarizeOldTurns() with the full message array.
   */
  toMessages(allMessages: ModelMessage[], config: Partial<WindowConfig> = {}): ModelMessage[] {
    const cfg = { ...DEFAULT_CONFIG, ...config };
    const groups = groupMessages(allMessages);

    // If we have a summary, prepend it as a context stub
    const recentGroups =
      groups.length > cfg.recentWindowSize ? groups.slice(-cfg.recentWindowSize) : groups;
    const recentMessages = flattenGroups(recentGroups);

    if (!this.summary) {
      return recentMessages;
    }

    return [
      { role: 'user', content: `[Context — previous conversation compacted]\n\n${this.summary}` },
      {
        role: 'assistant',
        content:
          'Understood. I have the context from our previous conversation and am ready to continue.',
      },
      ...recentMessages,
    ];
  }

  /**
   * Estimate token count of the current summary + recent window.
   */
  estimateTokens(
    allMessages: ModelMessage[],
    tokenManager: TokenManager,
    config: Partial<WindowConfig> = {},
  ): number {
    const msgs = this.toMessages(allMessages, config);
    const text = this.messagesToText(msgs);
    return tokenManager.countTokens(text);
  }

  /**
   * Convert ModelMessage[] to readable text for summarization.
   */
  private messagesToText(messages: ModelMessage[]): string {
    return messages
      .map((m: any) => {
        const role = (m.role ?? 'unknown').toUpperCase();
        let content = '';
        if (typeof m.content === 'string') {
          content = m.content;
        } else if (Array.isArray(m.content)) {
          content = m.content
            .map((p: any) => {
              if (p.type === 'text') return p.text;
              if (p.type === 'tool-call') return `[Tool call: ${p.toolName}]`;
              if (p.type === 'tool-result') {
                const raw = p.output ?? p.result ?? '';
                const val = raw?.type === 'text' ? raw.value : raw;
                return `[Tool result: ${typeof val === 'string' ? val.slice(0, 200) : JSON.stringify(val).slice(0, 200)}]`;
              }
              return '';
            })
            .filter(Boolean)
            .join('\n');
        }
        return `[${role}]: ${content}`;
      })
      .join('\n\n');
  }
}
