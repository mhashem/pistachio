/**
 * S49 — Server routes tests.
 *
 * Tests the Hono REST API using the app.fetch() local mode pattern.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createRoutes, type RouteContext } from '../routes.js';
import { SSEChannel } from '../sse.js';
import { HitlManager } from '../hitl.js';

// ── Mock SessionStore ────────────────────────────────────────────────────────

function mockSessionStore() {
  const sessions = new Map<string, any>();
  const messages = new Map<string, any[]>();

  return {
    create: vi.fn((opts: { id: string; title: string; agentName: string }) => {
      sessions.set(opts.id, {
        id: opts.id,
        title: opts.title,
        agent_name: opts.agentName,
        status: 'active',
        message_count: 0,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      });
    }),
    get: vi.fn((id: string) => sessions.get(id) ?? null),
    list: vi.fn((limit: number) => Array.from(sessions.values()).slice(0, limit || 20)),
    delete: vi.fn((id: string) => sessions.delete(id)),
    getMessages: vi.fn((id: string) => messages.get(id) ?? []),
    addMessage: vi.fn(),
    addMessages: vi.fn(),
    updateStatus: vi.fn(),
    updateTitle: vi.fn(),
    countMessages: vi.fn(() => 0),
    replaceMessages: vi.fn(),
    close: vi.fn(),
    generateTitle: vi.fn((text: string) => text.slice(0, 50)),
  };
}

// ── Test helpers ─────────────────────────────────────────────────────────────

function createTestApp() {
  const store = mockSessionStore();
  const channels = new Map<string, SSEChannel>();
  const hitlManagers = new Map<string, HitlManager>();
  const processMessage = vi.fn(async () => 'Agent response');

  const ctx: RouteContext = {
    sessionStore: store as any,
    channels,
    hitlManagers,
    processMessage,
  };

  const app = createRoutes(ctx);

  return { app, store, channels, hitlManagers, processMessage };
}

async function fetchJSON(app: any, path: string, init?: RequestInit) {
  const res = await app.fetch(new Request(`http://localhost${path}`, init));
  const body = await res.json();
  return { status: res.status, body };
}

// ── Tests ────────────────────────────────────────────────────────────────────

describe('Health endpoint', () => {
  it('GET /api/health returns ok', async () => {
    const { app } = createTestApp();
    const { status, body } = await fetchJSON(app, '/api/health');
    expect(status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.data.status).toBe('healthy');
  });
});

describe('Sessions CRUD', () => {
  it('POST /api/sessions creates a session', async () => {
    const { app, store } = createTestApp();
    const { status, body } = await fetchJSON(app, '/api/sessions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Test Session' }),
    });
    expect(status).toBe(201);
    expect(body.ok).toBe(true);
    expect(store.create).toHaveBeenCalledOnce();
  });

  it('POST /api/sessions with empty body uses defaults', async () => {
    const { app, store } = createTestApp();
    const { status, body } = await fetchJSON(app, '/api/sessions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    expect(status).toBe(201);
    expect(store.create).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'New Session', agentName: 'build' }),
    );
  });

  it('GET /api/sessions lists sessions', async () => {
    const { app, store } = createTestApp();
    // Create a session first
    store.create({ id: 'test-1', title: 'Test', agentName: 'build' });

    const { status, body } = await fetchJSON(app, '/api/sessions');
    expect(status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.data).toBeInstanceOf(Array);
  });

  it('GET /api/sessions/:id returns session details', async () => {
    const { app, store } = createTestApp();
    store.create({ id: 'test-1', title: 'Test', agentName: 'build' });

    const { status, body } = await fetchJSON(app, '/api/sessions/test-1');
    expect(status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.data.title).toBe('Test');
  });

  it('GET /api/sessions/:id returns 404 for missing session', async () => {
    const { app } = createTestApp();
    const { status, body } = await fetchJSON(app, '/api/sessions/nonexistent');
    expect(status).toBe(404);
    expect(body.ok).toBe(false);
  });

  it('DELETE /api/sessions/:id deletes a session', async () => {
    const { app, store } = createTestApp();
    store.create({ id: 'test-del', title: 'Delete Me', agentName: 'build' });

    const { status, body } = await fetchJSON(app, '/api/sessions/test-del', {
      method: 'DELETE',
    });
    expect(status).toBe(200);
    expect(body.ok).toBe(true);
    expect(store.delete).toHaveBeenCalledWith('test-del');
  });

  it('DELETE /api/sessions/:id returns 404 for missing session', async () => {
    const { app } = createTestApp();
    const { status } = await fetchJSON(app, '/api/sessions/nonexistent', {
      method: 'DELETE',
    });
    expect(status).toBe(404);
  });
});

describe('Messages', () => {
  it('POST /api/sessions/:id/messages processes message', async () => {
    const { app, store, processMessage } = createTestApp();
    store.create({ id: 'msg-test', title: 'Test', agentName: 'build' });

    const { status, body } = await fetchJSON(app, '/api/sessions/msg-test/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: 'Hello agent' }),
    });

    expect(status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.data.response).toBe('Agent response');
    expect(processMessage).toHaveBeenCalledWith('msg-test', 'Hello agent', expect.any(Object));
  });

  it('POST /api/sessions/:id/messages returns 400 for empty content', async () => {
    const { app, store } = createTestApp();
    store.create({ id: 'msg-empty', title: 'Test', agentName: 'build' });

    const { status, body } = await fetchJSON(app, '/api/sessions/msg-empty/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: '' }),
    });

    expect(status).toBe(400);
    expect(body.ok).toBe(false);
  });

  it('POST /api/sessions/:id/messages returns 404 for missing session', async () => {
    const { app } = createTestApp();
    const { status } = await fetchJSON(app, '/api/sessions/nonexistent/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: 'test' }),
    });
    expect(status).toBe(404);
  });
});

describe('HITL', () => {
  it('POST /api/sessions/:id/hitl resolves pending request', async () => {
    const { app, hitlManagers } = createTestApp();
    const channel = new SSEChannel();
    const manager = new HitlManager(channel);
    hitlManagers.set('hitl-test', manager);

    // Create a pending HITL
    const promise = manager.request('run_shell_command', { command: 'rm -rf' });
    const pending = manager.getPending();

    const { status, body } = await fetchJSON(app, '/api/sessions/hitl-test/hitl', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ hitlId: pending[0].id, approved: true }),
    });

    expect(status).toBe(200);
    expect(body.ok).toBe(true);
    expect(await promise).toBe(true);
  });

  it('POST /api/sessions/:id/hitl returns 404 for no active HITL', async () => {
    const { app } = createTestApp();
    const { status } = await fetchJSON(app, '/api/sessions/no-hitl/hitl', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ hitlId: 'test', approved: true }),
    });
    expect(status).toBe(404);
  });

  it('POST /api/sessions/:id/hitl returns 400 without hitlId', async () => {
    const { app, hitlManagers } = createTestApp();
    const channel = new SSEChannel();
    hitlManagers.set('hitl-noid', new HitlManager(channel));

    const { status, body } = await fetchJSON(app, '/api/sessions/hitl-noid/hitl', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ approved: true }),
    });
    expect(status).toBe(400);
    expect(body.error).toContain('hitlId');
  });
});
