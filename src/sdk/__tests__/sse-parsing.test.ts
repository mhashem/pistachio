/**
 * S50 — SSE parsing tests.
 *
 * Tests the SDK's SSE event stream parsing logic.
 */
import { describe, it, expect } from 'vitest';
import { PistachioClient } from '../client.js';
import type { ParsedSSEEvent } from '../types.js';

// ── Helpers ──────────────────────────────────────────────────────────────────

/** Create a ReadableStream from SSE-formatted string chunks. */
function sseStream(...chunks: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  let index = 0;
  return new ReadableStream({
    pull(controller) {
      if (index < chunks.length) {
        controller.enqueue(encoder.encode(chunks[index++]));
      } else {
        controller.close();
      }
    },
  });
}

/** Create a client with a mock fetch that returns an SSE stream. */
function clientWithSSE(...chunks: string[]): PistachioClient {
  return new PistachioClient({
    fetch: async () =>
      new Response(sseStream(...chunks), {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' },
      }),
  });
}

/** Collect all events from a stream. */
async function collectEvents(stream: AsyncGenerator<ParsedSSEEvent>): Promise<ParsedSSEEvent[]> {
  const events: ParsedSSEEvent[] = [];
  for await (const event of stream) {
    events.push(event);
  }
  return events;
}

// ── Tests ────────────────────────────────────────────────────────────────────

describe('SSE parsing', () => {
  it('parses a single event', async () => {
    const client = clientWithSSE('event: message.text\ndata: {"text":"hello"}\n\n');
    const events = await collectEvents(client.streamEvents('test-session'));

    expect(events).toHaveLength(1);
    expect(events[0].event).toBe('message.text');
    expect(events[0].data).toEqual({ text: 'hello' });
  });

  it('parses multiple events in one chunk', async () => {
    const client = clientWithSSE(
      'event: message.text\ndata: {"text":"hello"}\n\n' +
        'event: message.text\ndata: {"text":"world"}\n\n',
    );
    const events = await collectEvents(client.streamEvents('s'));

    expect(events).toHaveLength(2);
    expect((events[0].data as any).text).toBe('hello');
    expect((events[1].data as any).text).toBe('world');
  });

  it('handles events split across chunks', async () => {
    const client = clientWithSSE('event: message.text\n', 'data: {"text":"split"}\n\n');
    const events = await collectEvents(client.streamEvents('s'));

    expect(events).toHaveLength(1);
    expect((events[0].data as any).text).toBe('split');
  });

  it('skips heartbeat comments', async () => {
    const client = clientWithSSE(
      ': heartbeat\n\n' + 'event: message.text\ndata: {"text":"real"}\n\n' + ': heartbeat\n\n',
    );
    const events = await collectEvents(client.streamEvents('s'));

    expect(events).toHaveLength(1);
    expect((events[0].data as any).text).toBe('real');
  });

  it('parses event ID', async () => {
    const client = clientWithSSE('event: message.text\nid: evt-1\ndata: {"text":"hello"}\n\n');
    const events = await collectEvents(client.streamEvents('s'));

    expect(events[0].id).toBe('evt-1');
  });

  it('defaults event type to "message"', async () => {
    const client = clientWithSSE('data: {"text":"no-event-type"}\n\n');
    const events = await collectEvents(client.streamEvents('s'));

    expect(events).toHaveLength(1);
    expect(events[0].event).toBe('message');
  });

  it('handles non-JSON data as raw string', async () => {
    const client = clientWithSSE('event: error\ndata: Something went wrong\n\n');
    const events = await collectEvents(client.streamEvents('s'));

    expect(events).toHaveLength(1);
    expect(events[0].data).toBe('Something went wrong');
  });

  it('handles different event types', async () => {
    const client = clientWithSSE(
      'event: session.status\ndata: {"status":"connected"}\n\n' +
        'event: hitl.request\ndata: {"id":"h1","toolName":"bash"}\n\n' +
        'event: message.done\ndata: {"ok":true}\n\n',
    );
    const events = await collectEvents(client.streamEvents('s'));

    expect(events).toHaveLength(3);
    expect(events[0].event).toBe('session.status');
    expect(events[1].event).toBe('hitl.request');
    expect(events[2].event).toBe('message.done');
  });

  it('throws PistachioError on non-200 response', async () => {
    const client = new PistachioClient({
      fetch: async () => new Response('Not found', { status: 404 }),
    });

    await expect(async () => {
      for await (const event of client.streamEvents('bad-id')) {
        void event;
        // should throw before yielding
      }
    }).rejects.toThrow('SSE connection failed');
  });

  it('throws PistachioError when body is null', async () => {
    const client = new PistachioClient({
      fetch: async () => new Response(null, { status: 200 }),
    });

    await expect(async () => {
      for await (const event of client.streamEvents('no-body')) {
        void event;
        // should throw
      }
    }).rejects.toThrow('No response body');
  });
});
