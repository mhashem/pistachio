import { describe, it, expect, vi, beforeEach } from 'vitest';
import { MultiEditTool } from '../multi-edit.js';
import * as fs from 'fs/promises';

vi.mock('fs/promises');
vi.mock('../../core/ast-utils.js', () => ({
  validateSyntax: vi.fn().mockResolvedValue({ valid: true }),
}));

describe('MultiEditTool', () => {
  let tool: MultiEditTool;
  const mockReadFile = vi.mocked(fs.readFile);
  const mockWriteFile = vi.mocked(fs.writeFile);
  const mockMkdir = vi.mocked(fs.mkdir);

  beforeEach(() => {
    tool = new MultiEditTool();
    vi.clearAllMocks();
    mockMkdir.mockResolvedValue(undefined);
  });

  it('has correct metadata', () => {
    expect(tool.name).toBe('multi_edit');
    expect(tool.isSafe).toBe(false);
  });

  it('applies edits across multiple files atomically', async () => {
    mockReadFile.mockImplementation(async (p: any) => {
      if (String(p).includes('a.ts')) return 'const x = 1;';
      if (String(p).includes('b.ts')) return 'const y = 2;';
      return '';
    });
    mockWriteFile.mockResolvedValue(undefined);

    const result = await tool.execute({
      files: [
        { path: 'a.ts', edits: [{ old_string: 'const x = 1;', new_string: 'const x = 10;' }] },
        { path: 'b.ts', edits: [{ old_string: 'const y = 2;', new_string: 'const y = 20;' }] },
      ],
    });

    expect(result).toContain('Successfully');
    expect(result).toContain('2 file(s)');
    expect(mockWriteFile).toHaveBeenCalledTimes(2);
  });

  it('rolls back on failure — no partial writes', async () => {
    mockReadFile.mockImplementation(async (p: any) => {
      if (String(p).includes('a.ts')) return 'const x = 1;';
      if (String(p).includes('b.ts')) return 'const y = 2;';
      return '';
    });

    await expect(
      tool.execute({
        files: [
          { path: 'a.ts', edits: [{ old_string: 'const x = 1;', new_string: 'const x = 10;' }] },
          {
            path: 'b.ts',
            edits: [{ old_string: 'DOES NOT EXIST', new_string: 'replacement' }],
          },
        ],
      }),
    ).rejects.toThrow(/No files were modified/);

    // No files should have been written
    expect(mockWriteFile).not.toHaveBeenCalled();
  });

  it('fails when file cannot be read', async () => {
    mockReadFile.mockRejectedValue(new Error('ENOENT'));

    await expect(
      tool.execute({
        files: [
          { path: 'missing.ts', edits: [{ old_string: 'a', new_string: 'b' }] },
        ],
      }),
    ).rejects.toThrow(/could not read/);

    expect(mockWriteFile).not.toHaveBeenCalled();
  });

  it('returns message for empty files array', async () => {
    const result = await tool.execute({ files: [] });
    expect(result).toContain('No files specified');
  });

  it('generates confirm message', () => {
    const msg = tool.confirmMessage!({
      files: [
        { path: 'a.ts', edits: [{ old_string: 'a', new_string: 'b' }] },
        {
          path: 'b.ts',
          edits: [
            { old_string: 'c', new_string: 'd' },
            { old_string: 'e', new_string: 'f' },
          ],
        },
      ],
    });
    expect(msg).toContain('3 edit(s)');
    expect(msg).toContain('2 file(s)');
  });
});
