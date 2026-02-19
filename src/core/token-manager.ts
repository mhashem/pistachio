import { getEncoding } from 'js-tiktoken';
import { Message } from '../types/provider.js';
import { logger } from './logger.js';

export class TokenManager {
  private encoding = getEncoding('cl100k_base');

  countTokens(text: string): number {
    return this.encoding.encode(text).length;
  }

  countMessagesTokens(messages: Message[]): number {
    let count = 0;
    for (const message of messages) {
      count += 4; // per-message overhead
      count += this.countTokens(message.content);
      count += this.countTokens(message.role);
      if (message.name) count += this.countTokens(message.name);
    }
    count += 2; // conversation overhead
    return count;
  }

  /**
   * Prunes messages to fit within maxTokens.
   *
   * Messages are grouped into atomic units before pruning:
   *   - An assistant message that carries tool_calls + all immediately
   *     following tool messages = one indivisible group.
   *   - Every other message = its own group.
   *
   * This prevents an assistant(tool_calls) message from being separated
   * from its tool result messages, which would cause providers like OpenAI
   * to reject the history with "tool must follow tool_calls".
   *
   * The system prompt is always kept.
   */
  pruneMessages(messages: Message[], maxTokens: number): Message[] {
    const systemMessage = messages.find((m) => m.role === 'system');
    const nonSystem = messages.filter((m) => m.role !== 'system');

    // ---- Build atomic groups ------------------------------------------------
    const groups: Message[][] = [];
    let i = 0;
    while (i < nonSystem.length) {
      const msg = nonSystem[i];
      if (msg.role === 'assistant' && msg.tool_calls && msg.tool_calls.length > 0) {
        // Collect the assistant tool-call message and all directly following
        // tool-result messages as one group.
        const group: Message[] = [msg];
        i++;
        while (i < nonSystem.length && nonSystem[i].role === 'tool') {
          group.push(nonSystem[i]);
          i++;
        }
        groups.push(group);
      } else {
        groups.push([msg]);
        i++;
      }
    }

    // ---- Fit groups from newest to oldest -----------------------------------
    let currentTokens = systemMessage ? this.countMessagesTokens([systemMessage]) : 0;
    const selected: Message[][] = [];

    for (let g = groups.length - 1; g >= 0; g--) {
      const groupTokens = this.countMessagesTokens(groups[g]);
      if (currentTokens + groupTokens > maxTokens) {
        logger.debug(
          `Pruning stopped at group ${g} (${groups[g][0].role}). ` +
            `Used ${currentTokens} / ${maxTokens} tokens.`,
        );
        break;
      }
      selected.unshift(groups[g]);
      currentTokens += groupTokens;
    }

    const result = selected.flat();
    if (systemMessage) result.unshift(systemMessage);
    return result;
  }
}
