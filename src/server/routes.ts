/**
 * S49 — Server routes.
 *
 * Hono-based REST API + SSE endpoints for the Pistachio server.
 *
 * Routes:
 *   POST   /api/sessions              — Create a new session
 *   GET    /api/sessions              — List sessions
 *   GET    /api/sessions/:id          — Get session details
 *   DELETE /api/sessions/:id          — Delete a session
 *   POST   /api/sessions/:id/messages — Send a message (triggers agent)
 *   GET    /api/sessions/:id/events   — SSE event stream
 *   POST   /api/sessions/:id/hitl     — Respond to HITL approval request
 *   GET    /api/health                — Health check
 */

import { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import type { SessionStore } from '../core/session-store.js';
import type { SSEChannel } from './sse.js';
import type { HitlManager } from './hitl.js';
import type {
  ApiResponse,
  CreateSessionRequest,
  SendMessageRequest,
  SessionInfo,
  HitlResponse,
} from './types.js';

export interface RouteContext {
  sessionStore: SessionStore;
  /** Map of active session channels — keyed by session ID. */
  channels: Map<string, SSEChannel>;
  /** Map of active HITL managers — keyed by session ID. */
  hitlManagers: Map<string, HitlManager>;
  /** Callback to process a user message through the agent pipeline. */
  processMessage: (sessionId: string, content: string, channel: SSEChannel) => Promise<string>;
}

export function createRoutes(ctx: RouteContext): Hono {
  const app = new Hono();

  // ── Health ─────────────────────────────────────────────────────────────────

  app.get('/api/health', (c) => {
    return c.json<ApiResponse>({
      ok: true,
      data: {
        status: 'healthy',
        sessions: ctx.sessionStore.list(0).length,
        timestamp: new Date().toISOString(),
      },
    });
  });

  // ── Sessions CRUD ──────────────────────────────────────────────────────────

  app.post('/api/sessions', async (c) => {
    try {
      const body: CreateSessionRequest = await c.req
        .json<CreateSessionRequest>()
        .catch(() => ({ title: undefined, agentName: undefined }));
      const id = `sess-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      ctx.sessionStore.create({
        id,
        title: body.title ?? 'New Session',
        agentName: body.agentName ?? 'build',
      });

      const session = ctx.sessionStore.get(id);
      return c.json<ApiResponse<SessionInfo>>(
        {
          ok: true,
          data: session ? mapSession(session) : undefined,
        },
        201,
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      return c.json<ApiResponse>({ ok: false, error: msg }, 500);
    }
  });

  app.get('/api/sessions', (c) => {
    try {
      const limit = Number(c.req.query('limit') ?? 20);
      const sessions = ctx.sessionStore.list(limit);
      return c.json<ApiResponse<SessionInfo[]>>({
        ok: true,
        data: sessions.map(mapSession),
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      return c.json<ApiResponse>({ ok: false, error: msg }, 500);
    }
  });

  app.get('/api/sessions/:id', (c) => {
    const id = c.req.param('id');
    const session = ctx.sessionStore.get(id);
    if (!session) {
      return c.json<ApiResponse>({ ok: false, error: 'Session not found' }, 404);
    }
    const messages = ctx.sessionStore.getMessages(id);
    return c.json<ApiResponse>({
      ok: true,
      data: { ...mapSession(session), messages },
    });
  });

  app.delete('/api/sessions/:id', (c) => {
    const id = c.req.param('id');
    const session = ctx.sessionStore.get(id);
    if (!session) {
      return c.json<ApiResponse>({ ok: false, error: 'Session not found' }, 404);
    }
    ctx.sessionStore.delete(id);
    // Cleanup channel and HITL manager
    ctx.channels.get(id)?.close();
    ctx.channels.delete(id);
    ctx.hitlManagers.get(id)?.clear();
    ctx.hitlManagers.delete(id);
    return c.json<ApiResponse>({ ok: true });
  });

  // ── Messages ───────────────────────────────────────────────────────────────

  app.post('/api/sessions/:id/messages', async (c) => {
    const id = c.req.param('id');
    const session = ctx.sessionStore.get(id);
    if (!session) {
      return c.json<ApiResponse>({ ok: false, error: 'Session not found' }, 404);
    }

    try {
      const body = await c.req.json<SendMessageRequest>();
      if (!body.content?.trim()) {
        return c.json<ApiResponse>({ ok: false, error: 'Message content required' }, 400);
      }

      // Get or create SSE channel for this session
      let channel = ctx.channels.get(id);
      if (!channel) {
        const { SSEChannel: SSEChannelClass } = await import('./sse.js');
        channel = new SSEChannelClass();
        ctx.channels.set(id, channel);
      }

      // Process the message through the agent
      const response = await ctx.processMessage(id, body.content, channel);

      return c.json<ApiResponse>({
        ok: true,
        data: { response },
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      return c.json<ApiResponse>({ ok: false, error: msg }, 500);
    }
  });

  // ── SSE Event Stream ───────────────────────────────────────────────────────

  app.get('/api/sessions/:id/events', (c) => {
    const id = c.req.param('id');
    const session = ctx.sessionStore.get(id);
    if (!session) {
      return c.json<ApiResponse>({ ok: false, error: 'Session not found' }, 404);
    }

    return streamSSE(c, async (stream) => {
      // Get or create channel
      let channel = ctx.channels.get(id);
      if (!channel) {
        const { SSEChannel: SSEChannelClass } = await import('./sse.js');
        channel = new SSEChannelClass();
        ctx.channels.set(id, channel);
      }

      // Subscribe to events
      const unsubscribe = channel.subscribe((event: string) => {
        stream.write(event);
      });

      // Send initial connection event
      await stream.writeSSE({
        event: 'session.status',
        data: JSON.stringify({ sessionId: id, status: 'connected' }),
      });

      // Keep the connection alive with heartbeats
      const heartbeat = setInterval(() => {
        stream.write(': heartbeat\n\n');
      }, 30000);

      // Wait for disconnect
      try {
        await new Promise<void>((resolve) => {
          stream.onAbort(() => resolve());
        });
      } finally {
        clearInterval(heartbeat);
        unsubscribe();
      }
    });
  });

  // ── HITL Approval ──────────────────────────────────────────────────────────

  app.post('/api/sessions/:id/hitl', async (c) => {
    const id = c.req.param('id');
    const manager = ctx.hitlManagers.get(id);
    if (!manager) {
      return c.json<ApiResponse>({ ok: false, error: 'No active HITL for this session' }, 404);
    }

    try {
      const body = await c.req.json<HitlResponse & { hitlId: string }>();
      if (!body.hitlId) {
        return c.json<ApiResponse>({ ok: false, error: 'hitlId required' }, 400);
      }
      const resolved = manager.resolve(body.hitlId, body.approved);
      if (!resolved) {
        return c.json<ApiResponse>(
          { ok: false, error: 'HITL request not found or already resolved' },
          404,
        );
      }
      return c.json<ApiResponse>({ ok: true });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      return c.json<ApiResponse>({ ok: false, error: msg }, 500);
    }
  });

  return app;
}

// ── Helpers ──────────────────────────────────────────────────────────────────

function mapSession(s: any): SessionInfo {
  return {
    id: s.id,
    title: s.title,
    agentName: s.agent_name ?? 'build',
    status: s.status ?? 'active',
    messageCount: s.message_count ?? 0,
    createdAt: s.created_at,
    updatedAt: s.updated_at,
  };
}
