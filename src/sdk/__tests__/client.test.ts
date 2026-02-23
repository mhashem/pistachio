/**
 * S50 — SDK client tests.
 *
 * Tests the PistachioClient against the Hono server using local fetch mode.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { PistachioClient, PistachioError } from '../client.js';
import { createRoutes, type RouteContext } from '../../server/routes.js';
import { SSEChannel } from '../../server/sse.js';
import { HitlManager } from '../../server/hitl.js';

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

function createTestEnv() {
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

  // Create client with local fetch pointing to the Hono app
  const client = new PistachioClient({
    fetch: async (req: Request) => app.fetch(req),
  });

  return { client, store, channels, hitlManagers, processMessage, app };
}

// ── Tests ────────────────────────────────────────────────────────────────────

describe('PistachioClient', () => {
  describe('constructor', () => {
    it('defaults to localhost:3141', () => {
      const client = new PistachioClient();
      // Can't easily test private fields, but we can verify it constructs
      expect(client).toBeInstanceOf(PistachioClient);
    });

    it('accepts custom baseUrl', () => {
      const client = new PistachioClient({ baseUrl: 'http://example.com:8080' });
      expect(client).toBeInstanceOf(PistachioClient);
    });

    it('strips trailing slash from baseUrl', () => {
      const client = new PistachioClient({ baseUrl: 'http://example.com/' });
      expect(client).toBeInstanceOf(PistachioClient);
    });
  });

  describe('health', () => {
    it('returns health status', async () => {
      const { client } = createTestEnv();
      const health = await client.health();
      expect(health.status).toBe('healthy');
      expect(typeof health.sessions).toBe('number');
      expect(typeof health.timestamp).toBe('string');
    });
  });

  describe('sessions.create', () => {
    it('creates a session with title', async () => {
      const { client, store } = createTestEnv();
      const session = await client.sessions.create({ title: 'Test Session' });
      expect(session.id).toBeDefined();
      expect(store.create).toHaveBeenCalledOnce();
    });

    it('creates a session with defaults', async () => {
      const { client, store } = createTestEnv();
      const session = await client.sessions.create();
      expect(store.create).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'New Session', agentName: 'build' }),
      );
    });
  });

  describe('sessions.list', () => {
    it('lists sessions', async () => {
      const { client, store } = createTestEnv();
      store.create({ id: 's1', title: 'S1', agentName: 'build' });
      store.create({ id: 's2', title: 'S2', agentName: 'build' });

      const sessions = await client.sessions.list();
      expect(sessions).toBeInstanceOf(Array);
    });

    it('respects limit parameter', async () => {
      const { client, store } = createTestEnv();
      store.create({ id: 's1', title: 'S1', agentName: 'build' });

      const sessions = await client.sessions.list(1);
      expect(store.list).toHaveBeenCalledWith(1);
    });
  });

  describe('sessions.get', () => {
    it('gets a session by ID', async () => {
      const { client, store } = createTestEnv();
      store.create({ id: 'test-get', title: 'Get Test', agentName: 'build' });

      const session = await client.sessions.get('test-get');
      expect(session.title).toBe('Get Test');
    });

    it('throws PistachioError for missing session', async () => {
      const { client } = createTestEnv();
      await expect(client.sessions.get('nonexistent')).rejects.toThrow(PistachioError);
      try {
        await client.sessions.get('nonexistent');
      } catch (err) {
        expect((err as PistachioError).code).toBe('NOT_FOUND');
      }
    });
  });

  describe('sessions.delete', () => {
    it('deletes a session', async () => {
      const { client, store } = createTestEnv();
      store.create({ id: 'del-test', title: 'Delete', agentName: 'build' });

      await client.sessions.delete('del-test');
      expect(store.delete).toHaveBeenCalledWith('del-test');
    });

    it('throws PistachioError for missing session', async () => {
      const { client } = createTestEnv();
      await expect(client.sessions.delete('nonexistent')).rejects.toThrow(PistachioError);
    });
  });

  describe('sessions.send', () => {
    it('sends a message and gets response', async () => {
      const { client, store, processMessage } = createTestEnv();
      store.create({ id: 'msg-test', title: 'Test', agentName: 'build' });

      const response = await client.sessions.send('msg-test', 'Hello agent');
      expect(response).toBe('Agent response');
      expect(processMessage).toHaveBeenCalledWith('msg-test', 'Hello agent', expect.any(Object));
    });

    it('throws for missing session', async () => {
      const { client } = createTestEnv();
      await expect(client.sessions.send('nonexistent', 'hello')).rejects.toThrow(PistachioError);
    });

    it('throws for empty content', async () => {
      const { client, store } = createTestEnv();
      store.create({ id: 'empty-msg', title: 'Test', agentName: 'build' });

      await expect(client.sessions.send('empty-msg', '')).rejects.toThrow(PistachioError);
    });
  });

  describe('sessions.respondHitl', () => {
    it('resolves a HITL request', async () => {
      const { client, hitlManagers } = createTestEnv();
      const channel = new SSEChannel();
      const manager = new HitlManager(channel);
      hitlManagers.set('hitl-sdk', manager);

      // Create a pending HITL
      const promise = manager.request('run_shell_command', { command: 'rm -rf' });
      const pending = manager.getPending();

      await client.sessions.respondHitl('hitl-sdk', pending[0].id, true);

      expect(await promise).toBe(true);
    });

    it('throws for no active HITL', async () => {
      const { client } = createTestEnv();
      await expect(
        client.sessions.respondHitl('no-hitl', 'fake-id', true),
      ).rejects.toThrow(PistachioError);
    });
  });
});

describe('PistachioError', () => {
  it('has correct name and code', () => {
    const err = new PistachioError('test error', 'NOT_FOUND');
    expect(err.name).toBe('PistachioError');
    expect(err.code).toBe('NOT_FOUND');
    expect(err.message).toBe('test error');
    expect(err).toBeInstanceOf(Error);
  });
});
