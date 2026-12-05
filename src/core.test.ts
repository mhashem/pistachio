import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { streamText, wrapLanguageModel } from 'ai';
import { MockLanguageModelV3, simulateReadableStream } from 'ai/test';
import { describe, expect, it } from 'vitest';
import { Agent, type AgentEvent } from './agent.js';
import {
  ollamaApiBase,
  ollamaMiddleware,
  surfaceOllamaErrors,
  toolCallsInText,
} from './providers.js';
import { Session } from './session.js';
import { createTools, repairArgs, replaceOnce, runBash } from './tools.js';

const tmp = () => mkdtempSync(join(tmpdir(), 'pistachio-test-'));
const usage = {
  inputTokens: { total: 100, noCache: 100, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 10, text: 10, reasoning: 0 },
};
const finish = (unified: 'stop' | 'tool-calls') => ({
  type: 'finish',
  finishReason: { unified, raw: unified },
  usage,
});
const text = (t: string) => [
  { type: 'text-start', id: 't' },
  { type: 'text-delta', id: 't', delta: t },
  { type: 'text-end', id: 't' },
];
const call = (toolName: string, input: object, id = toolName) => ({
  type: 'tool-call',
  toolCallId: id,
  toolName,
  input: JSON.stringify(input),
});

/** A model that plays the given steps in order and records each prompt it was sent. */
function scripted(steps: unknown[][]) {
  const prompts: any[] = [];
  const model = new MockLanguageModelV3({
    doStream: async ({ prompt }) => {
      prompts.push(prompt);
      return {
        stream: simulateReadableStream({
          chunks: (steps.shift() ?? [...text('done'), finish('stop')]) as any,
        }),
      };
    },
    doGenerate: async () =>
      ({
        content: [{ type: 'text', text: 'SUMMARY' }],
        finishReason: { unified: 'stop', raw: 'stop' },
        usage,
        warnings: [],
      }) as any,
  });
  return { model, prompts };
}

describe('replaceOnce', () => {
  it('replaces an exact, unique match and keeps $ patterns literal', () => {
    expect(replaceOnce('a = 1;\nb = 2;\n', 'b = 2;', "b = '$&$$';")).toBe("a = 1;\nb = '$&$$';\n");
  });
  it('refuses ambiguous and missing old_string', () => {
    expect(() => replaceOnce('x\nx\n', 'x', 'y')).toThrow(/more than one/);
    expect(() => replaceOnce('timeoutMs: 60_000', 'timeoutMs: 30_000', 'z')).toThrow(/not found/);
    const line = "test('t', () => assert.equal(f([1]), 6));";
    expect(() => replaceOnce(`x\n${line}\n`, 'assert.equal(f([1]), 6);', 'y')).toThrow(
      `Closest line (2):\n${line}`,
    );
  });
  it('matches ignoring indentation and re-indents the replacement', () => {
    const src = 'function f() {\n    if (a) {\n        go();\n    }\n}\n';
    expect(replaceOnce(src, 'if (a) {\n  go();\n}', 'if (b) {\n  stop();\n}')).toBe(
      'function f() {\n    if (b) {\n      stop();\n    }\n}\n',
    );
  });
});

describe('repairArgs', () => {
  it('parses numbers and JSON sent as strings, leaves strings alone', () => {
    const props = { offset: { type: 'number' }, path: { type: 'string' }, list: { type: 'array' } };
    expect(repairArgs(props, { offset: '5', path: '12', list: '["a\nb"]' })).toEqual({
      offset: 5,
      path: '12',
      list: ['a\nb'],
    });
  });
});

describe('bash', () => {
  it('returns output and exit code', async () => {
    expect(await runBash('echo hi; echo err >&2; exit 3', tmpdir(), 5000)).toBe(
      'hi\nerr\n\nExit code 3',
    );
  });
  it('kills the whole process group on timeout', async () => {
    const dir = tmp();
    const out = await runBash(`(sleep 1; touch ${dir}/leaked) & sleep 5`, dir, 300);
    expect(out).toMatch(/timed out/);
    await new Promise((r) => setTimeout(r, 1200));
    expect(() => readFileSync(join(dir, 'leaked'))).toThrow();
  });
});

describe('tools', () => {
  const exec = (tools: any, name: string, args: object) =>
    tools[name].execute(args, { abortSignal: undefined, toolCallId: '1', messages: [] });

  it('asks before changing files and reports a denial as an error', async () => {
    const dir = tmp();
    const asked: string[] = [];
    const tools = createTools(dir, async (name) => (asked.push(name), false));
    await expect(exec(tools, 'write', { path: 'a.txt', content: 'x' })).rejects.toThrow(/denied/);
    expect(asked).toEqual(['write']);
    expect(await exec(tools, 'bash', { command: 'ls' }).catch(() => 'denied')).toBe('denied');
  });

  it('runs concurrent edits to one file one at a time', async () => {
    const dir = tmp();
    writeFileSync(join(dir, 'f.txt'), 'one\ntwo\n');
    const tools = createTools(dir, async () => true);
    await Promise.all([
      exec(tools, 'edit', { path: 'f.txt', old_string: 'one', new_string: '1' }),
      exec(tools, 'edit', { path: 'f.txt', old_string: 'two', new_string: '2' }),
    ]);
    expect(readFileSync(join(dir, 'f.txt'), 'utf8')).toBe('1\n2\n');
  });

  it('reads a window of a file and says how to continue', async () => {
    const dir = tmp();
    writeFileSync(join(dir, 'f.txt'), 'a\nb\nc\nd');
    const out = await exec(
      createTools(dir, async () => true),
      'read',
      { path: 'f.txt', offset: '2', limit: 2 },
    );
    expect(out).toBe('b\nc\n\n[Lines 2-3 of 4. Use offset=4 to read more.]');
  });
});

