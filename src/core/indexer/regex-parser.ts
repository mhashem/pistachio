import { CodeSymbol, ICodeParser } from '../../types/indexer.js';

/**
 * Fallback parser that uses Regex to extract symbols.
 * Useful when Tree-sitter WASM is not available or fails to load.
 */
export class RegexParser implements ICodeParser {
  async parse(_filePath: string, content: string): Promise<CodeSymbol[]> {
    const symbols: CodeSymbol[] = [];
    const lines = content.split('\n');

    const patterns = [
      { re: /class\s+([a-zA-Z0-9_$]+)/g, kind: 'class' as const },
      { re: /interface\s+([a-zA-Z0-9_$]+)/g, kind: 'interface' as const },
      { re: /function\s+([a-zA-Z0-9_$]+)/g, kind: 'function' as const },
      {
        re: /const\s+([a-zA-Z0-9_$]+)\s*=\s*(?:async\s*)?\([^)]*\)\s*=>/g,
        kind: 'function' as const,
      },
      {
        re: /(?:public|private|protected|async)?\s*([a-zA-Z0-9_$]+)\s*\([^)]*\)\s*[:{]/g,
        kind: 'method' as const,
      },
    ];

    const IGNORED_NAMES = new Set(['constructor', 'if', 'for', 'while', 'switch', 'catch']);

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (line.startsWith('//') || line.startsWith('/*')) continue;

      const lineSymbols: CodeSymbol[] = [];

      for (const { re, kind } of patterns) {
        let match;
        re.lastIndex = 0;
        while ((match = re.exec(line)) !== null) {
          const name = match[1];
          if (IGNORED_NAMES.has(name)) continue;

          // Check if we already found this symbol name on this line to prevent duplicates from overlapping regex
          if (!lineSymbols.some((s) => s.name === name)) {
            lineSymbols.push({
              name,
              kind,
              line: i + 1,
              signature: line.replace('{', '').trim(),
            });
          }
        }
      }

      symbols.push(...lineSymbols);
    }

    return symbols;
  }
}
