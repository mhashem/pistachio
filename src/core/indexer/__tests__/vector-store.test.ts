import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { VectorStore, hashContent, type StoredChunk } from '../vector-store.js';

/**
 * Helper to create a StoredChunk with sensible defaults.
 */
function makeChunk(overrides: Partial<StoredChunk> & { id: string }): StoredChunk {
  return {
    filePath: 'src/foo.ts',
    startLine: 1,
    endLine: 10,
    content: 'function foo() {}',
    contentHash: hashContent('function foo() {}'),
    ...overrides,
  };
}

/**
 * Helper to create a simple embedding vector.
 * Returns a normalised vector pointing mostly in the given dimension.
 */
function makeEmbedding(dim: number, size = 8): number[] {
  const vec = new Array(size).fill(0);
  vec[dim % size] = 1;
  return vec;
}

describe('VectorStore', () => {
  let store: VectorStore;

  beforeEach(() => {
    store = new VectorStore(':memory:');
  });

  afterEach(() => {
    store.close();
  });

  // ── upsert + retrieve via search ───────────────────────────────────

  it('stores and retrieves a chunk via search', () => {
    const chunk = makeChunk({ id: 'c1' });
    const embedding = makeEmbedding(0);

    store.upsert(chunk, embedding);

    const results = store.search(makeEmbedding(0), 5);
    expect(results).toHaveLength(1);
    expect(results[0].chunk.id).toBe('c1');
    expect(results[0].chunk.filePath).toBe('src/foo.ts');
    expect(results[0].chunk.content).toBe('function foo() {}');
    expect(results[0].score).toBeCloseTo(1.0, 4); // Identical vector → cos sim = 1
  });

  // ── search ordering by cosine similarity ───────────────────────────

  it('returns results ordered by cosine similarity (highest first)', () => {
    // Store three chunks with distinct embeddings
    store.upsert(
      makeChunk({ id: 'a', content: 'aaa', contentHash: hashContent('aaa') }),
      makeEmbedding(0),
    );
    store.upsert(
      makeChunk({ id: 'b', content: 'bbb', contentHash: hashContent('bbb') }),
      makeEmbedding(1),
    );
    store.upsert(
      makeChunk({ id: 'c', content: 'ccc', contentHash: hashContent('ccc') }),
      makeEmbedding(2),
    );

    // Query aligned with dimension 1 → chunk 'b' should rank first
    const results = store.search(makeEmbedding(1), 10);
    expect(results[0].chunk.id).toBe('b');
    expect(results[0].score).toBeCloseTo(1.0, 4);

    // The other two should have score 0 (orthogonal)
    expect(results[1].score).toBeCloseTo(0, 4);
  });

  it('respects topK limit', () => {
    store.upsert(makeChunk({ id: 'x1' }), makeEmbedding(0));
    store.upsert(makeChunk({ id: 'x2' }), makeEmbedding(1));
    store.upsert(makeChunk({ id: 'x3' }), makeEmbedding(2));

    const results = store.search(makeEmbedding(0), 2);
    expect(results).toHaveLength(2);
  });

  // ── deleteByFile ───────────────────────────────────────────────────

  it('deletes only chunks belonging to the specified file', () => {
    store.upsert(
      makeChunk({ id: 'd1', filePath: 'a.ts', content: 'a', contentHash: hashContent('a') }),
      makeEmbedding(0),
    );
    store.upsert(
      makeChunk({ id: 'd2', filePath: 'b.ts', content: 'b', contentHash: hashContent('b') }),
      makeEmbedding(1),
    );

    store.deleteByFile('a.ts');

    const results = store.search(makeEmbedding(0), 10);
    expect(results).toHaveLength(1);
    expect(results[0].chunk.filePath).toBe('b.ts');
  });

  // ── getFileHashes ──────────────────────────────────────────────────

  it('returns correct file hash sets', () => {
    store.upsert(
      makeChunk({ id: 'h1', filePath: 'x.ts', content: 'one', contentHash: 'hash1' }),
      makeEmbedding(0),
    );
    store.upsert(
      makeChunk({ id: 'h2', filePath: 'x.ts', content: 'two', contentHash: 'hash2' }),
      makeEmbedding(1),
    );
    store.upsert(
      makeChunk({ id: 'h3', filePath: 'y.ts', content: 'three', contentHash: 'hash3' }),
      makeEmbedding(2),
    );

    const hashes = store.getFileHashes();
    expect(hashes.get('x.ts')).toEqual(new Set(['hash1', 'hash2']));
    expect(hashes.get('y.ts')).toEqual(new Set(['hash3']));
    expect(hashes.has('z.ts')).toBe(false);
  });

  // ── upsertMany ─────────────────────────────────────────────────────

  it('inserts multiple chunks in a single transaction', () => {
    const chunks: StoredChunk[] = [
      makeChunk({ id: 'm1', content: 'alpha', contentHash: hashContent('alpha') }),
      makeChunk({ id: 'm2', content: 'beta', contentHash: hashContent('beta') }),
      makeChunk({ id: 'm3', content: 'gamma', contentHash: hashContent('gamma') }),
    ];
    const embeddings = [makeEmbedding(0), makeEmbedding(1), makeEmbedding(2)];

    store.upsertMany(chunks, embeddings);

    const results = store.search(makeEmbedding(0), 10);
    expect(results).toHaveLength(3);
  });

  // ── setMeta / getMeta ──────────────────────────────────────────────

  it('stores and retrieves metadata', () => {
    store.setMeta('lastIndexTime', '2026-01-01T00:00:00Z');
    expect(store.getMeta('lastIndexTime')).toBe('2026-01-01T00:00:00Z');
  });

  it('returns undefined for missing metadata keys', () => {
    expect(store.getMeta('nonexistent')).toBeUndefined();
  });

  it('overwrites metadata on repeated setMeta', () => {
    store.setMeta('version', '1');
    store.setMeta('version', '2');
    expect(store.getMeta('version')).toBe('2');
  });

  // ── close safety ───────────────────────────────────────────────────

  it('close() does not throw', () => {
    expect(() => store.close()).not.toThrow();
  });

  // ── filePattern filter in search ───────────────────────────────────

  it('filters search results by file pattern', () => {
    store.upsert(
      makeChunk({
        id: 'f1',
        filePath: 'src/core/agent.ts',
        content: 'agent',
        contentHash: hashContent('agent'),
      }),
      makeEmbedding(0),
    );
    store.upsert(
      makeChunk({
        id: 'f2',
        filePath: 'src/tools/search.ts',
        content: 'search',
        contentHash: hashContent('search'),
      }),
      makeEmbedding(1),
    );

    const results = store.search(makeEmbedding(0), 10, 'src/core/*');
    expect(results).toHaveLength(1);
    expect(results[0].chunk.filePath).toBe('src/core/agent.ts');
  });

  // ── hashContent utility ────────────────────────────────────────────

  it('hashContent produces consistent 16-char hex', () => {
    const h1 = hashContent('hello');
    const h2 = hashContent('hello');
    expect(h1).toBe(h2);
    expect(h1).toHaveLength(16);
    expect(/^[0-9a-f]{16}$/.test(h1)).toBe(true);
  });

  it('hashContent produces different hashes for different content', () => {
    expect(hashContent('aaa')).not.toBe(hashContent('bbb'));
  });
});
