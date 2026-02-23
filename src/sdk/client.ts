/**
 * S50 — Pistachio Client SDK.
 *
 * TypeScript client for the Pistachio server REST + SSE API.
 * Works in both remote mode (HTTP) and local mode (direct fetch).
 *
 * @example Remote mode
 * ```ts
 * const client = new PistachioClient({ baseUrl: 'http://localhost:3141' });
 * const session = await client.sessions.create({ title: 'My Session' });
 * const response = await client.sessions.send(session.id, 'Hello');
 * ```
 *
 * @example Local mode (in-process)
 * ```ts
 * const server = new PistachioServer(options);
 * const client = new PistachioClient({ fetch: (req) => server.fetch(req) });
 * ```
 */

import type { ClientOptions, ParsedSSEEvent, SendOptions } from './types.js';
import type { ApiResponse, SessionInfo, CreateSessionRequest } from '../server/types.js';

export class PistachioClient {
  private baseUrl: string;
  private fetchFn: (request: Request) => Promise<Response>;
  private headers: Record<string, string>;
  readonly sessions: SessionsAPI;

  constructor(options: ClientOptions = {}) {
    this.baseUrl = (options.baseUrl ?? 'http://localhost:3141').replace(/\/$/, '');
    this.fetchFn = options.fetch ?? globalThis.fetch.bind(globalThis);
    this.headers = options.headers ?? {};
    this.sessions = new SessionsAPI(this);
  }

  /** Health check. */
  async health(): Promise<{ status: string; sessions: number; timestamp: string }> {
    const res =
      await this.json<ApiResponse<{ status: string; sessions: number; timestamp: string }>>(
        '/api/health',
      );
    if (!res.ok || !res.data) {
      throw new PistachioError(res.error ?? 'Health check failed', 'HEALTH_FAILED');
    }
    return res.data;
  }

  /** Connect to an SSE event stream for a session. */
  async *streamEvents(sessionId: string, opts?: SendOptions): AsyncGenerator<ParsedSSEEvent> {
    const url = `${this.baseUrl}/api/sessions/${sessionId}/events`;
    const request = new Request(url, {
      headers: { ...this.headers, Accept: 'text/event-stream' },
      signal: opts?.signal,
    });

    const response = await this.fetchFn(request);
    if (!response.ok) {
      throw new PistachioError(`SSE connection failed: ${response.status}`, 'SSE_FAILED');
    }

    const body = response.body;
    if (!body) {
      throw new PistachioError('No response body for SSE stream', 'SSE_FAILED');
    }

    yield* this.parseSSEStream(body);
  }

  // ── Internal (package-visible for SessionsAPI) ──────────────────────────────

  /** @internal */
  async json<T>(path: string, init?: RequestInit & { signal?: AbortSignal }): Promise<T> {
    const url = `${this.baseUrl}${path}`;
    const request = new Request(url, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...this.headers,
        ...(init?.headers as Record<string, string> | undefined),
      },
    });

    const response = await this.fetchFn(request);
    return response.json() as Promise<T>;
  }

  private async *parseSSEStream(body: ReadableStream<Uint8Array>): AsyncGenerator<ParsedSSEEvent> {
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });

        // Split on double newlines (SSE event delimiter)
        const parts = buffer.split('\n\n');
        buffer = parts.pop() ?? '';

        for (const part of parts) {
          const trimmed = part.trim();
          if (!trimmed || trimmed.startsWith(':')) continue;

          const event = parseSSEEvent(trimmed);
          if (event) yield event;
        }
      }

      if (buffer.trim()) {
        const event = parseSSEEvent(buffer.trim());
        if (event) yield event;
      }
    } finally {
      reader.releaseLock();
    }
  }
}

// ── Sessions API ──────────────────────────────────────────────────────────────

class SessionsAPI {
  constructor(private client: PistachioClient) {}

