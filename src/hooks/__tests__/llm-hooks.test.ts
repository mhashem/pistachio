import { describe, expect, it } from 'vitest';
import { LLMHooks } from '../llm-hooks.js';
import type { LLMHookContext, LLMParams } from '../llm-hooks.js';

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

// ── Params hooks ───────────────────────────────────────────────────────────────

describe('LLMHooks — params hooks', () => {
  it('returns params unchanged when no hooks registered', async () => {
    const hooks = new LLMHooks();
    const params: LLMParams = { temperature: 0.7 };
    const result = await hooks.runParams(params, ctx);
    expect(result).toEqual({ temperature: 0.7 });
  });

  it('applies a single params hook', async () => {
    const hooks = new LLMHooks();
    hooks.registerParamsHook({
      async transform(p) {
        return { ...p, temperature: 0.1 };
      },
    });
    const result = await hooks.runParams({ temperature: 0.7 }, ctx);
    expect(result.temperature).toBe(0.1);
  });

  it('chains params hooks — later hook overrides earlier', async () => {
    const hooks = new LLMHooks();
    hooks.registerParamsHook({
      async transform(p) {
        return { ...p, temperature: 0.5 };
      },
    });
    hooks.registerParamsHook({
      async transform(p) {
        return { ...p, temperature: 0.1 };
      },
    });
    const result = await hooks.runParams({}, ctx);
    expect(result.temperature).toBe(0.1);
  });

  it('hasParamsHooks reflects registration state', () => {
    const hooks = new LLMHooks();
    expect(hooks.hasParamsHooks).toBe(false);
    hooks.registerParamsHook({
      async transform(p) {
        return p;
      },
    });
    expect(hooks.hasParamsHooks).toBe(true);
  });
});

// ── Headers hooks ──────────────────────────────────────────────────────────────

describe('LLMHooks — headers hooks', () => {
  it('returns headers unchanged when no hooks registered', async () => {
    const hooks = new LLMHooks();
    const result = await hooks.runHeaders({ 'x-custom': 'val' }, ctx);
    expect(result).toEqual({ 'x-custom': 'val' });
  });

  it('applies a single headers hook', async () => {
    const hooks = new LLMHooks();
    hooks.registerHeadersHook({
      async transform(h) {
        return { ...h, 'x-session-id': 'abc123' };
      },
    });
    const result = await hooks.runHeaders({}, ctx);
    expect(result['x-session-id']).toBe('abc123');
  });

  it('chains headers hooks — both headers from different hooks are present', async () => {
    const hooks = new LLMHooks();
    hooks.registerHeadersHook({
      async transform(h) {
        return { ...h, 'x-a': '1' };
      },
    });
    hooks.registerHeadersHook({
      async transform(h) {
        return { ...h, 'x-b': '2' };
      },
    });
    const result = await hooks.runHeaders({}, ctx);
    expect(result['x-a']).toBe('1');
    expect(result['x-b']).toBe('2');
  });

  it('hasHeadersHooks reflects registration state', () => {
    const hooks = new LLMHooks();
    expect(hooks.hasHeadersHooks).toBe(false);
    hooks.registerHeadersHook({
      async transform(h) {
        return h;
      },
    });
    expect(hooks.hasHeadersHooks).toBe(true);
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
