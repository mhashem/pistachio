/**
 * SemanticSearchTool — Natural language codebase search via RAG embeddings.
 *
 * Falls back to regex-based search_files if the semantic index isn't ready yet.
 */

import type { Tool } from '../types/tools.js';
import type { SemanticIndex } from '../core/indexer/semantic-index.js';

export class SemanticSearchTool implements Tool {
  name = 'semantic_search';
  description =
    'Search the codebase using natural language queries (e.g., "where do we parse auth headers"). ' +
    'Returns ranked code snippets with file paths and line numbers. ' +
    'More effective than regex search for conceptual queries.';
  isSafe = true;
  parameters = {
    type: 'object' as const,
    properties: {
      query: {
        type: 'string',
        description: 'Natural language search query describing what you are looking for',
      },
      max_results: {
        type: 'number',
        description: 'Maximum number of results to return (default: 10)',
      },
      file_pattern: {
        type: 'string',
        description: 'Optional glob pattern to filter files (e.g., "src/**/*.ts")',
      },
    },
    required: ['query'],
  };

  constructor(private semanticIndexRef: { current: SemanticIndex | null }) {}

  async execute(args: {
    query: string;
    max_results?: number;
    file_pattern?: string;
  }): Promise<string> {
    const { query, max_results = 10, file_pattern } = args;
    const index = this.semanticIndexRef.current;

    if (!index || !index.isReady()) {
      const note = index?.isIndexing()
        ? 'Semantic index is building in the background. Results are from text matching only.'
        : 'Semantic index is not available. Use search_files for regex-based search.';
      return note;
    }

    const results = await index.search(query, max_results, file_pattern);

    if (results.length === 0) {
      return 'No semantic matches found. Try a different query or use search_files for regex search.';
    }

    const formatted = results.map((r, i) => {
      const symbol = r.symbolName ? ` (${r.symbolKind}: ${r.symbolName})` : '';
      const score = (r.score * 100).toFixed(1);
      const header = `[${i + 1}] ${r.filePath}:${r.startLine}-${r.endLine}${symbol} (${score}% match)`;
      // Truncate content to ~500 chars per result
      const content =
        r.content.length > 500 ? r.content.slice(0, 500) + '\n... (truncated)' : r.content;
      return `${header}\n${content}`;
    });

    return formatted.join('\n\n---\n\n');
  }
}
