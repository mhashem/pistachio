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

  describe('near misses and ambiguity', () => {
    it('refuses a near-miss old_string instead of overwriting the closest block', () => {
      // The model remembers a stale value; applying it would silently revert 60_000.
      const source = `export const http = {\n  timeoutMs: 60_000,\n  retries: 3,\n};`;
      const edits = [
        {
          old_string: `export const http = {\n  timeoutMs: 30_000,\n  retries: 3,\n};`,
          new_string: `export const http = {\n  timeoutMs: 30_000,\n  retries: 5,\n};`,
        },
      ];
      expect(() => applyEdits(source, edits)).toThrow(/old_string not found/);
    });

    it('rejects an unrelated old_string', () => {
      const source = `function greet() {\n  console.log('hello');\n}`;
      const edits = [
        {
          old_string: `function completelyDifferent() {\n  doSomethingElse();\n}`,
          new_string: 'replacement',
        },
      ];
      expect(() => applyEdits(source, edits)).toThrow(/old_string not found/);
    });

    it('refuses an old_string that matches more than one location', () => {
      const source = 'retries = 3\n# later\nretries = 3\n';
      expect(() =>
        applyEdits(source, [{ old_string: 'retries = 3', new_string: 'retries = 5' }], 'a.py'),
      ).toThrow(/matches more than one location in "a\.py"/);
    });

    it('refuses an ambiguous whitespace-insensitive match too', () => {
      const source = 'if (a) {\n    return 1;\n}\nif (b) {\n  return 1;\n}';
      // Tab-indented: no exact match, but two matches once whitespace is ignored.
      expect(() =>
        applyEdits(source, [{ old_string: '\treturn 1;', new_string: '\treturn 2;' }]),
      ).toThrow(/more than one location/);
    });

    it("writes $&, $$ and $' in new_string literally", () => {
      const result = applyEdits('foo(bar);\n', [
        { old_string: 'foo(bar);', new_string: "s.replace(re, '\\\\$&'); // $$5 $'" },
      ]);
      expect(result).toBe("s.replace(re, '\\\\$&'); // $$5 $'\n");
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

  describe('error messages', () => {
    it('names the file and tells the model to re-read it', () => {
      const source = `function alpha() {\n  return 1;\n}`;
      const edits = [
        {
          old_string: `function zzzzzzzzzz() {\n  return 999999;\n}`,
          new_string: 'replacement',
        },
      ];
      expect(() => applyEdits(source, edits, 'example.ts')).toThrow(
        /old_string not found in "example.ts".*Re-read the file/,
      );
    });
  });
});
