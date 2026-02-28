import { describe, expect, it } from 'vitest';
import { FileChunker, type Chunk } from '../chunker.js';
import type { FileMap, CodeSymbol } from '../../../types/indexer.js';

describe('FileChunker', () => {
  const chunker = new FileChunker();

  // ── Symbol-based chunking ──────────────────────────────────────────

  it('creates one chunk per symbol at symbol boundaries', () => {
    const content = [
      'import { foo } from "bar";', // line 1
      '', // line 2
      'function greet() {', // line 3
      '  return "hello";', // line 4
      '}', // line 5
      '', // line 6
      'function farewell() {', // line 7
      '  return "bye";', // line 8
      '}', // line 9
    ].join('\n');

    const symbols: CodeSymbol[] = [
      { name: 'greet', kind: 'function', line: 3, signature: 'function greet()' },
      { name: 'farewell', kind: 'function', line: 7, signature: 'function farewell()' },
    ];

    const fileMaps: FileMap[] = [{ path: 'src/hello.ts', symbols, rank: 1 }];
    const fileContents = new Map([['src/hello.ts', content]]);

    const chunks = chunker.chunk(fileMaps, fileContents);

    // Expect 3 chunks: leading lines (1-2), greet (3-6), farewell (7-9)
    expect(chunks.length).toBe(3);

    // Leading chunk has no symbol metadata
    const leading = chunks.find((c) => c.startLine === 1);
    expect(leading).toBeDefined();
    expect(leading!.symbolName).toBeUndefined();
    expect(leading!.content).toContain('import');

    // Symbol chunks carry name & kind
    const greetChunk = chunks.find((c) => c.symbolName === 'greet');
    expect(greetChunk).toBeDefined();
    expect(greetChunk!.symbolKind).toBe('function');
    expect(greetChunk!.startLine).toBe(3);
    expect(greetChunk!.endLine).toBe(6);

    const farewellChunk = chunks.find((c) => c.symbolName === 'farewell');
    expect(farewellChunk).toBeDefined();
    expect(farewellChunk!.startLine).toBe(7);
    expect(farewellChunk!.endLine).toBe(9);
  });

  // ── Fixed-size chunking ────────────────────────────────────────────

  it('falls back to fixed-size chunks for files with no symbols', () => {
    // Generate content > 1500 chars so it splits into multiple chunks
    const line = 'x'.repeat(100);
    const lines = Array.from({ length: 30 }, () => line); // 30 * 101 ≈ 3030 chars
    const content = lines.join('\n');

    const fileMaps: FileMap[] = []; // No file map for this file
    const fileContents = new Map([['data.json', content]]);

    const chunks = chunker.chunk(fileMaps, fileContents);

    expect(chunks.length).toBeGreaterThan(1);
    // Every chunk should reference the correct file
    for (const c of chunks) {
      expect(c.filePath).toBe('data.json');
      expect(c.symbolName).toBeUndefined();
    }
  });

  it('creates a single chunk for small files with no symbols', () => {
    const content = '{ "name": "pistachio" }';
    const fileContents = new Map([['package.json', content]]);

    const chunks = chunker.chunk([], fileContents);

    expect(chunks.length).toBe(1);
    expect(chunks[0].content).toBe(content);
  });

  // ── Empty content ──────────────────────────────────────────────────

  it('returns no chunks for empty content', () => {
    const fileContents = new Map([['empty.ts', '']]);
    const chunks = chunker.chunk([], fileContents);
    expect(chunks).toHaveLength(0);
  });

  it('returns no chunks for whitespace-only content', () => {
    const fileContents = new Map([['blank.ts', '   \n  \n   ']]);
    const chunks = chunker.chunk([], fileContents);
    expect(chunks).toHaveLength(0);
  });

  // ── Chunk ID determinism ───────────────────────────────────────────

  it('produces deterministic chunk IDs for the same inputs', () => {
    const content = 'const x = 1;\nconst y = 2;';
    const fileContents = new Map([['a.ts', content]]);

    const first = chunker.chunk([], fileContents);
    const second = chunker.chunk([], fileContents);

    expect(first.length).toBe(second.length);
    for (let i = 0; i < first.length; i++) {
      expect(first[i].id).toBe(second[i].id);
    }
  });

  it('produces different IDs for different files with same content', () => {
    const content = 'const x = 42;';
    const fileContents = new Map([
      ['a.ts', content],
      ['b.ts', content],
    ]);

    const chunks = chunker.chunk([], fileContents);

    const ids = chunks.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length); // All unique
  });

  // ── Mixed files ────────────────────────────────────────────────────

  it('handles a mix of files with and without symbols', () => {
    const tsContent = 'function hello() {\n  return 1;\n}';
    const jsonContent = '{ "key": "value" }';

    const fileMaps: FileMap[] = [
      {
        path: 'src/index.ts',
        symbols: [{ name: 'hello', kind: 'function', line: 1, signature: 'function hello()' }],
        rank: 1,
      },
    ];

    const fileContents = new Map([
      ['src/index.ts', tsContent],
      ['config.json', jsonContent],
    ]);

    const chunks = chunker.chunk(fileMaps, fileContents);

    const tsChunks = chunks.filter((c) => c.filePath === 'src/index.ts');
    const jsonChunks = chunks.filter((c) => c.filePath === 'config.json');

    expect(tsChunks.length).toBeGreaterThanOrEqual(1);
    expect(tsChunks[0].symbolName).toBe('hello');

    expect(jsonChunks.length).toBe(1);
    expect(jsonChunks[0].symbolName).toBeUndefined();
  });

  // ── File map present but symbols array empty ───────────────────────

  it('falls back to fixed-size if file map exists but has no symbols', () => {
    const content = 'some plain text content';
    const fileMaps: FileMap[] = [{ path: 'readme.md', symbols: [], rank: 0.5 }];
    const fileContents = new Map([['readme.md', content]]);

    const chunks = chunker.chunk(fileMaps, fileContents);

    expect(chunks.length).toBe(1);
    expect(chunks[0].symbolName).toBeUndefined();
    expect(chunks[0].content).toBe(content);
  });
});
