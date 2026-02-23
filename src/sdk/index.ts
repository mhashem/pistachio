/**
 * S50 — Pistachio Client SDK.
 *
 * Public entry point for the SDK package.
 *
 * @example
 * ```ts
 * import { PistachioClient, PistachioError } from './sdk/index.js';
 *
 * const client = new PistachioClient({ baseUrl: 'http://localhost:3141' });
 * const health = await client.health();
 * const session = await client.sessions.create({ title: 'My Session' });
 * const response = await client.sessions.send(session.id, 'Hello!');
 * ```
 */

export { PistachioClient, PistachioError } from './client.js';
export type { PistachioErrorCode } from './client.js';
export type {
  ClientOptions,
  ParsedSSEEvent,
  SendOptions,
  HitlRequest,
  SessionInfo,
  CreateSessionRequest,
  SendMessageRequest,
  HitlResponse,
  SSEEventType,
  SSEEvent,
  HitlRequestEvent,
  ApiResponse,
} from './types.js';
