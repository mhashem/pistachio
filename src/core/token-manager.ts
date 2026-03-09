import { getEncoding } from 'js-tiktoken';
import { Message } from '../types/provider.js';
import { logger } from './logger.js';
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
  /**
   * Scores a message group for relevance-weighted pruning.
   * Higher score = more valuable (kept longer).
   *
   * Factors:
   *   - Recency: newer groups score higher (40% weight)
   *   - User messages: high value — contain instructions (30% weight)
   *   - Assistant decisions: moderate value (20% weight)
   *   - Error content: important for debugging (20% bonus)
   *   - Length penalty: very long tool outputs penalized (0.5x)
   */
  private scoreGroup(group: Message[], groupIndex: number, totalGroups: number): number {
    let score = 0;

    // Recency: linear scale 0.1..1.0
    score += (0.1 + 0.9 * (groupIndex / Math.max(totalGroups - 1, 1))) * 0.4;

    // Role bonuses
    if (group.some((m) => m.role === 'user')) score += 0.3;
    if (group.some((m) => m.role === 'assistant')) score += 0.2;

    // Error content bonus
    if (group.some((m) => /\b(error|failed|exception|traceback)\b/i.test(m.content ?? ''))) {
      score += 0.2;
    }

    // Length penalty: very large tool outputs are less valuable per-token
    const totalChars = group.reduce((s, m) => s + (m.content?.length ?? 0), 0);
    if (totalChars > 10000) score *= 0.5;

    return Math.min(score, 1.0);
  }

  /**
   * Relevance-weighted pruning: drops lowest-scored groups first.
   *
   * Same atomic grouping as pruneMessages(), but instead of dropping
   * oldest-first, scores each group by relevance and drops the least
   * valuable groups until the conversation fits within maxTokens.
   *
   * The system message is always kept. The first user message group
   * is never dropped (contains the original task context).
   */
  scoredPruneMessages(messages: Message[], maxTokens: number): Message[] {
    const systemMessage = messages.find((m) => m.role === 'system');
    const nonSystem = messages.filter((m) => m.role !== 'system');

    // Build atomic groups (same logic as pruneMessages)
    const groups: Message[][] = [];
    let i = 0;
    while (i < nonSystem.length) {
      const msg = nonSystem[i];
      if (msg.role === 'assistant' && msg.tool_calls && msg.tool_calls.length > 0) {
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

    // Calculate token budgets
    const systemTokens = systemMessage ? this.countMessagesTokens([systemMessage]) : 0;
    let availableTokens = maxTokens - systemTokens;

    // Score each group
    const scored = groups.map((group, idx) => ({
      group,
      index: idx,
      score: this.scoreGroup(group, idx, groups.length),
      tokens: this.countMessagesTokens(group),
      // Protect first user message group from dropping
      protected: idx === 0 && group.some((m) => m.role === 'user'),
    }));

    // Check if everything fits
    const totalTokens = scored.reduce((s, g) => s + g.tokens, 0);
    if (totalTokens <= availableTokens) {
      // No pruning needed
      const result = groups.flat();
      if (systemMessage) result.unshift(systemMessage);
      return result;
    }

    // Sort by score ascending (lowest first = first to drop), but keep protected groups
    const droppable = scored.filter((g) => !g.protected);
    droppable.sort((a, b) => a.score - b.score);

    // Calculate tokens from protected groups
    const protectedTokens = scored.filter((g) => g.protected).reduce((s, g) => s + g.tokens, 0);
    let remainingBudget = availableTokens - protectedTokens;

    // Drop lowest-scored groups until we fit
    const dropped = new Set<number>();
    for (const entry of droppable) {
      if (remainingBudget >= 0) {
        // Check if all remaining (non-dropped) groups fit
        const keptTokens = scored
          .filter((g) => !dropped.has(g.index) && !g.protected)
          .reduce((s, g) => s + g.tokens, 0);
        if (keptTokens <= remainingBudget) break;
      }
      dropped.add(entry.index);
      logger.debug(
        `Relevance pruning: dropping group ${entry.index} (score: ${entry.score.toFixed(2)}, tokens: ${entry.tokens})`,
      );
    }

    // Reconstruct in original order, excluding dropped groups
    const kept = scored
      .filter((g) => !dropped.has(g.index))
      .sort((a, b) => a.index - b.index)
      .flatMap((g) => g.group);

    if (systemMessage) kept.unshift(systemMessage);
    return kept;
  }

  /**
   * T2-2: Microcompaction — selectively prune older tool outputs.
   *
   * Scans tool-result messages backwards, protecting the most recent
   * `protectRecentTokens` tokens of tool output. Older tool outputs are
   * replaced with a short placeholder: "[Pruned: {toolName} — {N} tokens]".
   *
   * User and assistant messages are never touched.
   * This is lighter-weight than full compaction and delays expensive summarization.
   */
  pruneToolOutputs(messages: Message[], protectRecentTokens = 40_000): Message[] {
    // Backward scan: accumulate tool output tokens from newest
    let recentToolTokens = 0;
    const pruneIndices = new Set<number>();

    for (let i = messages.length - 1; i >= 0; i--) {
      const msg = messages[i];
      if (msg.role !== 'tool') continue;

      const tokens = this.countTokens(msg.content ?? '');
      if (recentToolTokens < protectRecentTokens) {
        recentToolTokens += tokens;
      } else {
        // This tool output is old enough to prune
        if (tokens > 200) {
          // Only prune large outputs (small ones aren't worth it)
          pruneIndices.add(i);
        }
      }
    }

    if (pruneIndices.size === 0) return messages;

    return messages.map((msg, i) => {
      if (!pruneIndices.has(i)) return msg;
      const tokens = this.countTokens(msg.content ?? '');
      const toolName = msg.name ?? 'tool';
      return {
        ...msg,
        content: `[Pruned: ${toolName} — ${tokens} tokens]`,
      };
    });
  }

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
