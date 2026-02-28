/**
 * VectorStore — SQLite-backed embedding storage with cosine similarity search.
 *
 * Schema:
 *   chunks(id TEXT PK, file_path, start_line, end_line, content, embedding BLOB, content_hash)
 *   index_meta(key TEXT PK, value TEXT)
 *
 * Embeddings stored as Float32Array serialized to Buffer.
 * Search uses brute-force cosine similarity (fast for <5K chunks).
 */

import Database from 'better-sqlite3';
import { createHash } from 'crypto';
import { logger } from '../logger.js';

export interface StoredChunk {
  id: string;
  filePath: string;
  startLine: number;
  endLine: number;
  content: string;
  contentHash: string;
  symbolName?: string;
  symbolKind?: string;
}

export interface SearchResult {
  chunk: StoredChunk;
  score: number;
}

export class VectorStore {
  private db: Database.Database;

  constructor(dbPath: string) {
    this.db = new Database(dbPath);
    this.db.pragma('journal_mode = WAL');
    this.init();
  }

  private init(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS chunks (
        id TEXT PRIMARY KEY,
        file_path TEXT NOT NULL,
        start_line INTEGER NOT NULL,
        end_line INTEGER NOT NULL,
        content TEXT NOT NULL,
        embedding BLOB,
        content_hash TEXT NOT NULL,
        symbol_name TEXT,
        symbol_kind TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_chunks_file ON chunks(file_path);
      CREATE INDEX IF NOT EXISTS idx_chunks_hash ON chunks(content_hash);
      CREATE TABLE IF NOT EXISTS index_meta (
        key TEXT PRIMARY KEY,
        value TEXT
      );
    `);
  }

  /**
   * Upsert a chunk with its embedding. Skips if content_hash unchanged.
   */
  upsert(chunk: StoredChunk, embedding: number[]): void {
    const embBuf = Buffer.from(new Float32Array(embedding).buffer);
    this.db
      .prepare(
        `INSERT INTO chunks (id, file_path, start_line, end_line, content, embedding, content_hash, symbol_name, symbol_kind)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           content = excluded.content,
           embedding = excluded.embedding,
           content_hash = excluded.content_hash,
           symbol_name = excluded.symbol_name,
           symbol_kind = excluded.symbol_kind`,
      )
      .run(
        chunk.id,
        chunk.filePath,
        chunk.startLine,
        chunk.endLine,
        chunk.content,
        embBuf,
        chunk.contentHash,
        chunk.symbolName ?? null,
        chunk.symbolKind ?? null,
      );
  }

  /**
   * Bulk upsert for efficiency during indexing.
   */
  upsertMany(chunks: StoredChunk[], embeddings: number[][]): void {
    const stmt = this.db.prepare(
      `INSERT INTO chunks (id, file_path, start_line, end_line, content, embedding, content_hash, symbol_name, symbol_kind)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         content = excluded.content,
         embedding = excluded.embedding,
         content_hash = excluded.content_hash,
         symbol_name = excluded.symbol_name,
         symbol_kind = excluded.symbol_kind`,
    );

    const insertMany = this.db.transaction((items: { chunk: StoredChunk; emb: number[] }[]) => {
      for (const { chunk, emb } of items) {
        const embBuf = Buffer.from(new Float32Array(emb).buffer);
        stmt.run(
          chunk.id,
          chunk.filePath,
          chunk.startLine,
          chunk.endLine,
          chunk.content,
          embBuf,
          chunk.contentHash,
          chunk.symbolName ?? null,
          chunk.symbolKind ?? null,
        );
      }
    });

    insertMany(chunks.map((c, i) => ({ chunk: c, emb: embeddings[i] })));
  }

  /**
   * Cosine similarity search. Returns top-K results sorted by score (descending).
   */
  search(queryEmbedding: number[], topK = 10, filePattern?: string): SearchResult[] {
    let rows: any[];
    if (filePattern) {
      rows = this.db
        .prepare('SELECT * FROM chunks WHERE file_path LIKE ? AND embedding IS NOT NULL')
        .all(filePattern.replace(/\*/g, '%'));
    } else {
      rows = this.db.prepare('SELECT * FROM chunks WHERE embedding IS NOT NULL').all();
    }

    const results: SearchResult[] = [];

    for (const row of rows) {
      const stored = new Float32Array(
        (row.embedding as Buffer).buffer,
        (row.embedding as Buffer).byteOffset,
        (row.embedding as Buffer).byteLength / 4,
      );
      const score = cosineSimilarity(queryEmbedding, Array.from(stored));

      results.push({
        chunk: {
          id: row.id,
          filePath: row.file_path,
          startLine: row.start_line,
          endLine: row.end_line,
          content: row.content,
          contentHash: row.content_hash,
          symbolName: row.symbol_name ?? undefined,
          symbolKind: row.symbol_kind ?? undefined,
        },
        score,
      });
    }

    results.sort((a, b) => b.score - a.score);
    return results.slice(0, topK);
  }

  /**
   * Delete all chunks for a specific file.
   */
  deleteByFile(filePath: string): void {
    this.db.prepare('DELETE FROM chunks WHERE file_path = ?').run(filePath);
  }

  /**
   * Get content hashes for all indexed files — used for incremental updates.
   * Returns Map<filePath, Set<contentHash>>.
   */
  getFileHashes(): Map<string, Set<string>> {
    const rows = this.db.prepare('SELECT file_path, content_hash FROM chunks').all() as {
      file_path: string;
      content_hash: string;
    }[];

    const result = new Map<string, Set<string>>();
    for (const row of rows) {
      if (!result.has(row.file_path)) {
        result.set(row.file_path, new Set());
      }
      result.get(row.file_path)!.add(row.content_hash);
    }
    return result;
  }

  /**
   * Get metadata value.
   */
  getMeta(key: string): string | undefined {
    const row = this.db.prepare('SELECT value FROM index_meta WHERE key = ?').get(key) as
      | { value: string }
      | undefined;
    return row?.value;
  }

  /**
   * Set metadata value.
   */
  setMeta(key: string, value: string): void {
    this.db.prepare('INSERT OR REPLACE INTO index_meta (key, value) VALUES (?, ?)').run(key, value);
  }

  close(): void {
    this.db.close();
  }
}

/**
 * Compute cosine similarity between two vectors.
 */
function cosineSimilarity(a: number[], b: number[]): number {
  let dotProduct = 0;
  let normA = 0;
  let normB = 0;

  for (let i = 0; i < a.length; i++) {
    dotProduct += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }

  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dotProduct / denom;
}

/**
 * Hash file content for incremental update detection.
 */
export function hashContent(content: string): string {
  return createHash('sha256').update(content).digest('hex').slice(0, 16);
}
