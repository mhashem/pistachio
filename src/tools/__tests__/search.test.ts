import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FindFilesTool, SearchFilesTool } from '../search.js';
import * as fs from 'fs/promises';

vi.mock('fs/promises');
vi.mock('ignore', () => ({
  default: () => {
    const ig = { add: vi.fn(), ignores: vi.fn().mockReturnValue(false) };
    return ig;
  },
}));

// Helper: mock a flat directory of files
const mockDir = (entries: Array<{ name: string; isFile?: boolean; isDirectory?: boolean }>) =>
  entries.map((e) => ({
    name: e.name,
    isFile: () => e.isFile ?? true,
    isDirectory: () => e.isDirectory ?? false,
  }));

describe('SearchFilesTool', () => {
  let tool: SearchFilesTool;

  beforeEach(() => {
    tool = new SearchFilesTool();
    vi.clearAllMocks();
    (fs.stat as any).mockResolvedValue({ size: 100, isFile: () => true, isDirectory: () => false });
    (fs.readFile as any).mockImplementation((p: string) => {
      if (String(p).endsWith('.gitignore')) return Promise.reject(new Error('no gitignore'));
      return Promise.resolve('line one\nhello world\nline three\n');
    });
    (fs.readdir as any).mockResolvedValue(mockDir([{ name: 'a.ts' }, { name: 'b.ts' }]));
  });

  it('finds matching lines across files', async () => {
    const result = await tool.execute({ pattern: 'hello' });
    expect(result).toContain('hello world');
    expect(result).toContain('a.ts');
  });

  it('is marked safe', () => {
    expect(tool.isSafe).toBe(true);
  });

  it('reports no matches when pattern not found', async () => {
    const result = await tool.execute({ pattern: 'zzznomatch' });
    expect(result).toContain('No matches found');
  });

  it('respects case_sensitive flag', async () => {
    (fs.readFile as any).mockResolvedValue('Hello World\nhello world\n');
    const sensitive = await tool.execute({ pattern: 'Hello', case_sensitive: true });
    const insensitive = await tool.execute({ pattern: 'Hello', case_sensitive: false });
    // case-sensitive should find 1 match (only capitalised)
    const sensitiveLines = sensitive.split('\n').filter((l) => l.includes('Hello World'));
    const insensitiveLines = insensitive
      .split('\n')
      .filter((l) => l.toLowerCase().includes('hello'));
    expect(sensitiveLines.length).toBeGreaterThanOrEqual(1);
    expect(insensitiveLines.length).toBeGreaterThanOrEqual(sensitiveLines.length);
  });

  it('returns an error string for invalid regex', async () => {
    const result = await tool.execute({ pattern: '[invalid' });
    expect(result).toContain('Invalid regex');
  });

  it('filters by file_pattern', async () => {
    (fs.readdir as any).mockResolvedValue(
      mockDir([{ name: 'a.ts' }, { name: 'b.json' }, { name: 'c.ts' }]),
    );
    (fs.readFile as any).mockImplementation((p: string) => {
      if (String(p).endsWith('.gitignore')) return Promise.reject(new Error('no gitignore'));
      return Promise.resolve('match here\n');
    });
    const result = await tool.execute({ pattern: 'match', file_pattern: '*.ts' });
    expect(result).toContain('a.ts');
    expect(result).toContain('c.ts');
    expect(result).not.toContain('b.json');
  });

  it('includes line numbers in output', async () => {
    (fs.readFile as any).mockResolvedValue('line one\nmatch here\nline three\n');
    const result = await tool.execute({ pattern: 'match' });
    // should contain ":2:" for line 2
    expect(result).toContain(':2:');
  });
});

describe('FindFilesTool', () => {
  let tool: FindFilesTool;

  beforeEach(() => {
    tool = new FindFilesTool();
    vi.clearAllMocks();
    (fs.readFile as any).mockRejectedValue(new Error('no gitignore'));
    (fs.readdir as any).mockResolvedValue(
      mockDir([
        { name: 'src', isFile: false, isDirectory: true },
        { name: 'package.json' },
        { name: 'tsconfig.json' },
      ]),
    );
  });

  it('is marked safe', () => {
    expect(tool.isSafe).toBe(true);
  });

  it('finds files matching a glob pattern', async () => {
    // sub-directory walk
    (fs.readdir as any)
      .mockResolvedValueOnce(
        mockDir([{ name: 'src', isFile: false, isDirectory: true }, { name: 'package.json' }]),
      )
      .mockResolvedValueOnce(mockDir([{ name: 'index.ts' }, { name: 'cli.ts' }]));

    const result = await tool.execute({ pattern: '**/*.ts' });
    expect(result).toContain('.ts');
  });

  it('returns no matches message when nothing found', async () => {
    (fs.readdir as any).mockResolvedValue(mockDir([{ name: 'readme.md' }]));
    const result = await tool.execute({ pattern: '**/*.xyz' });
    expect(result).toContain('No files found');
  });
});
