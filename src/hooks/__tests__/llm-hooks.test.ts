import { describe, expect, it } from 'vitest';
import { LLMHooks } from '../llm-hooks.js';
import type { LLMHookContext } from '../llm-hooks.js';

const ctx: LLMHookContext = { providerId: 'anthropic', modelId: 'claude-sonnet-4-6', turnIndex: 1 };

// ── System hooks ───────────────────────────────────────────────────────────────

describe('LLMHooks — system hooks', () => {
  it('returns system unchanged when no hooks registered', async () => {
    const hooks = new LLMHooks();
    const result = await hooks.runSystem('System prompt.', ctx);
    expect(result).toBe('System prompt.');
  });

  it('applies a single system hook', async () => {
    const hooks = new LLMHooks();
    hooks.registerSystemHook({
      async transform(system) {
        return system + ' [appended]';
      },
    });
    const result = await hooks.runSystem('Base.', ctx);
    expect(result).toBe('Base. [appended]');
  });

  it('chains multiple system hooks in registration order', async () => {
    const hooks = new LLMHooks();
    hooks.registerSystemHook({
      async transform(s) {
        return s + ' A';
      },
    });
    hooks.registerSystemHook({
      async transform(s) {
        return s + ' B';
      },
    });
    hooks.registerSystemHook({
      async transform(s) {
        return s + ' C';
      },
    });
    const result = await hooks.runSystem('Start', ctx);
    expect(result).toBe('Start A B C');
  });

  it('each hook receives the output of the previous hook', async () => {
    const calls: string[] = [];
    const hooks = new LLMHooks();
    hooks.registerSystemHook({
      async transform(s) {
        calls.push(`hook1:${s}`);
        return s + '-X';
      },
    });
    hooks.registerSystemHook({
      async transform(s) {
        calls.push(`hook2:${s}`);
        return s + '-Y';
      },
    });
    await hooks.runSystem('start', ctx);
    expect(calls).toEqual(['hook1:start', 'hook2:start-X']);
  });

  it('passes LLMHookContext to each system hook', async () => {
    const receivedCtx: LLMHookContext[] = [];
    const hooks = new LLMHooks();
    hooks.registerSystemHook({
      async transform(s, c) {
        receivedCtx.push(c);
        return s;
      },
    });
    await hooks.runSystem('prompt', ctx);
    expect(receivedCtx[0]).toBe(ctx);
  });

  it('hasSystemHooks reflects registration state', () => {
    const hooks = new LLMHooks();
    expect(hooks.hasSystemHooks).toBe(false);
    hooks.registerSystemHook({
      async transform(s) {
        return s;
      },
    });
    expect(hooks.hasSystemHooks).toBe(true);
  });

  it('registerSystemHook returns this for chaining', () => {
    const hooks = new LLMHooks();
    const returned = hooks.registerSystemHook({
      async transform(s) {
        return s;
      },
    });
    expect(returned).toBe(hooks);
  });
});

// ── Async hooks ────────────────────────────────────────────────────────────────

describe('LLMHooks — async hook support', () => {
  it('awaits async system hooks before passing result to next hook', async () => {
    const hooks = new LLMHooks();
    const delay = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

    hooks.registerSystemHook({
      async transform(s) {
        await delay(10);
        return s + '-async';
      },
    });
    hooks.registerSystemHook({
      async transform(s) {
        return s + '-sync';
      },
    });

    const result = await hooks.runSystem('start', ctx);
    expect(result).toBe('start-async-sync');
  });
});
