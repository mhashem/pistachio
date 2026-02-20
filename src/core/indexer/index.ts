import { RegexParser } from './regex-parser.js';
import { RepoMapGenerator } from './generator.js';
import { RepoMapOptions } from '../../types/indexer.js';

/**
 * Orchestrates the codebase indexing process.
 */
export class CodebaseIndexer {
  private generator: RepoMapGenerator;

  constructor() {
    // For now we use the RegexParser as default
    // In the future we can try TreeSitterParser and fallback to Regex
    const parser = new RegexParser();
    this.generator = new RepoMapGenerator(parser);
  }

  async index(
    workspaceRoot: string,
    files: string[],
    options: RepoMapOptions = {},
  ): Promise<string> {
    return this.generator.generate(workspaceRoot, files, options);
  }
}
