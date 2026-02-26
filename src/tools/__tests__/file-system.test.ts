import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CreateDirectoryTool,
  DeleteFileTool,
  DiffFilesTool,
  EditFileTool,
  GetFileInfoTool,
  ListDirectoryTool,
  MoveFileTool,
  ReadFileTool,
  ReadFileWindowTool,
  WriteFileTool,
} from '../file-system.js';
import * as fs from 'fs/promises';
import * as path from 'path';

vi.mock('fs/promises');

describe('file-system path validation', () => {
  beforeEach(() => vi.clearAllMocks());

  // ── Existing tools ──────────────────────────────────────────────────────────

  describe('ReadFileTool', () => {
    const tool = new ReadFileTool();

    it('reads a file inside the workspace', async () => {
      (fs.readFile as any).mockResolvedValue('file content');
      expect(await tool.execute({ path: 'src/index.ts' })).toBe('file content');
    });

    it('blocks path traversal outside workspace', async () => {
      await expect(tool.execute({ path: '../../etc/passwd' })).rejects.toThrow(
        'outside the workspace',
      );
    });

    it('blocks reads from .agent/logs/', async () => {
      await expect(tool.execute({ path: '.agent/logs/debug.log' })).rejects.toThrow(
        'internal agent directory',
      );
    });

    it('blocks reads from .agent/logs (directory itself)', async () => {
      await expect(tool.execute({ path: path.join('.agent', 'logs') })).rejects.toThrow(
        'internal agent directory',
      );
    });

    it('does NOT block reads from .agent/ root (only sub-dirs are blocked)', async () => {
      (fs.readFile as any).mockResolvedValue('skill content');
      expect(await tool.execute({ path: '.agent/SKILLS.md' })).toBe('skill content');
    });
  });

  describe('ReadFileWindowTool', () => {
    const tool = new ReadFileWindowTool();

    it('reads lines start_line to end_line (1-indexed)', async () => {
      (fs.readFile as any).mockResolvedValue('line1\nline2\nline3\nline4\nline5\n');
      const result = await tool.execute({ path: 'src/a.ts', start_line: 2, end_line: 4 });
      expect(result).toContain('[Lines 2–4 of 6]');
      expect(result).toContain('   2: line2');
      expect(result).toContain('   3: line3');
      expect(result).toContain('   4: line4');
      expect(result).not.toContain('line1');
      expect(result).not.toContain('line5');
    });

    it('reads to end of file when end_line is omitted', async () => {
      (fs.readFile as any).mockResolvedValue('a\nb\nc\n');
      const result = await tool.execute({ path: 'src/a.ts', start_line: 2 });
      expect(result).toContain('b');
      expect(result).toContain('c');
    });

    it('returns an error when start_line exceeds file length', async () => {
      (fs.readFile as any).mockResolvedValue('only one line\n');
      const result = await tool.execute({ path: 'src/a.ts', start_line: 999 });
      expect(result).toContain('Error');
      expect(result).toContain('999');
    });

    it('clamps end_line to file length', async () => {
      (fs.readFile as any).mockResolvedValue('a\nb\nc\n');
      const result = await tool.execute({ path: 'src/a.ts', start_line: 1, end_line: 500 });
      expect(result).toContain('a');
      expect(result).toContain('b');
      expect(result).toContain('c');
    });

    it('blocks path traversal outside workspace', async () => {
      await expect(tool.execute({ path: '../../etc/passwd', start_line: 1 })).rejects.toThrow(
        'outside the workspace',
      );
    });

    it('is safe (read-only)', () => {
      expect(tool.isSafe).toBe(true);
    });
  });

  describe('ListDirectoryTool', () => {
    const tool = new ListDirectoryTool();

    it('lists a valid directory', async () => {
      (fs.readdir as any).mockResolvedValue(['a.ts', 'b.ts']);
      expect(await tool.execute({ path: 'src' })).toEqual(['a.ts', 'b.ts']);
    });

    it('blocks listing .agent/logs/', async () => {
      await expect(tool.execute({ path: '.agent/logs' })).rejects.toThrow(
        'internal agent directory',
      );
    });
  });

  describe('WriteFileTool', () => {
    const tool = new WriteFileTool();

    it('writes a file inside the workspace', async () => {
      (fs.mkdir as any).mockResolvedValue(undefined);
      (fs.writeFile as any).mockResolvedValue(undefined);
      expect(await tool.execute({ path: 'output.ts', content: 'export const a = 1;' })).toContain(
        'Successfully wrote',
      );
    });

    it('rejects invalid syntax', async () => {
      await expect(tool.execute({ path: 'test.ts', content: 'const a =' })).rejects.toThrow(
        'Syntax validation failed',
      );
    });

    it('automatically creates parent directories for nested paths', async () => {
      (fs.mkdir as any).mockResolvedValue(undefined);
      (fs.writeFile as any).mockResolvedValue(undefined);
      await tool.execute({ path: 'nested/dir/file.txt', content: 'hello' });
      expect(fs.mkdir).toHaveBeenCalledWith(expect.stringContaining('nested/dir'), {
        recursive: true,
      });
    });

    it('blocks writes outside workspace', async () => {
      await expect(tool.execute({ path: '../../evil.sh', content: 'rm -rf /' })).rejects.toThrow(
        'outside the workspace',
      );
    });
  });

  // ── New tools ────────────────────────────────────────────────────────────────

  describe('CreateDirectoryTool', () => {
    const tool = new CreateDirectoryTool();

    it('creates a directory inside the workspace', async () => {
      (fs.mkdir as any).mockResolvedValue(undefined);
      const result = await tool.execute({ path: 'src/new-dir' });
      expect(result).toContain('Created');
      expect(fs.mkdir).toHaveBeenCalledWith(expect.stringContaining('new-dir'), {
        recursive: true,
      });
    });

    it('blocks creating outside workspace', async () => {
      await expect(tool.execute({ path: '../../tmp/evil' })).rejects.toThrow(
        'outside the workspace',
      );
    });

    it('is not safe (requires HITL)', () => {
      expect(tool.isSafe).toBe(false);
    });
  });

  describe('MoveFileTool', () => {
    const tool = new MoveFileTool();

    it('moves a file within the workspace', async () => {
      (fs.mkdir as any).mockResolvedValue(undefined);
      (fs.rename as any).mockResolvedValue(undefined);
      const result = await tool.execute({ source: 'src/old.ts', destination: 'src/new.ts' });
      expect(result).toContain('Moved');
      expect(fs.rename).toHaveBeenCalled();
    });

    it('blocks moving source outside workspace', async () => {
      await expect(tool.execute({ source: '../../evil', destination: 'src/safe' })).rejects.toThrow(
        'outside the workspace',
      );
    });

    it('blocks moving to destination outside workspace', async () => {
      await expect(tool.execute({ source: 'src/a.ts', destination: '../../evil' })).rejects.toThrow(
        'outside the workspace',
      );
    });

    it('is not safe (requires HITL)', () => {
      expect(tool.isSafe).toBe(false);
    });
  });

  describe('DeleteFileTool', () => {
    const tool = new DeleteFileTool();

    it('deletes a file', async () => {
      (fs.stat as any).mockResolvedValue({ isDirectory: () => false, isFile: () => true });
      (fs.unlink as any).mockResolvedValue(undefined);
      const result = await tool.execute({ path: 'src/old.ts' });
      expect(result).toContain('Deleted');
      expect(fs.unlink).toHaveBeenCalled();
    });

    it('refuses to delete a directory', async () => {
      (fs.stat as any).mockResolvedValue({ isDirectory: () => true, isFile: () => false });
      const result = await tool.execute({ path: 'src/components' });
      expect(result).toContain('directory');
      expect(fs.unlink).not.toHaveBeenCalled();
    });

    it('blocks deleting outside workspace', async () => {
      await expect(tool.execute({ path: '../../etc/passwd' })).rejects.toThrow(
        'outside the workspace',
      );
    });

    it('is not safe (requires HITL)', () => {
      expect(tool.isSafe).toBe(false);
    });
  });

  describe('DiffFilesTool', () => {
    const tool = new DiffFilesTool();

    it('produces a unified diff between two different files', async () => {
      (fs.readFile as any)
        .mockResolvedValueOnce('line1\noriginal\n')
        .mockResolvedValueOnce('line1\nmodified\n');
      const result = await tool.execute({ path_a: 'src/a.ts', path_b: 'src/b.ts' });
      expect(result).toContain('---');
      expect(result).toContain('+++');
      expect(result).toContain('@@');
    });

    it('returns "(no differences)" for identical file contents', async () => {
      (fs.readFile as any).mockResolvedValue('same content\n');
      const result = await tool.execute({ path_a: 'src/a.ts', path_b: 'src/b.ts' });
      expect(result).toBe('(no differences)');
    });

    it('diffs a file against content_b string', async () => {
      (fs.readFile as any).mockResolvedValue('original\n');
      const result = await tool.execute({ path_a: 'src/a.ts', content_b: 'modified\n' });
      expect(result).toContain('-original');
      expect(result).toContain('+modified');
    });

    it('treats missing path_b and content_b as empty content', async () => {
      (fs.readFile as any).mockResolvedValue('has content\n');
      const result = await tool.execute({ path_a: 'src/a.ts' });
      expect(result).toContain('-has content');
    });

    it('blocks path_a outside workspace', async () => {
      await expect(tool.execute({ path_a: '../../etc/passwd' })).rejects.toThrow(
        'outside the workspace',
      );
    });

    it('is safe (read-only)', () => {
      expect(tool.isSafe).toBe(true);
    });
  });

  describe('EditFileTool', () => {
    const tool = new EditFileTool();

    it('applies a single edit correctly', async () => {
      (fs.readFile as any).mockResolvedValue('export const a = 1;\n');
      (fs.mkdir as any).mockResolvedValue(undefined);
      (fs.writeFile as any).mockResolvedValue(undefined);
      const result = await tool.execute({
        path: 'src/a.ts',
        edits: [{ old_string: '1', new_string: '2' }],
      });
      expect(result).toContain('Applied 1 edit');
      const written = (fs.writeFile as any).mock.calls[0][1];
      expect(written).toBe('export const a = 2;\n');
    });

    it('applies multiple edits in order (each sees result of previous)', async () => {
      (fs.readFile as any).mockResolvedValue('export const x = { a: 1, b: 2 };\n');
      (fs.mkdir as any).mockResolvedValue(undefined);
      (fs.writeFile as any).mockResolvedValue(undefined);
      await tool.execute({
        path: 'src/a.ts',
        edits: [
          { old_string: '1', new_string: '10' },
          { old_string: '2', new_string: '20' },
        ],
      });
      const written = (fs.writeFile as any).mock.calls[0][1];
      expect(written).toBe('export const x = { a: 10, b: 20 };\n');
    });

    it('rejects changes that introduce syntax errors', async () => {
      (fs.readFile as any).mockResolvedValue('export const a = 1;\n');
      await expect(
        tool.execute({
          path: 'src/a.ts',
          edits: [{ old_string: '1', new_string: '1 {' }], // Invalid syntax
        }),
      ).rejects.toThrow('Syntax validation failed');
      expect(fs.writeFile).not.toHaveBeenCalled();
    });

    it('fails fast when old_string not found — file is NOT written', async () => {
      (fs.readFile as any).mockResolvedValue('some content\n');
      await expect(
        tool.execute({
          path: 'src/a.ts',
          edits: [{ old_string: 'not present', new_string: 'x' }],
        }),
      ).rejects.toThrow('old_string not found');
      expect(fs.writeFile).not.toHaveBeenCalled();
    });

    it('error message identifies which edit (1-indexed) failed', async () => {
      (fs.readFile as any).mockResolvedValue('alpha beta gamma\n');
      (fs.mkdir as any).mockResolvedValue(undefined);
      (fs.writeFile as any).mockResolvedValue(undefined);
      await expect(
        tool.execute({
          path: 'src/a.ts',
          edits: [
            { old_string: 'alpha', new_string: 'x' }, // passes — mutates content
            { old_string: 'not present', new_string: 'y' }, // fails
          ],
        }),
      ).rejects.toThrow('Edit 2/2');
      expect(fs.writeFile).not.toHaveBeenCalled();
    });

    it('blocks path outside workspace', async () => {
      await expect(tool.execute({ path: '../../evil.ts', edits: [] })).rejects.toThrow(
        'outside the workspace',
      );
    });

    it('is not safe and has confirmMessage', () => {
      expect(tool.isSafe).toBe(false);
      expect(typeof tool.confirmMessage).toBe('function');
      const msg = (tool.confirmMessage as any)({ path: 'a.ts', edits: [{}, {}] });
      expect(msg).toContain('2 edit');
    });
  });

  describe('GetFileInfoTool', () => {
    const tool = new GetFileInfoTool();

    it('returns file metadata including line count', async () => {
      (fs.stat as any).mockResolvedValue({
        isDirectory: () => false,
        isFile: () => true,
        size: 1024,
        mtime: new Date('2026-01-01'),
      });
      (fs.readFile as any).mockResolvedValue('line1\nline2\nline3\n');
      const result = JSON.parse(await tool.execute({ path: 'src/a.ts' }));
      expect(result.type).toBe('file');
      expect(result.size).toBe(1024);
      expect(result.lines).toBe(4); // 3 newlines = 4 elements from split
    });

    it('returns directory metadata without line count', async () => {
      (fs.stat as any).mockResolvedValue({
        isDirectory: () => true,
        isFile: () => false,
        size: 256,
        mtime: new Date('2026-01-01'),
      });
      const result = JSON.parse(await tool.execute({ path: 'src' }));
      expect(result.type).toBe('directory');
      expect(result.lines).toBeNull();
    });

    it('is safe (read-only)', () => {
      expect(tool.isSafe).toBe(true);
    });

    it('blocks outside workspace', async () => {
      await expect(tool.execute({ path: '../../etc' })).rejects.toThrow('outside the workspace');
    });
  });
});
