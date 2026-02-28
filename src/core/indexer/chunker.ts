/**
 * FileChunker — Hybrid symbol-aware + fixed-size chunking for RAG.
 *
 * Uses CodebaseIndexer.getFileMaps() for symbol boundaries when available,
 * falls back to fixed-size chunks (~1500 chars with 3-line overlap) for
 * files with no symbols (JSON, Markdown, config).
 */

import { createHash } from 'crypto';
import type { FileMap, CodeSymbol } from '../../types/indexer.js';

export interface Chunk {
  id: string;
  filePath: string;
  startLine: number;
  endLine: number;
  content: string;
  symbolName?: string;
  symbolKind?: CodeSymbol['kind'];
}

const FIXED_CHUNK_SIZE = 1500;
const OVERLAP_LINES = 3;

/**
 * Deterministic chunk ID: sha256 of (filePath + startLine + endLine).
 */
function chunkId(filePath: string, startLine: number, endLine: number): string {
  return createHash('sha256')
    .update(`${filePath}:${startLine}:${endLine}`)
    .digest('hex')
    .slice(0, 16);
}

export class FileChunker {
  /**
   * Chunk files using symbol boundaries where available, fixed-size otherwise.
   *
   * @param fileMaps - Symbol data from CodebaseIndexer.getFileMaps()
   * @param fileContents - Map of relative file path → file content string
   */
  chunk(fileMaps: FileMap[], fileContents: Map<string, string>): Chunk[] {
    const chunks: Chunk[] = [];
    const fileMapIndex = new Map(fileMaps.map((fm) => [fm.path, fm]));

    for (const [filePath, content] of fileContents) {
      const fileMap = fileMapIndex.get(filePath);
      const lines = content.split('\n');

      if (fileMap && fileMap.symbols.length > 0) {
        chunks.push(...this.chunkBySymbols(filePath, lines, fileMap.symbols));
      } else {
        chunks.push(...this.chunkBySize(filePath, lines));
      }
    }

    return chunks;
  }

  /**
   * Symbol-aware chunking: each symbol becomes one chunk.
   * Lines between symbols are attached to the preceding symbol.
   */
  private chunkBySymbols(filePath: string, lines: string[], symbols: CodeSymbol[]): Chunk[] {
    const sorted = [...symbols].sort((a, b) => a.line - b.line);
    const chunks: Chunk[] = [];

    for (let i = 0; i < sorted.length; i++) {
      const sym = sorted[i];
      const startLine = sym.line;
      const endLine = i + 1 < sorted.length ? sorted[i + 1].line - 1 : lines.length;

      const content = lines.slice(startLine - 1, endLine).join('\n');
      if (!content.trim()) continue;

      chunks.push({
        id: chunkId(filePath, startLine, endLine),
        filePath,
        startLine,
        endLine,
        content,
        symbolName: sym.name,
        symbolKind: sym.kind,
      });
    }

    // Leading lines before the first symbol
    if (sorted.length > 0 && sorted[0].line > 1) {
      const endLine = sorted[0].line - 1;
      const content = lines.slice(0, endLine).join('\n');
      if (content.trim()) {
        chunks.unshift({
          id: chunkId(filePath, 1, endLine),
          filePath,
          startLine: 1,
          endLine,
          content,
        });
      }
    }

    return chunks;
  }

  /**
   * Fixed-size chunking with line overlap for files without symbols.
   */
  private chunkBySize(filePath: string, lines: string[]): Chunk[] {
    const chunks: Chunk[] = [];
    let i = 0;

    while (i < lines.length) {
      let charCount = 0;
      let endIdx = i;

      while (endIdx < lines.length && charCount < FIXED_CHUNK_SIZE) {
        charCount += lines[endIdx].length + 1;
        endIdx++;
      }

      const content = lines.slice(i, endIdx).join('\n');
      if (content.trim()) {
        chunks.push({
          id: chunkId(filePath, i + 1, endIdx),
          filePath,
          startLine: i + 1,
          endLine: endIdx,
          content,
        });
      }

      i = Math.max(i + 1, endIdx - OVERLAP_LINES);
    }

    return chunks;
  }
}