describe('Agent', () => {
  it('runs tool steps until the model stops, and saves every message', async () => {
    const dir = tmp();
    writeFileSync(join(dir, 'a.txt'), 'hello');
    const { model, prompts } = scripted([
      [call('read', { path: 'a.txt' }), finish('stop')] /* Ollama: 'stop' with tool calls */,
      [...text('It says hello.'), finish('stop')],
    ]);
    const session = new Session(join(dir, 's.jsonl'));
    const agent = new Agent({
      model,
      system: 'sys',
      tools: createTools(dir, async () => true),
      contextWindow: 100_000,
      session,
    });
    const events: AgentEvent[] = [];
    await agent.prompt('what is in a.txt?', (e) => events.push(e));

    expect(events.map((e) => e.type)).toEqual(['tool-call', 'tool-result', 'text']);
    expect(JSON.stringify(prompts[1])).toContain('hello');
    expect(agent.messages.map((m) => m.role)).toEqual(['user', 'assistant', 'tool', 'assistant']);
    expect(session.load()).toEqual(agent.messages);
  });

  it('throws API errors after keeping what ran', async () => {
    const model = new MockLanguageModelV3({
      doStream: async () => ({
        stream: simulateReadableStream({
          chunks: [{ type: 'error', error: new Error('overloaded') }] as any,
        }),
      }),
    });
    const agent = new Agent({ model, system: '', tools: {}, contextWindow: 1000 });
    await expect(agent.prompt('hi', () => {})).rejects.toThrow('overloaded');
    expect(agent.messages[0]).toEqual({ role: 'user', content: 'hi' });
  });

  it('records a cancelled step so the next turn does not resume it', async () => {
    const model = new MockLanguageModelV3({
      doStream: async ({ abortSignal }) => ({
        stream: new ReadableStream({
          start: (c) => abortSignal?.addEventListener('abort', () => c.error(abortSignal.reason)),
        }),
      }),
    });
    const agent = new Agent({ model, system: '', tools: {}, contextWindow: 1000 });
    const ctrl = new AbortController();
    setTimeout(() => ctrl.abort(), 50);
    await agent.prompt('sleep', () => {}, ctrl.signal);
    expect(agent.messages).toEqual([
      { role: 'user', content: 'sleep' },
      { role: 'assistant', content: '[Cancelled by the user]' },
    ]);
  });

  it('compacts without separating a tool result from its call', async () => {
    const dir = tmp();
    const { model } = scripted([]);
    const session = new Session(join(dir, 's.jsonl'));
    const agent = new Agent({ model, system: '', tools: {}, contextWindow: 1000, session });
    const turn = (i: number) => [
      { role: 'user', content: `q${i}` },
      {
        role: 'assistant',
        content: [{ type: 'tool-call', toolCallId: `c${i}`, toolName: 'bash', input: {} }],
      },
      {
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolCallId: `c${i}`,
            toolName: 'bash',
            output: { type: 'text', value: 'x' },
          },
        ],
      },
    ];
    agent.messages = [...turn(1), ...turn(2), ...turn(3)] as any;
    await agent.compact();
    expect(agent.messages[0]).toEqual({
      role: 'user',
      content: '[Summary of the earlier conversation]\n\nSUMMARY',
    });
    expect(agent.messages[1].role).not.toBe('tool');
    expect(session.load()).toEqual(agent.messages);
  });
});

describe('Ollama', () => {
  it('normalizes hosts to the /api base', () => {
    expect(ollamaApiBase('127.0.0.1:11434')).toBe('http://127.0.0.1:11434/api');
    expect(ollamaApiBase('http://h:1/api/')).toBe('http://h:1/api');
  });

  it('recovers tool calls written as text, only for known tools', () => {
    const t =
      '<function=read>\n<parameter=path>\nsrc/a.ts\n</parameter>\n</function>\n</tool_call><function=nope></function>';
    expect(toolCallsInText(t, ['read'])).toEqual([
      { toolName: 'read', input: '{"path":"src/a.ts"}' },
    ]);
  });

  it('keeps the text part open for a late delta', async () => {
    const model = new MockLanguageModelV3({
      doStream: async () => ({
        stream: simulateReadableStream({
          chunks: [
            { type: 'text-start', id: 't' },
            { type: 'text-delta', id: 't', delta: 'a' },
            { type: 'text-end', id: 't' },
            { type: 'text-delta', id: 't', delta: 'b' },
            finish('stop'),
          ] as any,
        }),
      }),
    });
    const result = streamText({
      model: wrapLanguageModel({ model, middleware: ollamaMiddleware }),
      prompt: 'hi',
      onError: () => {},
    });
    expect(await result.text).toBe('ab');
  });

  it('turns a mid-stream {"error"} line into visible text', async () => {
    const body = '{"message":{"content":"hi"},"done":false}\n{"error":"boom"}\n';
    const res = await surfaceOllamaErrors(async () => new Response(body))('http://x');
    expect(await res.text()).toContain('[Ollama error: boom]');
  });
});
