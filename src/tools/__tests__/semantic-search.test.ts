import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SemanticSearchTool } from '../semantic-search.js';
import type { SemanticIndex, SemanticSearchResult } from '../../core/indexer/semantic-index.js';

/**
 * Build a mock SemanticIndex with configurable ready/indexing state.
 */
function makeMockIndex(
  overrides: {
    ready?: boolean;
    indexing?: boolean;
    searchResults?: SemanticSearchResult[];
  } = {},
): SemanticIndex {
  const { ready = true, indexing = false, searchResults = [] } = overrides;

  return {
    isReady: vi.fn(() => ready),
    isIndexing: vi.fn(() => indexing),
    search: vi.fn(async () => searchResults),
    index: vi.fn(),
    close: vi.fn(),
  } as unknown as SemanticIndex;
}

describe('SemanticSearchTool', () => {
  let ref: { current: SemanticIndex | null };

  beforeEach(() => {
    ref = { current: null };
  });

  // ── Metadata ───────────────────────────────────────────────────────

  it('has the correct name and isSafe flag', () => {
    const tool = new SemanticSearchTool(ref);
    expect(tool.name).toBe('semantic_search');
    expect(tool.isSafe).toBe(true);
  });

  it('declares query as a required parameter', () => {
    const tool = new SemanticSearchTool(ref);
    expect(tool.parameters.required).toContain('query');
    expect(tool.parameters.properties.query).toBeDefined();
    expect(tool.parameters.properties.max_results).toBeDefined();
    expect(tool.parameters.properties.file_pattern).toBeDefined();
  });

  // ── Index not available ────────────────────────────────────────────

  it('returns fallback message when index ref is null', async () => {
    const tool = new SemanticSearchTool(ref);
    const result = await tool.execute({ query: 'auth headers' });
    expect(result).toContain('not available');
    expect(result).toContain('search_files');
  });

  it('returns indexing message when index is building', async () => {
    ref.current = makeMockIndex({ ready: false, indexing: true });
    const tool = new SemanticSearchTool(ref);

    const result = await tool.execute({ query: 'error handling' });
    expect(result).toContain('building in the background');
  });

  it('returns not-available message when index exists but is not ready and not indexing', async () => {
    ref.current = makeMockIndex({ ready: false, indexing: false });
    const tool = new SemanticSearchTool(ref);

    const result = await tool.execute({ query: 'something' });
    expect(result).toContain('not available');
  });

  // ── Successful search ──────────────────────────────────────────────

  it('calls search with correct arguments and formats results', async () => {
    const searchResults: SemanticSearchResult[] = [
      {
        filePath: 'src/auth.ts',
        startLine: 10,
        endLine: 25,
        content: 'function parseAuthHeader(req) { ... }',
        score: 0.92,
        symbolName: 'parseAuthHeader',
        symbolKind: 'function',
      },
      {
        filePath: 'src/middleware.ts',
        startLine: 1,
        endLine: 15,
        content: 'export const authMiddleware = ...',
        score: 0.74,
      },
    ];

    ref.current = makeMockIndex({ ready: true, searchResults });
    const tool = new SemanticSearchTool(ref);

    const result = await tool.execute({
      query: 'auth headers',
      max_results: 5,
      file_pattern: 'src/**',
    });

    // Verify search was called with the right params
    expect(ref.current.search).toHaveBeenCalledWith('auth headers', 5, 'src/**');

    // Verify formatted output
    expect(result).toContain('src/auth.ts:10-25');
    expect(result).toContain('(function: parseAuthHeader)');
    expect(result).toContain('92.0% match');
    expect(result).toContain('src/middleware.ts:1-15');
    expect(result).toContain('74.0% match');
    // Result without symbol should not have the symbol marker
    expect(result).not.toContain('(undefined:');
  });

  // ── Empty results ──────────────────────────────────────────────────

  it('returns no-matches message when search returns empty array', async () => {
    ref.current = makeMockIndex({ ready: true, searchResults: [] });
    const tool = new SemanticSearchTool(ref);

    const result = await tool.execute({ query: 'nonexistent feature' });
    expect(result).toContain('No semantic matches found');
    expect(result).toContain('search_files');
  });

  // ── Content truncation ─────────────────────────────────────────────

  it('truncates long content in results', async () => {
    const longContent = 'x'.repeat(600);
    const searchResults: SemanticSearchResult[] = [
      {
        filePath: 'big.ts',
        startLine: 1,
        endLine: 100,
        content: longContent,
        score: 0.8,
      },
    ];

    ref.current = makeMockIndex({ ready: true, searchResults });
    const tool = new SemanticSearchTool(ref);

    const result = await tool.execute({ query: 'big function' });
    expect(result).toContain('... (truncated)');
    // The content portion should be capped — full 600-char content should not appear
    expect(result).not.toContain(longContent);
  });

  // ── Default max_results ────────────────────────────────────────────

  it('defaults max_results to 10 when not provided', async () => {
    ref.current = makeMockIndex({ ready: true, searchResults: [] });
    const tool = new SemanticSearchTool(ref);

    await tool.execute({ query: 'anything' });
    expect(ref.current.search).toHaveBeenCalledWith('anything', 10, undefined);
  });
});
