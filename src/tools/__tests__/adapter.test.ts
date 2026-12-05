/**
 * Tool adapter (src/tools/adapter) — what the model actually receives from tools.
 */
import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { adaptTools } from '../adapter/index.js';
import { ReadFileTool } from '../file-system.js';
import type { Tool } from '../../types/tools.js';

vi.mock('../../core/logger.js', () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

const callOptions = { toolCallId: 't', messages: [] } as any;

describe('adaptTools', () => {
  it('returns real file content for reads over 500 chars', async () => {
    // This test file is >500 chars: reads used to come back as "[Summary: Read file — …]".
    const self = fileURLToPath(import.meta.url);
    const tools = adaptTools([new ReadFileTool()]);

    const output = await tools.read_file.execute!({ path: self }, callOptions);

    expect(output).toBe(readFileSync(self, 'utf-8'));
  });

  it('runs mutating tools one at a time, so parallel calls do not lose updates', async () => {
    let store = '';
    const append: Tool = {
      name: 'append',
      description: 'read-modify-write',
      parameters: { type: 'object', properties: { text: { type: 'string' } } },
      isSafe: false,
      execute: async ({ text }) => {
        const before = store;
        await new Promise((r) => setTimeout(r, 10));
        store = before + text;
        return 'ok';
      },
    };
    const tools = adaptTools([append]);

    await Promise.all([
      tools.append.execute!({ text: 'a' }, callOptions),
      tools.append.execute!({ text: 'b' }, callOptions),
    ]);

    expect(store).toBe('ab');
  });

  it('parses non-string arguments the model sent as JSON strings', async () => {
    const seen: unknown[] = [];
    const edit: Tool = {
      name: 'edit',
      description: 'takes an array',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string' },
          edits: { type: 'array' },
          id: { type: 'number' },
        },
      },
      isSafe: true,
      execute: async (args) => {
        seen.push(args);
        return 'ok';
      },
    };
    const tools = adaptTools([edit]);

    await tools.edit.execute!(
      { path: '[1]', edits: '[{"old_string":"a","new_string":"b"}]', id: '3' },
      callOptions,
    );
    await tools.edit.execute!({ path: 'x', edits: 'not json' }, callOptions);
    // Raw newlines inside the JSON strings, as qwen3-coder sent them
    await tools.edit.execute!(
      { path: 'y', edits: '[{"old_string":"a {\n  b\n}", "new_string":"a\t{}"}]' },
      callOptions,
    );

    expect(seen).toEqual([
      { path: '[1]', edits: [{ old_string: 'a', new_string: 'b' }], id: 3 }, // strings stay strings
      { path: 'x', edits: 'not json' },
      { path: 'y', edits: [{ old_string: 'a {\n  b\n}', new_string: 'a\t{}' }] },
    ]);
  });
});
