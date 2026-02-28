/**
 * Performance benchmark tests — catch timing regressions.
 *
 * Each test: warmup → time → assert elapsed < threshold.
 * Thresholds are set at 5-10x expected time to avoid CI flakiness.
 * Uses real Date.now() (never fake timers).
 */
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { TokenManager } from '../core/token-manager.js';
import { SessionStore } from '../core/session-store.js';
import { VectorStore, hashContent, type StoredChunk } from '../core/indexer/vector-store.js';
import { FileChunker } from '../core/indexer/chunker.js';
import type { Message } from '../types/provider.js';
import * as path from 'path';
import * as os from 'os';
import * as fs from 'fs';

vi.mock('../core/logger.js', () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

// ── Helpers ──────────────────────────────────────────────────────────────────

function makeMessage(role: string, content: string, extra?: Partial<Message>): Message {
  return { role: role as any, content, ...extra } as Message;
}

function makeToolCallGroup(assistantContent: string, toolResult: string): Message[] {
  return [
    makeMessage('assistant', assistantContent, {
      tool_calls: [{ id: 'tc1', name: 'test', arguments: '{}' }],
    }),
    makeMessage('tool', toolResult),
  ];
}

function makeChunk(id: string, content: string): StoredChunk {
  return {
    id,
    filePath: `src/file-${id}.ts`,
    startLine: 1,
    endLine: 10,
    content,
    contentHash: hashContent(content),
  };
}

function makeEmbedding(dim: number, size = 64): number[] {
  const vec = new Array(size).fill(0);
  vec[dim % size] = 1;
  return vec;
}

// ── Tests ────────────────────────────────────────────────────────────────────

describe('Performance benchmarks', () => {
  it('countMessagesTokens on 200 messages completes in <500ms', { timeout: 30_000 }, () => {
    const tm = new TokenManager();
    const messages: Message[] = [];
    for (let i = 0; i < 200; i++) {
      messages.push(
        makeMessage(i % 2 === 0 ? 'user' : 'assistant', `Message content ${i} `.repeat(20)),
      );
    }

    // Warmup
    tm.countMessagesTokens(messages);

    const start = Date.now();
    tm.countMessagesTokens(messages);
    const elapsed = Date.now() - start;

    expect(elapsed).toBeLessThan(500);
  });

  it('scoredPruneMessages on 100 groups completes in <300ms', { timeout: 30_000 }, () => {
    const tm = new TokenManager();
    const messages: Message[] = [makeMessage('system', 'System prompt')];
    for (let i = 0; i < 100; i++) {
      messages.push(makeMessage('user', `Question ${i} about the code`));
      messages.push(makeMessage('assistant', `Answer ${i} with some detail `.repeat(10)));
    }

    // Warmup
    tm.scoredPruneMessages(messages, 50_000);

    const start = Date.now();
    tm.scoredPruneMessages(messages, 50_000);
    const elapsed = Date.now() - start;

    expect(elapsed).toBeLessThan(300);
  });

  it('countTokens on 50k char string completes in <200ms', { timeout: 30_000 }, () => {
    const tm = new TokenManager();
    const largeText = 'The quick brown fox jumps over the lazy dog. '.repeat(1100);

    // Warmup
    tm.countTokens(largeText);

    const start = Date.now();
    tm.countTokens(largeText);
    const elapsed = Date.now() - start;

    expect(elapsed).toBeLessThan(200);
  });

  it('SessionStore.addMessages for 100 messages completes in <500ms', { timeout: 30_000 }, () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pistachio-perf-'));
    const dbPath = path.join(tmpDir, 'perf-test.db');

    try {
      const store = new SessionStore(dbPath);
      store.create({ id: 'perf-sess' });

      const messages = Array.from({ length: 100 }, (_, i) => ({
        role: i % 2 === 0 ? 'user' : 'assistant',
        content: `Message ${i} with some content to process`.repeat(5),
      }));

      // Warmup
      store.addMessages('perf-sess', messages);
      store.replaceMessages('perf-sess', []);

      const start = Date.now();
      store.addMessages('perf-sess', messages);
      const elapsed = Date.now() - start;

      store.close();
      expect(elapsed).toBeLessThan(500);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('VectorStore.search over 200 embeddings completes in <200ms', { timeout: 30_000 }, () => {
    const store = new VectorStore(':memory:');

    try {
      // Insert 200 chunks with embeddings
      const chunks: StoredChunk[] = [];
      const embeddings: number[][] = [];
      for (let i = 0; i < 200; i++) {
        chunks.push(makeChunk(`c${i}`, `content for chunk ${i} `.repeat(10)));
        embeddings.push(makeEmbedding(i, 64));
      }
      store.upsertMany(chunks, embeddings);

      const queryEmb = makeEmbedding(42, 64);

      // Warmup
      store.search(queryEmb, 10);

      const start = Date.now();
      store.search(queryEmb, 10);
      const elapsed = Date.now() - start;

      expect(elapsed).toBeLessThan(200);
    } finally {
      store.close();
    }
  });

  it('FileChunker.chunk on 50 files completes in <500ms', { timeout: 30_000 }, () => {
    const chunker = new FileChunker();

    // Generate 50 files with ~40 lines each
    const fileContents = new Map<string, string>();
    for (let i = 0; i < 50; i++) {
      const lines = Array.from({ length: 40 }, (_, j) => `const line${j} = ${j}; // file ${i}`);
      fileContents.set(`src/module-${i}.ts`, lines.join('\n'));
    }

    // Warmup
    chunker.chunk([], fileContents);

    const start = Date.now();
    chunker.chunk([], fileContents);
    const elapsed = Date.now() - start;

    expect(elapsed).toBeLessThan(500);
  });

  it(
    'pruneMessages on 200 messages (oldest-first) completes in <200ms',
    { timeout: 30_000 },
    () => {
      const tm = new TokenManager();
      const messages: Message[] = [makeMessage('system', 'System prompt')];
      for (let i = 0; i < 200; i++) {
        messages.push(makeMessage('user', `Question ${i}`));
        messages.push(makeMessage('assistant', `Answer ${i} `.repeat(30)));
      }

      // Warmup
      tm.pruneMessages(messages, 50_000);

      const start = Date.now();
      tm.pruneMessages(messages, 50_000);
      const elapsed = Date.now() - start;

      expect(elapsed).toBeLessThan(200);
    },
  );

  it('VectorStore.upsertMany 200 chunks completes in <500ms', { timeout: 30_000 }, () => {
    const store = new VectorStore(':memory:');

    try {
      const chunks: StoredChunk[] = [];
      const embeddings: number[][] = [];
      for (let i = 0; i < 200; i++) {
        chunks.push(makeChunk(`bulk${i}`, `bulk content ${i} `.repeat(5)));
        embeddings.push(makeEmbedding(i, 64));
      }

      // Warmup with a smaller batch
      const smallChunks = chunks.slice(0, 10);
      const smallEmbs = embeddings.slice(0, 10);
      store.upsertMany(smallChunks, smallEmbs);

      const start = Date.now();
      store.upsertMany(chunks, embeddings);
      const elapsed = Date.now() - start;

      expect(elapsed).toBeLessThan(500);
    } finally {
      store.close();
    }
  });
});
