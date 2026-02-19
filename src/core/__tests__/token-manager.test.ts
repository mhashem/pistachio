import { describe, expect, it } from 'vitest';
import { TokenManager } from '../token-manager.js';
import { Message } from '../../types/provider.js';

describe('TokenManager', () => {
  const tm = new TokenManager();

  const sys: Message = { role: 'system', content: 'You are an agent.' };
  const user: Message = { role: 'user', content: 'Hello' };
  const assistantText: Message = { role: 'assistant', content: 'Hi there!' };
  const assistantToolCall: Message = {
    role: 'assistant',
    content: '',
    tool_calls: [{ id: 'tc1', name: 'read_file', arguments: { path: 'src/index.ts' } }],
  };
  const toolResult: Message = {
    role: 'tool',
    content: 'file contents here',
    name: 'read_file',
    tool_call_id: 'tc1',
  };
  const assistantFinal: Message = { role: 'assistant', content: 'Done!' };

  it('keeps all messages when under limit', () => {
    const msgs = [sys, user, assistantText];
    const result = tm.pruneMessages(msgs, 10_000);
    expect(result).toEqual(msgs);
  });

  it('always keeps the system message', () => {
    const result = tm.pruneMessages([sys, user], 10_000);
    expect(result[0]).toEqual(sys);
  });

  it('keeps assistant(tool_calls) + tool results as an atomic group', () => {
    const msgs = [sys, user, assistantToolCall, toolResult, assistantFinal];
    const result = tm.pruneMessages(msgs, 10_000);
    expect(result).toEqual(msgs);

    // Both must appear in correct order
    const atIdx = result.indexOf(assistantToolCall);
    const trIdx = result.indexOf(toolResult);
    expect(atIdx).toBeGreaterThanOrEqual(0);
    expect(trIdx).toBe(atIdx + 1);
  });

  it('never prunes assistant(tool_calls) without also removing its tool results', () => {
    // Create a tiny limit so only the last few messages fit.
    // The assistant+tool group is large — it should be dropped as a unit
    // rather than keeping the tool result without its assistant header.
    const bigContent = 'x'.repeat(500);
    const oldUser: Message = { role: 'user', content: bigContent };
    const oldAssistantToolCall: Message = {
      role: 'assistant',
      content: '',
      tool_calls: [{ id: 'old', name: 'read_file', arguments: { path: 'old.ts' } }],
    };
    const oldToolResult: Message = {
      role: 'tool',
      content: bigContent,
      name: 'read_file',
      tool_call_id: 'old',
    };
    const recentUser: Message = { role: 'user', content: 'recent question' };

    const msgs = [sys, oldUser, oldAssistantToolCall, oldToolResult, recentUser];
    // Use a limit that fits sys + recentUser but not the old tool-call group
    const limit = tm.countMessagesTokens([sys, recentUser]) + 20;
    const result = tm.pruneMessages(msgs, limit);

    // The orphaned tool result must NOT appear without its assistant header
    const hasOrphanedTool = result.some(
      (m) => m.role === 'tool' && !result.some((a) => a.role === 'assistant' && a.tool_calls),
    );
    expect(hasOrphanedTool).toBe(false);

    // Recent user message should be present
    expect(result).toContainEqual(recentUser);
  });

  it('prunes oldest messages first when over limit', () => {
    const msgs = [sys, user, assistantText, { role: 'user' as const, content: 'follow up' }];
    // Limit fits only sys + last user
    const limit = tm.countMessagesTokens([sys, { role: 'user', content: 'follow up' }]) + 10;
    const result = tm.pruneMessages(msgs, limit);

    expect(result.some((m) => m.content === 'Hello')).toBe(false);
    expect(result.some((m) => m.content === 'follow up')).toBe(true);
  });
});
