/**
 * Types for the Repo Map Indexer.
 */

export interface CodeSymbol {
  name: string;
  kind: 'class' | 'method' | 'function' | 'interface' | 'variable';
  line: number;
  signature: string;
}

export interface FileMap {
  path: string;
  symbols: CodeSymbol[];
  rank: number; // Importance rank (0.0 to 1.0)
}

export interface RepoMapOptions {
  maxTokens?: number;
  excludePatterns?: string[];
}

export interface ICodeParser {
  parse(filePath: string, content: string): Promise<CodeSymbol[]>;
}
