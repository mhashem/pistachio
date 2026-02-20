import Parser from 'web-tree-sitter';
import * as path from 'path';
import { ICodeParser, CodeSymbol } from '../../types/indexer.js';
import { logger } from '../logger.js';

export class TreeSitterParser implements ICodeParser {
  private parser: Parser | null = null;
  private languages: Map<string, Parser.Language> = new Map();

  constructor(private wasmDir: string) {}

  async init() {
    if (this.parser) return;
    await Parser.init();
    this.parser = new Parser();
  }

  private async getLanguage(ext: string): Promise<Parser.Language | null> {
    const langMap: Record<string, string> = {
      '.ts': 'typescript',
      '.tsx': 'tsx',
      '.js': 'javascript',
      '.jsx': 'javascript',
      '.py': 'python',
      '.go': 'go',
      '.rs': 'rust',
    };

    const langName = langMap[ext];
    if (!langName) return null;

    if (this.languages.has(langName)) {
      return this.languages.get(langName)!;
    }

    try {
      const wasmPath = path.join(this.wasmDir, `tree-sitter-${langName}.wasm`);
      const lang = await Parser.Language.load(wasmPath);
      this.languages.set(langName, lang);
      return lang;
    } catch (error) {
      logger.error(`Failed to load Tree-sitter WASM for ${langName}: ${error}`);
      return null;
    }
  }

  async parse(filePath: string, content: string): Promise<CodeSymbol[]> {
    await this.init();
    const ext = path.extname(filePath);
    const lang = await this.getLanguage(ext);

    if (!lang || !this.parser) {
      return []; // Fallback to empty if language not supported or failed to load
    }

    this.parser.setLanguage(lang);
    const tree = this.parser.parse(content);
    
    // Simple queries for symbol extraction
    // In a real implementation, these would be more complex and language-specific
    const queryMap: Record<string, string> = {
      'typescript': `
        (class_declaration name: (identifier) @name) @symbol
        (function_declaration name: (identifier) @name) @symbol
        (method_definition name: (property_identifier) @name) @symbol
        (interface_declaration name: (identifier) @name) @symbol
      `,
      'tsx': `
        (class_declaration name: (identifier) @name) @symbol
        (function_declaration name: (identifier) @name) @symbol
        (method_definition name: (property_identifier) @name) @symbol
        (interface_declaration name: (identifier) @name) @symbol
      `,
      'javascript': `
        (class_declaration name: (identifier) @name) @symbol
        (function_declaration name: (identifier) @name) @symbol
        (method_definition name: (property_identifier) @name) @symbol
      `
    };

    const langName = lang.name === 'typescript' && ext === '.tsx' ? 'tsx' : lang.name;
    const queryString = queryMap[langName] || queryMap['javascript'];
    
    try {
      const query = lang.query(queryString);
      const captures = query.captures(tree.rootNode);
      
      const symbols: CodeSymbol[] = [];
      const lines = content.split('\n');

      for (let i = 0; i < captures.length; i++) {
        const capture = captures[i];
        if (capture.name === 'symbol') {
          const node = capture.node;
          const nameNode = captures.find(c => c.name === 'name' && c.node.parent === node);
          
          if (nameNode) {
            const startRow = node.startPosition.row;
            symbols.push({
              name: nameNode.node.text,
              kind: this.mapKind(node.type),
              line: startRow + 1,
              signature: lines[startRow].trim()
            });
          }
        }
      }

      return symbols;
    } catch (error) {
      logger.error(`Query execution failed for ${filePath}: ${error}`);
      return [];
    }
  }

  private mapKind(type: string): CodeSymbol['kind'] {
    if (type.includes('class_declaration')) return 'class';
    if (type.includes('method_definition')) return 'method';
    if (type.includes('interface_declaration')) return 'interface';
    if (type.includes('variable_declaration')) return 'variable';
    if (type.includes('function_declaration')) return 'function';
    return 'function';
  }
}
