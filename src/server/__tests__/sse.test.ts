/**
 * S49 — SSE channel tests.
 */
import { describe, it, expect, vi } from 'vitest';
import { SSEChannel } from '../sse.js';

describe('SSEChannel', () => {
  it('emits events to subscribers', () => {
    const channel = new SSEChannel();
    const received: string[] = [];
    channel.subscribe((event) => received.push(event));

    channel.emit('message.text', { text: 'hello' });

    expect(received).toHaveLength(1);
    expect(received[0]).toContain('event: message.text');
    expect(received[0]).toContain('"text":"hello"');
  });

  it('supports multiple subscribers', () => {
    const channel = new SSEChannel();
    const a: string[] = [];
    const b: string[] = [];
    channel.subscribe((e) => a.push(e));
    channel.subscribe((e) => b.push(e));

    channel.emit('session.status', { connected: true });

    expect(a).toHaveLength(1);
    expect(b).toHaveLength(1);
  });

  it('unsubscribe removes the listener', () => {
    const channel = new SSEChannel();
    const received: string[] = [];
    const unsub = channel.subscribe((e) => received.push(e));

    channel.emit('message.text', { text: 'first' });
    unsub();
    channel.emit('message.text', { text: 'second' });

    expect(received).toHaveLength(1);
  });

  it('tracks client count', () => {
    const channel = new SSEChannel();
    expect(channel.clientCount).toBe(0);

    const unsub1 = channel.subscribe(() => {});
    expect(channel.clientCount).toBe(1);

    const unsub2 = channel.subscribe(() => {});
    expect(channel.clientCount).toBe(2);

    unsub1();
    expect(channel.clientCount).toBe(1);

    unsub2();
    expect(channel.clientCount).toBe(0);
  });

  it('close disconnects all clients and stops emitting', () => {
    const channel = new SSEChannel();
    const received: string[] = [];
    channel.subscribe((e) => received.push(e));

    channel.close();
    channel.emit('message.text', { text: 'after-close' });

    expect(received).toHaveLength(0);
    expect(channel.clientCount).toBe(0);
  });

  it('handles subscriber errors gracefully', () => {
    const channel = new SSEChannel();
    const good: string[] = [];

    channel.subscribe(() => {
      throw new Error('bad subscriber');
    });
    channel.subscribe((e) => good.push(e));

    // Should not throw, and the good subscriber should still receive
    expect(() => channel.emit('message.text', { text: 'test' })).not.toThrow();
    expect(good).toHaveLength(1);
  });

  it('formats events as SSE protocol', () => {
    const channel = new SSEChannel();
    const received: string[] = [];
    channel.subscribe((e) => received.push(e));

    channel.emit('message.delta', { text: 'chunk' });

    expect(received[0]).toBe('event: message.delta\ndata: {"text":"chunk"}\n\n');
  });
});
