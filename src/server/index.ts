/**
 * S49 — Pistachio Server.
 *
 * Provides two modes:
 * 1. **Local mode** (default `pistachio chat`): Server runs in-process,
 *    CLI calls via direct function invocation (no network).
 * 2. **Remote mode** (`pistachio serve`): Server binds to a port,
 *    clients connect via HTTP.
 *
 * The server wraps the AgentCoreV2 pipeline with a REST + SSE API.
 */

import { Hono } from 'hono';
import { serve as honoServe } from '@hono/node-server';
import type { SessionStore } from '../core/session-store.js';
import { SSEChannel } from './sse.js';
import { HitlManager } from './hitl.js';
import { createRoutes, type RouteContext } from './routes.js';
import { logger } from '../core/logger.js';

export interface PistachioServerOptions {
  sessionStore: SessionStore;
  /** Callback to process a user message through the agent. */
  processMessage: (sessionId: string, content: string, channel: SSEChannel) => Promise<string>;
}

export class PistachioServer {
  private app: Hono;
  private channels = new Map<string, SSEChannel>();
  private hitlManagers = new Map<string, HitlManager>();
  private server: ReturnType<typeof honoServe> | null = null;

  constructor(private options: PistachioServerOptions) {
    const ctx: RouteContext = {
      sessionStore: options.sessionStore,
      channels: this.channels,
      hitlManagers: this.hitlManagers,
      processMessage: options.processMessage,
    };

    this.app = createRoutes(ctx);
  }

  /** Get the Hono app instance — used for local mode (direct fetch). */
  getApp(): Hono {
    return this.app;
  }

  /** Get or create an SSE channel for a session. */
  getChannel(sessionId: string): SSEChannel {
    let channel = this.channels.get(sessionId);
    if (!channel) {
      channel = new SSEChannel();
      this.channels.set(sessionId, channel);
    }
    return channel;
  }

  /** Get or create a HITL manager for a session. */
  getHitlManager(sessionId: string): HitlManager {
    let manager = this.hitlManagers.get(sessionId);
    if (!manager) {
      const channel = this.getChannel(sessionId);
      manager = new HitlManager(channel);
      this.hitlManagers.set(sessionId, manager);
    }
    return manager;
  }

  /**
   * Start the server in remote mode (binds to a port).
   * Returns a handle to close the server.
   */
  listen(port: number = 3141): { port: number; close: () => void } {
    this.server = honoServe({
      fetch: this.app.fetch,
      port,
    });

    logger.info(`Pistachio server listening on port ${port}`);

    return {
      port,
      close: () => {
        if (this.server) {
          this.server.close();
          this.server = null;
        }
        // Cleanup all channels and HITL managers
        for (const channel of this.channels.values()) {
          channel.close();
        }
        this.channels.clear();
        for (const manager of this.hitlManagers.values()) {
          manager.clear();
        }
        this.hitlManagers.clear();
        logger.info('Pistachio server stopped');
      },
    };
  }

  /**
   * Process a request in local mode (no network).
   * Used by the CLI client for in-process communication.
   */
  async fetch(request: Request): Promise<Response> {
    return this.app.fetch(request);
  }
}

export { SSEChannel } from './sse.js';
export { HitlManager } from './hitl.js';
export type {
  SSEEventType,
  SSEEvent,
  HitlRequestEvent,
  ApiResponse,
  SessionInfo,
} from './types.js';
