/**
 * S49 — Server types.
 *
 * Shared types for REST API requests/responses and SSE events.
 */

// ── Sessions ─────────────────────────────────────────────────────────────────

export interface SessionInfo {
  id: string;
  title: string;
  agentName: string;
  status: string;
  messageCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface CreateSessionRequest {
  title?: string;
  agentName?: string;
}

export interface SendMessageRequest {
  content: string;
}

export interface HitlResponse {
  approved: boolean;
}

// ── SSE Events ───────────────────────────────────────────────────────────────

export type SSEEventType =
  | 'message.text'
  | 'message.delta'
  | 'message.tool-call'
  | 'message.tool-result'
  | 'message.reasoning'
  | 'message.done'
  | 'session.status'
  | 'hitl.request'
  | 'hitl.resolved'
  | 'error';

export interface SSEEvent {
  type: SSEEventType;
  data: unknown;
}

export interface HitlRequestEvent {
  id: string;
  toolName: string;
  args: unknown;
  message?: string;
}

// ── API Responses ────────────────────────────────────────────────────────────

export interface ApiResponse<T = unknown> {
  ok: boolean;
  data?: T;
  error?: string;
}
