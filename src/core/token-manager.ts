import { getEncoding } from 'js-tiktoken';
import { Message } from '../types/provider.js';
import { estimateImageTokens } from './vision.js';

export class TokenManager {
  private encoding = getEncoding('cl100k_base');

  countTokens(text: string): number {
    return this.encoding.encode(text).length;
  }

  countMessagesTokens(messages: Message[], providerId?: string): number {
    let count = 0;
    for (const message of messages) {
      count += 4; // per-message overhead
      count += this.countTokens(message.content);
      count += this.countTokens(message.role);
      if (message.name) count += this.countTokens(message.name);
      // Phase 6: Account for image tokens (detected by [image attached] marker)
      if (message.content?.includes('[Screenshots attached]')) {
        // Estimate ~1280x720 default image
        count += estimateImageTokens(1280, 720, providerId);
      }
    }
    count += 2; // conversation overhead
    return count;
  }
}
