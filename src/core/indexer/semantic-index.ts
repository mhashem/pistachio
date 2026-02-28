/**
 * SemanticIndex — Orchestrates chunker → embedder → store pipeline.
 *
 * Supports:
 * - Full indexing of a file list
 * - Incremental updates (hash-based diffing, only re-embeds changed files)
 * - Semantic search via cosine similarity
 */

import * as fs from 'fs/promises';
import * as path from 'path';
import { FileChunker, type Chunk } from './chunker.js';
import { EmbeddingService } from './embeddings.js';
import { VectorStore, hashContent, type SearchResult } from './vector-store.js';
import type { CodebaseIndexer } from './index.js';
import { logger } from '../logger.js';

export interface SemanticSearchResult {
  filePath: string;
  startLine: number;
  endLine: number;
  content: string;
  score: number;
  symbolName?: string;
  symbolKind?: string;
}

export interface SemanticIndexOptions {
  /** Force full re-index even if hashes match. */
  force?: boolean;
}

export class SemanticIndex {
  private chunker = new FileChunker();
  private embedder: EmbeddingService;
  private store: VectorStore;
  private indexer: CodebaseIndexer;
  private ready = false;
  private indexing = false;

  constructor(embeddingModel: any, dbPath: string, indexer: CodebaseIndexer) {
    this.embedder = new EmbeddingService(embeddingModel);
    this.store = new VectorStore(dbPath);
    this.indexer = indexer;
  }

  /**
   * Index files — full or incremental (hash-based diffing).
   */
  async index(
    workspaceRoot: string,
    files: string[],
    options: SemanticIndexOptions = {},
  ): Promise<{ indexed: number; skipped: number }> {
    if (this.indexing) {
      logger.debug('[SemanticIndex] Already indexing, skipping');
      return { indexed: 0, skipped: 0 };
    }

    this.indexing = true;
    const startTime = Date.now();

    try {
      // Read file contents
      const fileContents = new Map<string, string>();
      for (const file of files) {
        try {
          const content = await fs.readFile(path.join(workspaceRoot, file), 'utf-8');
          fileContents.set(file, content);
        } catch {
          // Skip unreadable files
        }
      }

      // Determine which files need re-embedding
      const existingHashes = options.force ? new Map() : this.store.getFileHashes();
      const changedFiles = new Map<string, string>();
      let skipped = 0;

      for (const [filePath, content] of fileContents) {
        const hash = hashContent(content);
        const existing = existingHashes.get(filePath);

        if (!options.force && existing && existing.has(hash)) {
          skipped++;
          continue;
        }

        changedFiles.set(filePath, content);
        // Remove old chunks for this file before re-indexing
        this.store.deleteByFile(filePath);
      }

      if (changedFiles.size === 0) {
        this.ready = true;
        logger.info(
          `[SemanticIndex] No changes detected, ${skipped} files up-to-date (${Date.now() - startTime}ms)`,
        );
        return { indexed: 0, skipped };
      }

      // Get symbol data for changed files
      const fileMaps = await this.indexer.getFileMaps(
        workspaceRoot,
        Array.from(changedFiles.keys()),
      );

      // Chunk
      const chunks = this.chunker.chunk(fileMaps, changedFiles);

      if (chunks.length === 0) {
        this.ready = true;
        return { indexed: 0, skipped };
      }

      // Embed
      const texts = chunks.map((c) => c.content);
      const embeddings = await this.embedder.embedMany(texts);

      // Store
      const storedChunks = chunks.map((c) => ({
        id: c.id,
        filePath: c.filePath,
        startLine: c.startLine,
        endLine: c.endLine,
        content: c.content,
        contentHash: hashContent(c.content),
        symbolName: c.symbolName,
        symbolKind: c.symbolKind,
      }));

      this.store.upsertMany(storedChunks, embeddings);
      this.store.setMeta('lastIndexTime', new Date().toISOString());

      this.ready = true;
      const elapsed = Date.now() - startTime;
      logger.info(
        `[SemanticIndex] Indexed ${chunks.length} chunks from ${changedFiles.size} files in ${elapsed}ms (${skipped} unchanged)`,
      );

      return { indexed: changedFiles.size, skipped };
    } finally {
      this.indexing = false;
    }
  }

  /**
   * Search the vector index using natural language query.
   */
  async search(query: string, topK = 10, filePattern?: string): Promise<SemanticSearchResult[]> {
    if (!this.ready) return [];

    const queryEmbedding = await this.embedder.embed(query);
    const results = this.store.search(queryEmbedding, topK, filePattern);

    return results.map((r: SearchResult) => ({
      filePath: r.chunk.filePath,
      startLine: r.chunk.startLine,
      endLine: r.chunk.endLine,
      content: r.chunk.content,
      score: r.score,
      symbolName: r.chunk.symbolName,
      symbolKind: r.chunk.symbolKind,
    }));
  }

  isReady(): boolean {
    return this.ready;
  }

  isIndexing(): boolean {
    return this.indexing;
  }

  close(): void {
    this.store.close();
  }
}
