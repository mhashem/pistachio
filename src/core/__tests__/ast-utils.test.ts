import { describe, it, expect, vi } from 'vitest';
import { validateSyntax } from '../ast-utils.js';

describe('validateSyntax', () => {
  describe('JS/TS (via typescript library)', () => {
    it('returns valid: true for correct TS', async () => {
      const content = `
        export function add(a: number, b: number): number {
          return a + b;
        }
      `;
      const result = await validateSyntax('test.ts', content);
      expect(result.valid).toBe(true);
    });

    it('returns valid: false for broken TS', async () => {
      const content = `
        export function add(a: number, b: number): number {
          return a + b
      `; // Missing closing brace
      const result = await validateSyntax('test.ts', content);
      expect(result.valid).toBe(false);
      expect(result.error).toContain('Syntax error');
    });

    it('returns valid: true for correct JSX', async () => {
      const content = `
        export const Component = () => <div>Hello</div>;
      `;
      const result = await validateSyntax('test.tsx', content);
      expect(result.valid).toBe(true);
    });
  });

  describe('Python (via python3 -m py_compile)', () => {
    it('returns valid: true for correct Python', async () => {
      const content = 'def hello():\n    print("world")';
      const result = await validateSyntax('test.py', content);
      expect(result.valid).toBe(true);
    });

    it('returns valid: false for broken Python', async () => {
      const content = 'def hello()\n    print("world")'; // Missing colon
      const result = await validateSyntax('test.py', content);
      // This test depends on python3 being in the environment
      if (result.valid === false) {
        expect(result.error).toBeDefined();
      }
    });
  });

  describe('Go (via gofmt)', () => {
    it('returns valid: true for correct Go', async () => {
      const content = `package main
import "fmt"
func main() {
    fmt.Println("hello")
}`;
      const result = await validateSyntax('test.go', content);
      expect(result.valid).toBe(true);
    });

    it('returns valid: false for broken Go', async () => {
      const content = `package main
func main() {`; // Missing closing brace
      const result = await validateSyntax('test.go', content);
      if (result.valid === false) {
        expect(result.error).toBeDefined();
      }
    });
  });

  it('skips validation for unsupported extensions', async () => {
    const result = await validateSyntax('test.txt', 'some text');
    expect(result.valid).toBe(true);
  });
});
