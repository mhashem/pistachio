import {getEncoding} from 'js-tiktoken';
import {Message} from '../types/provider';
import {logger} from './logger';

export class TokenManager {
  private encoding = getEncoding('cl100k_base'); // Default for GPT-4/o and good enough approximation for Gemini

  /**
   * Estimates the number of tokens in a string.
   */
  countTokens(text: string): number {
    return this.encoding.encode(text).length;
  }

  /**
   * Estimates the number of tokens in a list of messages.
   */
  countMessagesTokens(messages: Message[]): number {
    let count = 0;
    for (const message of messages) {
      count += 4; // overhead for each message
      count += this.countTokens(message.content);
      count += this.countTokens(message.role);
      if (message.name) {
        count += this.countTokens(message.name);
      }
    }
    count += 2; // overhead for the conversation
    return count;
  }

  /**
   * Prunes messages to fit within a token limit, keeping the system prompt and the most recent messages.
   */
  pruneMessages(messages: Message[], maxTokens: number): Message[] {
    const systemMessage = messages.find((m) => m.role === 'system');
    const nonSystemMessages = messages.filter((m) => m.role !== 'system');

    let currentTokens = systemMessage ? this.countMessagesTokens([systemMessage]) : 0;
    const pruned: Message[] = [];

    // Add messages from newest to oldest until limit is reached
    for (let i = nonSystemMessages.length - 1; i >= 0; i--) {
      const msg = nonSystemMessages[i];
      const msgTokens = 4 + this.countTokens(msg.content) + this.countTokens(msg.role) + (msg.name ? this.countTokens(msg.name) : 0);
      
      if (currentTokens + msgTokens > maxTokens) {
        logger.debug(`Pruning reached limit at message: ${i}. Total tokens: ${currentTokens}`);
        break;
      }
      
      pruned.unshift(msg);
      currentTokens += msgTokens;
    }

    if (systemMessage) {
      pruned.unshift(systemMessage);
    }

    return pruned;
  }
}
