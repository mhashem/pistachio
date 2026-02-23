/**
 * S50 — SDK types.
 *
 * Public types for the Pistachio Client SDK.
 * Re-exports server types and adds SDK-specific interfaces.
 */

// Re-export server types that SDK consumers need
export type {
  SessionInfo,
  CreateSessionRequest,
  SendMessageRequest,
  HitlResponse,
  SSEEventType,
  SSEEvent,
  HitlRequestEvent,
  ApiResponse,
} from '../server/types.js';

// ── SDK-specific types ──────────────────────────────────────────────────────

/** Options for creating a PistachioClient. */
export interface ClientOptions {
  /**
   * Base URL of the Pistachio server.
   * @default 'http://localhost:3141'
   */
  baseUrl?: string;

  /**
   * Custom fetch implementation (for local mode or testing).
   * When provided, all requests use this instead of global fetch.
   */
  fetch?: (request: Request) => Promise<Response>;

  /**
   * Request headers to include on every call (e.g., auth tokens).
   */
  headers?: Record<string, string>;
}

/** Parsed SSE event from the event stream. */
export interface ParsedSSEEvent {
  event: string;
  data: unknown;
  id?: string;
}

/** Options for sending a message. */
export interface SendOptions {
  /** AbortSignal for cancellation. */
  signal?: AbortSignal;
}

/** HITL request received from the event stream. */
export interface HitlRequest {
  sessionId: string;
  hitlId: string;
  toolName: string;
  args: unknown;
  message?: string;
}
