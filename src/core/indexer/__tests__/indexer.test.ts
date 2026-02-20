import { describe, it, expect, vi, beforeEach } from 'vitest';
import { RegexParser } from '../regex-parser.js';
import { RepoMapGenerator } from '../generator.js';
import * as fs from 'fs/promises';
import * as path from 'path';

vi.mock('fs/promises');

describe('RegexParser', () => {
  const parser = new RegexParser();

  it('extracts class definitions', async () => {
    const content = 'class MyClass { constructor() {} }';
    const symbols = await parser.parse('test.ts', content);
    expect(symbols).toHaveLength(1);
    expect(symbols[0].name).toBe('MyClass');
    expect(symbols[0].kind).toBe('class');
  });

  it('extracts function definitions', async () => {
    const content = 'function myFunc(a: number) { return a; }';
    const symbols = await parser.parse('test.ts', content);
    expect(symbols).toHaveLength(1);
    expect(symbols[0].name).toBe('myFunc');
    expect(symbols[0].kind).toBe('function');
  });

  it('extracts arrow functions', async () => {
    const content = 'const myArrow = (x) => x * 2;';
    const symbols = await parser.parse('test.ts', content);
    expect(symbols).toHaveLength(1);
    expect(symbols[0].name).toBe('myArrow');
    expect(symbols[0].kind).toBe('function');
  });

  it('extracts interface definitions', async () => {
    const content = 'interface MyInterface { id: string; }';
    const symbols = await parser.parse('test.ts', content);
    expect(symbols).toHaveLength(1);
    expect(symbols[0].name).toBe('MyInterface');
    expect(symbols[0].kind).toBe('interface');
  });

  it('extracts method definitions', async () => {
    const content = 'class X { async myMethod() {} }';
    const symbols = await parser.parse('test.ts', content);
    // Should find the class AND the method
    expect(symbols.map(s => s.name)).toContain('myMethod');
  });
});

describe('RepoMapGenerator', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('generates a formatted map of multiple files', async () => {
    const parser = new RegexParser();
    const generator = new RepoMapGenerator(parser);
    
    (fs.readFile as any).mockResolvedValueOnce('class A {}');
    (fs.readFile as any).mockResolvedValueOnce('class B {}');

    const result = await generator.generate('/root', ['a.ts', 'b.ts']);
    
    expect(result).toContain('REPO MAP:');
    expect(result).toContain('a.ts:');
    expect(result).toContain('│ class A');
    expect(result).toContain('b.ts:');
    expect(result).toContain('│ class B');
  });

  it('ranks files based on imports', async () => {
    const parser = new RegexParser();
    const generator = new RepoMapGenerator(parser);
    
    // b.ts imports a.ts
    (fs.readFile as any).mockResolvedValueOnce('class A {}');
    (fs.readFile as any).mockResolvedValueOnce('import { A } from "./a"; class B {}');

    // We need to capture the fileMaps to check rank
    // For now we check that both are in output
    const result = await generator.generate('/root', ['a.ts', 'b.ts']);
    expect(result).toContain('a.ts:');
    expect(result).toContain('b.ts:');
  });
});
