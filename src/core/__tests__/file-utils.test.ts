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
});