  /** Create a new session. */
  async create(opts?: CreateSessionRequest): Promise<SessionInfo> {
    const res = await this.client.json<ApiResponse<SessionInfo>>('/api/sessions', {
      method: 'POST',
      body: JSON.stringify(opts ?? {}),
    });
    if (!res.ok || !res.data) {
      throw new PistachioError(res.error ?? 'Failed to create session', 'CREATE_FAILED');
    }
    return res.data;
  }

  /** List recent sessions. */
  async list(limit?: number): Promise<SessionInfo[]> {
    const query = limit ? `?limit=${limit}` : '';
    const res = await this.client.json<ApiResponse<SessionInfo[]>>(`/api/sessions${query}`);
    if (!res.ok || !res.data) {
      throw new PistachioError(res.error ?? 'Failed to list sessions', 'LIST_FAILED');
    }
    return res.data;
  }

  /** Get a session by ID (includes messages). */
  async get(id: string): Promise<SessionInfo & { messages?: unknown[] }> {
    const res = await this.client.json<ApiResponse<SessionInfo & { messages?: unknown[] }>>(
      `/api/sessions/${id}`,
    );
    if (!res.ok || !res.data) {
      throw new PistachioError(res.error ?? 'Session not found', 'NOT_FOUND');
    }
    return res.data;
  }

  /** Delete a session. */
  async delete(id: string): Promise<void> {
    const res = await this.client.json<ApiResponse>(`/api/sessions/${id}`, { method: 'DELETE' });
    if (!res.ok) {
      throw new PistachioError(res.error ?? 'Failed to delete session', 'DELETE_FAILED');
    }
  }

  /** Send a message and get the response (non-streaming). */
  async send(id: string, content: string): Promise<string> {
    const res = await this.client.json<ApiResponse<{ response: string }>>(
      `/api/sessions/${id}/messages`,
      { method: 'POST', body: JSON.stringify({ content }) },
    );
    if (!res.ok || !res.data) {
      throw new PistachioError(res.error ?? 'Failed to send message', 'SEND_FAILED');
    }
    return res.data.response;
  }

  /** Subscribe to SSE events for a session. */
  streamEvents(id: string, opts?: SendOptions): AsyncGenerator<ParsedSSEEvent> {
    return this.client.streamEvents(id, opts);
  }

  /** Respond to a HITL approval request. */
  async respondHitl(id: string, hitlId: string, approved: boolean): Promise<void> {
    const res = await this.client.json<ApiResponse>(`/api/sessions/${id}/hitl`, {
      method: 'POST',
      body: JSON.stringify({ hitlId, approved }),
    });
    if (!res.ok) {
      throw new PistachioError(res.error ?? 'HITL response failed', 'HITL_FAILED');
    }
  }
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function parseSSEEvent(raw: string): ParsedSSEEvent | null {
  let eventType = 'message';
  let data = '';
  let id: string | undefined;

  for (const line of raw.split('\n')) {
    if (line.startsWith('event: ')) {
      eventType = line.slice(7).trim();
    } else if (line.startsWith('data: ')) {
      data += (data ? '\n' : '') + line.slice(6);
    } else if (line.startsWith('id: ')) {
      id = line.slice(4).trim();
    }
  }

  if (!data) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(data);
  } catch {
    parsed = data;
  }

  return { event: eventType, data: parsed, ...(id ? { id } : {}) };
}

// ── Error class ───────────────────────────────────────────────────────────────

export type PistachioErrorCode =
  | 'CREATE_FAILED'
  | 'LIST_FAILED'
  | 'NOT_FOUND'
  | 'DELETE_FAILED'
  | 'SEND_FAILED'
  | 'HITL_FAILED'
  | 'SSE_FAILED'
  | 'HEALTH_FAILED';

export class PistachioError extends Error {
  constructor(
    message: string,
    public readonly code: PistachioErrorCode,
  ) {
    super(message);
    this.name = 'PistachioError';
  }
}
