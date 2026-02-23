/**
 * S49 — HITL (Human-in-the-Loop) manager for server mode.
 *
 * When a tool requires approval in server mode, the HITL manager:
 * 1. Emits an `hitl.request` SSE event with tool details
 * 2. Creates a pending promise
 * 3. Waits for the client to POST /sessions/:id/hitl with { approved: boolean }
 * 4. Resolves the promise, unblocking the tool execution
 */

import { SSEChannel } from './sse.js';
import type { HitlRequestEvent } from './types.js';

interface PendingHitl {
  resolve: (approved: boolean) => void;
  toolName: string;
  createdAt: number;
}

/** Default timeout for HITL requests (5 minutes). */
const HITL_TIMEOUT_MS = 5 * 60 * 1000;

export class HitlManager {
  private pending = new Map<string, PendingHitl>();
  private counter = 0;

  constructor(private channel: SSEChannel) {}

  /**
   * Request HITL approval. Emits an SSE event and returns a promise
   * that resolves when the user responds via the API.
   */
  async request(toolName: string, args: unknown, message?: string): Promise<boolean> {
    const id = `hitl-${++this.counter}-${Date.now()}`;

    return new Promise<boolean>((resolve) => {
      const timeout = setTimeout(() => {
        this.pending.delete(id);
        resolve(false); // Auto-deny on timeout
      }, HITL_TIMEOUT_MS);

      this.pending.set(id, {
        resolve: (approved: boolean) => {
          clearTimeout(timeout);
          this.pending.delete(id);
          resolve(approved);
        },
        toolName,
        createdAt: Date.now(),
      });

      // Emit SSE event to notify connected clients
      const event: HitlRequestEvent = { id, toolName, args, message };
      this.channel.emit('hitl.request', event);
    });
  }

  /**
   * Resolve a pending HITL request (called when client POSTs approval).
   * Returns true if the request existed and was resolved.
   */
  resolve(hitlId: string, approved: boolean): boolean {
    const pending = this.pending.get(hitlId);
    if (!pending) return false;
    pending.resolve(approved);
    this.channel.emit('hitl.resolved', { id: hitlId, approved });
    return true;
  }

  /** Get all pending HITL requests. */
  getPending(): Array<{ id: string; toolName: string; createdAt: number }> {
    return Array.from(this.pending.entries()).map(([id, p]) => ({
      id,
      toolName: p.toolName,
      createdAt: p.createdAt,
    }));
  }

  /** Clear all pending requests (e.g. on session close). */
  clear(): void {
    for (const [, p] of this.pending) {
      p.resolve(false);
    }
    this.pending.clear();
  }
}
