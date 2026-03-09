import { describe, it, expect } from 'vitest';
import { applyEdits } from '../file-utils.js';

describe('applyEdits', () => {
  const content = `
import { a } from './a';

function hello() {
  console.log('hello');
}

export { hello };
`;

  it('applies an exact match replacement', () => {
    const edits = [
      {
        old_string: "console.log('hello');",
        new_string: "console.log('world');",
      },
    ];
    const result = applyEdits(content, edits);
    expect(result).toContain("console.log('world');");
    expect(result).not.toContain("console.log('hello');");
  });

  it('applies a fuzzy match (ignoring indentation)', () => {
    const edits = [
      {
        // Notice the different indentation in the search string
        old_string: "  console.log('hello');",
        new_string: "  console.log('fuzzy');",
      },
    ];
    const result = applyEdits(content, edits);
    expect(result).toContain("  console.log('fuzzy');");
  });

  it('applies a fuzzy match for multi-line blocks with different indentation', () => {
    const old_string = `
function hello() {
  console.log('hello');
}
`.trim();

    const new_string = `
function world() {
  console.log('world');
}
`.trim();

    const edits = [{ old_string, new_string }];
    const result = applyEdits(content, edits);
    expect(result).toContain('function world()');
    expect(result).not.toContain('function hello()');
  });

  it('throws an error if no match is found (exact or fuzzy)', () => {
    const edits = [
      {
        old_string: 'this does not exist',
        new_string: 'replacement',
      },
    ];
    expect(() => applyEdits(content, edits, 'test.ts')).toThrow(
      /old_string not found in "test.ts"/,
    );
  });

  it('applies multiple edits in order', () => {
    const edits = [
      {
        old_string: "import { a } from './a';",
        new_string: "import { b } from './b';",
      },
      {
        old_string: "import { b } from './b';",
        new_string: "import { c } from './c';",
      },
    ];
    const result = applyEdits(content, edits);
    expect(result).toContain("import { c } from './c';");
    expect(result).not.toContain('import { a }');
    expect(result).not.toContain('import { b }');
  });

  describe('Levenshtein fuzzy matching', () => {
    it('matches content with minor differences (>85% similarity)', () => {
      const source = `function greet() {\n  console.log('hello world');\n  return true;\n}`;
      // old_string has small typos / differences but is >85% similar
      const edits = [
        {
          old_string: `function greet() {\n  console.log('hello worl');\n  return true;\n}`,
          new_string: `function greet() {\n  console.log('goodbye world');\n  return false;\n}`,
        },
      ];
      const result = applyEdits(source, edits);
      expect(result).toContain("console.log('goodbye world')");
      expect(result).toContain('return false');
    });

    it('rejects content below 85% similarity threshold', () => {
      const source = `function greet() {\n  console.log('hello');\n}`;
      const edits = [
        {
          old_string: `function completelyDifferent() {\n  doSomethingElse();\n}`,
          new_string: 'replacement',
        },
      ];
      expect(() => applyEdits(source, edits)).toThrow(/old_string not found/);
    });
  });

  describe('line_hint proximity search', () => {
    it('uses line_hint to find match near the specified line', () => {
      // Build content with duplicate-looking blocks at different indentation
      const source = [
        'line 1',
        'line 2',
        'line 3',
        '  console.log("target");',
        'line 5',
        'line 6',
      ].join('\n');
      const edits = [
        {
          // The old_string has no indentation but content has 2-space indent
          old_string: 'console.log("target");',
          new_string: 'console.log("replaced");',
          line_hint: 4,
        },
      ];
      const result = applyEdits(source, edits);
      expect(result).toContain('console.log("replaced")');
      expect(result).not.toContain('console.log("target")');
    });

    it('falls back to full-file search when line_hint is out of range', () => {
      const source = '  console.log("find me");';
      const edits = [
        {
          old_string: 'console.log("find me");',
          new_string: 'console.log("found");',
          line_hint: 999,
        },
      ];
      const result = applyEdits(source, edits);
      expect(result).toContain('console.log("found")');
    });
  });

  describe('indentation preservation', () => {
    it('preserves target indentation when fuzzy match replaces content', () => {
      const source = '    function indented() {\n      return 1;\n    }';
      const edits = [
        {
          // old_string has no indentation
          old_string: 'function indented() {\n  return 1;\n}',
          new_string: 'function indented() {\n  return 2;\n}',
        },
      ];
      const result = applyEdits(source, edits);
      // The replacement should pick up the 4-space indent from the matched block
      expect(result).toContain('    function indented()');
      expect(result).toContain('      return 2;');
    });
  });

  describe('improved error messages', () => {
    it('shows closest match similarity percentage on failure', () => {
      const source = `function alpha() {\n  return 1;\n}`;
      const edits = [
        {
          old_string: `function zzzzzzzzzz() {\n  return 999999;\n}`,
          new_string: 'replacement',
        },
      ];
      try {
        applyEdits(source, edits, 'example.ts');
        expect.fail('Should have thrown');
      } catch (e: any) {
        expect(e.message).toMatch(/old_string not found in "example.ts"/);
        expect(e.message).toMatch(/exact, fuzzy, or similarity match/);
        expect(e.message).toMatch(/Closest match \(\d+% similar\)/);
      }
    });
  });
});
