/**
 * S49 — SSE (Server-Sent Events) channel.
 *
 * Each active session has an SSEChannel that manages connected clients
 * and broadcasts agent events in real-time.
 */

import type { SSEEventType } from './types.js';

export class SSEChannel {
  private clients: Set<(event: string) => void> = new Set();
  private closed = false;

  /** Register a listener. Returns an unsubscribe function. */
  subscribe(listener: (event: string) => void): () => void {
    this.clients.add(listener);
    return () => {
      this.clients.delete(listener);
    };
  }

  /** Broadcast an SSE event to all connected clients. */
  emit(type: SSEEventType, data: unknown): void {
    if (this.closed) return;
    const payload = `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const client of this.clients) {
      try {
        client(payload);
      } catch {
        this.clients.delete(client);
      }
    }
  }

  /** Number of connected clients. */
  get clientCount(): number {
    return this.clients.size;
  }

  /** Close the channel — disconnects all clients. */
  close(): void {
    this.closed = true;
    this.clients.clear();
  }
}
