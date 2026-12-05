/**
 * App behaviour while a turn is running: typed text is queued for the agent (not a second
 * concurrent turn), slash commands wait, and Esc interrupts the turn.
 */
import React from 'react';
import { render } from 'ink-testing-library';
import { describe, expect, it, vi } from 'vitest';
import { App } from '../App.js';

const tick = (ms = 60) => new Promise((r) => setTimeout(r, ms));

/** Minimal agent: streams one chunk, then holds the turn open until abort() is called. */
function fakeAgent() {
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  return {
    imageBuffer: [],
    profile: undefined,
    streamChat: vi.fn(async function* () {
      yield 'working on it';
      await held;
    }),
    enqueue: vi.fn(),
    abort: vi.fn(() => release()),
    getTokenUsagePct: () => 0.01,
    getLastTurnCost: () => 0,
    getSessionCost: () => 0,
  };
}

async function type(stdin: { write: (s: string) => void }, text: string) {
  stdin.write(text);
  await tick();
  stdin.write('\r'); // Enter as its own keystroke, as a terminal sends it
  await tick();
}

describe('App while a turn is running', () => {
  it('queues typed text, keeps commands as drafts, and interrupts on Esc', async () => {
    const agent = fakeAgent();
    const { stdin, frames, unmount } = render(
      <App
        agent={agent as any}
        providerName="mock"
        envVarCount={0}
        spinnerFns={{ start: vi.fn(), stop: vi.fn() }}
        toolStatusFns={{ onStart: vi.fn(), onEnd: vi.fn() }}
        hitlFns={{ request: vi.fn() }}
        clarificationFns={{ request: vi.fn() }}
      />,
    );
    await tick();

    await type(stdin, 'fix the bug');
    expect(agent.streamChat).toHaveBeenCalledTimes(1);

    await type(stdin, 'also update the README');
    expect(agent.enqueue).toHaveBeenCalledWith('also update the README');
    expect(agent.streamChat).toHaveBeenCalledTimes(1); // no second, concurrent turn

    await type(stdin, '/help');
    expect(agent.enqueue).toHaveBeenCalledTimes(1); // commands wait for the turn to end

    stdin.write('\u001b'); // Esc #1 closes the slash menu the '/help' draft opened
    await tick();
    expect(agent.abort).not.toHaveBeenCalled();
    stdin.write('\u001b'); // Esc #2 interrupts the turn
    await tick(150);
    expect(agent.abort).toHaveBeenCalledTimes(1);
    expect(frames.join('\n')).toContain('Interrupted.');
    unmount();
  });
});
