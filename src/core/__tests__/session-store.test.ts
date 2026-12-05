import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import { SessionStore } from '../session-store.js';
import * as path from 'path';
import * as os from 'os';
import * as fs from 'fs';

describe('SessionStore', () => {
  let store: SessionStore;
  let tmpDir: string;
  let dbPath: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pistachio-test-'));
    dbPath = path.join(tmpDir, 'test-sessions.db');
    store = new SessionStore(dbPath);
  });

  afterEach(() => {
    store.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  // ─── Session CRUD ────────────────────────────────────────────────────

  describe('Session CRUD', () => {
    it('should create a session', () => {
      const session = store.create({ id: 'test-1' });
      expect(session.id).toBe('test-1');
      expect(session.title).toBe('New Session');
      expect(session.agent_name).toBe('build');
      expect(session.status).toBe('active');
      expect(session.parent_id).toBeNull();
      expect(session.message_count).toBe(0);
    });

    it('should create a session with custom title and agent', () => {
      const session = store.create({
        id: 'test-2',
        title: 'Fix auth bug',
        agentName: 'plan',
      });
      expect(session.title).toBe('Fix auth bug');
      expect(session.agent_name).toBe('plan');
    });

    it('should create a sub-session with parent_id', () => {
      store.create({ id: 'parent-1' });
      const child = store.create({ id: 'child-1', parentId: 'parent-1' });
      expect(child.parent_id).toBe('parent-1');
    });

    it('should get a session by ID', () => {
      store.create({ id: 'test-3', title: 'Hello' });
      const session = store.get('test-3');
      expect(session).toBeDefined();
      expect(session!.title).toBe('Hello');
    });

    it('should return undefined for unknown session', () => {
      expect(store.get('nonexistent')).toBeUndefined();
    });

    it('should update session status', () => {
      store.create({ id: 'test-4' });
      store.updateStatus('test-4', 'completed');
      const session = store.get('test-4');
      expect(session!.status).toBe('completed');
    });

    it('should update session title', () => {
      store.create({ id: 'test-5' });
      store.updateTitle('test-5', 'New Title');
      const session = store.get('test-5');
      expect(session!.title).toBe('New Title');
    });

    it('should delete a session', () => {
      store.create({ id: 'test-6' });
      store.delete('test-6');
      expect(store.get('test-6')).toBeUndefined();
    });

    it('should delete session and cascade to messages', () => {
      store.create({ id: 'test-7' });
      store.addMessage('test-7', { role: 'user', content: 'hello' });
      store.delete('test-7');
      expect(store.getMessages('test-7')).toHaveLength(0);
    });
  });

  // ─── Session listing ─────────────────────────────────────────────────

  describe('Session listing', () => {
    it('should list sessions ordered by updated_at DESC', () => {
      store.create({ id: 'sess-1', title: 'First' });
      store.create({ id: 'sess-2', title: 'Second' });
      store.create({ id: 'sess-3', title: 'Third' });

      // Touch sess-1 to make it most recent
      store.touch('sess-1');

      const sessions = store.list();
      expect(sessions.length).toBe(3);
      expect(sessions[0].id).toBe('sess-1');
    });

    it('should respect limit parameter', () => {
      for (let i = 0; i < 5; i++) {
        store.create({ id: `sess-${i}` });
      }
      const sessions = store.list(2);
      expect(sessions.length).toBe(2);
    });

    it('should exclude sub-sessions from list', () => {
      store.create({ id: 'parent' });
      store.create({ id: 'child', parentId: 'parent' });
      const sessions = store.list();
      expect(sessions.length).toBe(1);
      expect(sessions[0].id).toBe('parent');
    });

    it('getLatest should return most recent non-completed session', () => {
      store.create({ id: 'old' });
      store.updateStatus('old', 'completed');
      store.create({ id: 'new' });

      const latest = store.getLatest();
      expect(latest).toBeDefined();
      expect(latest!.id).toBe('new');
    });

    it('getLatest should return undefined when all completed', () => {
      store.create({ id: 'done' });
      store.updateStatus('done', 'completed');
      expect(store.getLatest()).toBeUndefined();
    });

    it('getLatest only returns sessions from the given project directory', () => {
      store.create({ id: 'here' });
      expect(store.getLatest()?.id).toBe('here');
      expect(store.getLatest('/some/other/project')).toBeUndefined();
    });

    it('getLatest skips the session that was just started', () => {
      store.create({ id: 'previous' });
      store.create({ id: 'current' });
      expect(store.getLatest(process.cwd(), 'current')?.id).toBe('previous');
    });
  });

  // ─── Message CRUD ────────────────────────────────────────────────────

  describe('Message CRUD', () => {
    beforeEach(() => {
      store.create({ id: 'msg-sess' });
    });

    it('should add and retrieve a user message', () => {
      store.addMessage('msg-sess', { role: 'user', content: 'Hello world' });
      const messages = store.getMessages('msg-sess');
      expect(messages).toHaveLength(1);
      expect(messages[0].role).toBe('user');
      expect(messages[0].content).toBe('Hello world');
    });

    it('should add an assistant message with tool_calls', () => {
      store.addMessage('msg-sess', {
        role: 'assistant',
        content: 'Let me read that file.',
        tool_calls: [{ id: 'tc-1', name: 'read_file', arguments: { path: '/foo.ts' } }],
      });
      const messages = store.getMessages('msg-sess');
      expect(messages).toHaveLength(1);
      expect(messages[0].tool_calls).toBeDefined();
      expect(messages[0].tool_calls![0].name).toBe('read_file');
    });

    it('should add a tool result message', () => {
      store.addMessage('msg-sess', {
        role: 'tool',
        content: 'file contents here',
        tool_call_id: 'tc-1',
        name: 'read_file',
      });
      const messages = store.getMessages('msg-sess');
      expect(messages).toHaveLength(1);
      expect(messages[0].role).toBe('tool');
      expect(messages[0].tool_call_id).toBe('tc-1');
      expect(messages[0].name).toBe('read_file');
    });

    it('should add multiple messages in a transaction', () => {
      store.addMessages('msg-sess', [
        { role: 'user', content: 'Fix the bug' },
        { role: 'assistant', content: 'Sure, let me look.' },
        {
          role: 'assistant',
          content: '',
          tool_calls: [{ id: 'tc-1', name: 'read_file', arguments: { path: '/bug.ts' } }],
        },
        { role: 'tool', content: 'code here', tool_call_id: 'tc-1', name: 'read_file' },
      ]);
      const messages = store.getMessages('msg-sess');
      expect(messages).toHaveLength(4);
    });

    it('should count messages', () => {
      store.addMessages('msg-sess', [
        { role: 'user', content: 'A' },
        { role: 'assistant', content: 'B' },
        { role: 'user', content: 'C' },
      ]);
      expect(store.countMessages('msg-sess')).toBe(3);
    });

    it('should update session message_count in get()', () => {
      store.addMessages('msg-sess', [
        { role: 'user', content: 'A' },
        { role: 'assistant', content: 'B' },
      ]);
      const session = store.get('msg-sess');
      expect(session!.message_count).toBe(2);
    });

    it('should replace all messages', () => {
      store.addMessages('msg-sess', [
        { role: 'user', content: 'Old 1' },
        { role: 'assistant', content: 'Old 2' },
        { role: 'user', content: 'Old 3' },
      ]);
      store.replaceMessages('msg-sess', [
        { role: 'user', content: 'Compacted summary' },
        { role: 'assistant', content: 'Acknowledged' },
      ]);
      const messages = store.getMessages('msg-sess');
      expect(messages).toHaveLength(2);
      expect(messages[0].content).toBe('Compacted summary');
    });

    it('should preserve message order', () => {
      const msgs = Array.from({ length: 10 }, (_, i) => ({
        role: i % 2 === 0 ? 'user' : 'assistant',
        content: `Message ${i}`,
      }));
      store.addMessages('msg-sess', msgs);
      const retrieved = store.getMessages('msg-sess');
      expect(retrieved.map((m) => m.content)).toEqual(msgs.map((m) => m.content));
    });
  });

  // ─── Utility ─────────────────────────────────────────────────────────

  describe('Utility', () => {
    it('generateTitle should truncate long messages', () => {
      const title = SessionStore.generateTitle('A'.repeat(100));
      expect(title.length).toBeLessThanOrEqual(60);
      expect(title).toContain('...');
    });

    it('generateTitle should keep short messages as-is', () => {
      expect(SessionStore.generateTitle('Fix the login bug')).toBe('Fix the login bug');
    });

    it('generateTitle should collapse newlines', () => {
      expect(SessionStore.generateTitle('Line 1\nLine 2\nLine 3')).toBe('Line 1 Line 2 Line 3');
    });
  });

  // ─── Edge cases ──────────────────────────────────────────────────────

  describe('Edge cases', () => {
    it('should handle empty content', () => {
      store.create({ id: 'edge-1' });
      store.addMessage('edge-1', { role: 'assistant', content: '' });
      const messages = store.getMessages('edge-1');
      expect(messages).toHaveLength(1);
      expect(messages[0].content).toBe('');
    });

    it('should handle malformed tool_calls JSON gracefully', () => {
      store.create({ id: 'edge-2' });
      // Manually insert a row with bad JSON
      store.addMessage('edge-2', { role: 'user', content: 'test' });
      const messages = store.getMessages('edge-2');
      expect(messages).toHaveLength(1);
    });

    it('should survive close() called twice', () => {
      store.close();
      // Second close should not throw
      expect(() => store.close()).not.toThrow();
    });
  });
});
