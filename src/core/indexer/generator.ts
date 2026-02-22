import { FileMap, ICodeParser, RepoMapOptions } from '../../types/indexer.js';
import * as path from 'path';

/**
 * Generates a compact Repo Map from extracted symbols.
 */
export class RepoMapGenerator {
  constructor(private parser: ICodeParser) {}

  /**
   * Parse workspace files and return structured FileMap data.
   * Used by code-intel tools (get_symbol_definition, find_references)
   * to search symbols without formatting overhead.
   */
  async parseFiles(workspaceRoot: string, files: string[]): Promise<FileMap[]> {
    const fileMaps: FileMap[] = [];
    const graph: Record<string, string[]> = {};

    for (const file of files) {
      try {
        const fullPath = path.isAbsolute(file) ? file : path.join(workspaceRoot, file);
        const content = await import('fs/promises').then((fs) => fs.readFile(fullPath, 'utf-8'));
        const symbols = await this.parser.parse(file, content);
        fileMaps.push({
          path: path.relative(workspaceRoot, fullPath),
          symbols,
          rank: 0,
        });
        graph[file] = this.extractImports(content);
      } catch {
        // Skip unreadable files
      }
    }

    this.rankFiles(fileMaps, graph);
    return fileMaps;
  }

  async generate(
    workspaceRoot: string,
    files: string[],
    options: RepoMapOptions = {},
  ): Promise<string> {
    const fileMaps: FileMap[] = [];

    // 1. Parse all files and build dependency graph
    const graph: Record<string, string[]> = {};

    for (const file of files) {
      try {
        const fullPath = path.isAbsolute(file) ? file : path.join(workspaceRoot, file);
        const content = await import('fs/promises').then((fs) => fs.readFile(fullPath, 'utf-8'));

        const symbols = await this.parser.parse(file, content);
        fileMaps.push({
          path: path.relative(workspaceRoot, fullPath),
          symbols,
          rank: 0,
        });

        // Simple import extraction for ranking
        const imports = this.extractImports(content);
        graph[file] = imports;
      } catch {
        // Skip files that can't be read
      }
    }

    // 2. Rank files based on importance (PageRank-ish)
    this.rankFiles(fileMaps, graph);

    // 3. Sort by rank descending
    fileMaps.sort((a, b) => b.rank - a.rank);

    // 4. Format the output
    return this.formatMap(fileMaps, options);
  }

  private extractImports(content: string): string[] {
    const imports: string[] = [];
    const re = /import\s+.*\s+from\s+['"](.*)['"]/g;
    let match;
    while ((match = re.exec(content)) !== null) {
      imports.push(match[1]);
    }
    return imports;
  }

  private rankFiles(fileMaps: FileMap[], graph: Record<string, string[]>) {
    const incoming: Record<string, number> = {};

    for (const file in graph) {
      for (const imp of graph[file]) {
        // Resolve simple relative imports
        // This is very basic; real implementation would need better resolution
        incoming[imp] = (incoming[imp] || 0) + 1;
      }
    }

    for (const fm of fileMaps) {
      const fileName = path.basename(fm.path, path.extname(fm.path));
      fm.rank = (incoming[fm.path] || incoming[fileName] || 0) + 1;
    }
  }

  private formatMap(fileMaps: FileMap[], options: RepoMapOptions): string {
    let output = 'REPO MAP:\n';
    let currentTokens = 0;
    const maxTokens = options.maxTokens || 2048;

    for (const fm of fileMaps) {
      if (currentTokens > maxTokens) break;

      let fileBlock = `${fm.path}:\n`;
      if (fm.symbols.length > 0) {
        for (const sym of fm.symbols) {
          fileBlock += `│ ${sym.signature}\n`;
        }
      }
      fileBlock += '\n';

      // Very rough token estimation
      currentTokens += fileBlock.length / 4;
      output += fileBlock;
    }

    return output;
  }
}
