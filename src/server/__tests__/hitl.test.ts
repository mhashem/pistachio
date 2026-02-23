/**
 * S49 — HITL manager tests.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { HitlManager } from '../hitl.js';
import { SSEChannel } from '../sse.js';

describe('HitlManager', () => {
  let channel: SSEChannel;
  let manager: HitlManager;

  beforeEach(() => {
    channel = new SSEChannel();
    manager = new HitlManager(channel);
  });

  it('emits hitl.request event on request()', async () => {
    const events: string[] = [];
    channel.subscribe((e) => events.push(e));

    // Start the request (don't await — it waits for resolution)
    const promise = manager.request('run_shell_command', { command: 'rm -rf /' }, 'Dangerous!');

    // Should have emitted an event
    expect(events).toHaveLength(1);
    expect(events[0]).toContain('hitl.request');
    expect(events[0]).toContain('run_shell_command');
    expect(events[0]).toContain('Dangerous!');

    // Resolve to complete the promise
    const pending = manager.getPending();
    expect(pending).toHaveLength(1);
    manager.resolve(pending[0].id, true);

    const result = await promise;
    expect(result).toBe(true);
  });

  it('returns false when denied', async () => {
    const promise = manager.request('edit_file', { path: 'test.ts' });

    const pending = manager.getPending();
    manager.resolve(pending[0].id, false);

    const result = await promise;
    expect(result).toBe(false);
  });

  it('getPending returns all pending requests', async () => {
    // Start multiple requests
    manager.request('tool_a', {});
    manager.request('tool_b', {});

    const pending = manager.getPending();
    expect(pending).toHaveLength(2);
    expect(pending[0].toolName).toBe('tool_a');
    expect(pending[1].toolName).toBe('tool_b');

    // Cleanup
    manager.clear();
  });

  it('resolve returns false for unknown hitlId', () => {
    const result = manager.resolve('nonexistent', true);
    expect(result).toBe(false);
  });

  it('resolve returns true for valid hitlId', async () => {
    manager.request('tool_a', {});
    const pending = manager.getPending();

    const result = manager.resolve(pending[0].id, true);
    expect(result).toBe(true);
  });

  it('clear resolves all pending with false', async () => {
    const p1 = manager.request('tool_a', {});
    const p2 = manager.request('tool_b', {});

    manager.clear();

    expect(await p1).toBe(false);
    expect(await p2).toBe(false);
    expect(manager.getPending()).toHaveLength(0);
  });

  it('emits hitl.resolved event on resolution', async () => {
    const events: string[] = [];
    channel.subscribe((e) => events.push(e));

    manager.request('tool_a', {});
    const pending = manager.getPending();

    // events[0] is the hitl.request
    manager.resolve(pending[0].id, true);

    // events[1] should be hitl.resolved
    expect(events).toHaveLength(2);
    expect(events[1]).toContain('hitl.resolved');
    expect(events[1]).toContain('"approved":true');
  });
});
