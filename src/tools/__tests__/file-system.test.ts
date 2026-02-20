import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CreateDirectoryTool,
  DeleteFileTool,
  GetFileInfoTool,
  ListDirectoryTool,
  MoveFileTool,
  PatchFileTool,
  ReadFileTool,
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
      expect(await tool.execute({ path: 'output.txt', content: 'hello' })).toContain(
        'Successfully wrote',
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

  describe('PatchFileTool', () => {
    const tool = new PatchFileTool();

    it('replaces old_content with new_content', async () => {
      (fs.mkdir as any).mockResolvedValue(undefined);
      (fs.readFile as any).mockResolvedValue('hello world\nfoo bar\n');
      (fs.writeFile as any).mockResolvedValue(undefined);
      const result = await tool.execute({
        path: 'src/a.ts',
        old_content: 'hello world',
        new_content: 'goodbye world',
      });
      expect(result).toContain('Successfully patched');
      expect(fs.mkdir).toHaveBeenCalledWith(expect.stringContaining('src'), { recursive: true });
      const written = (fs.writeFile as any).mock.calls[0][1];
      expect(written).toContain('goodbye world');
      expect(written).toContain('foo bar');
    });

    it('returns an error when old_content is not found', async () => {
      (fs.readFile as any).mockResolvedValue('some other content');
      const result = await tool.execute({
        path: 'src/a.ts',
        old_content: 'not present',
        new_content: 'x',
      });
      expect(result).toContain('not found');
      expect(fs.writeFile).not.toHaveBeenCalled();
    });

    it('returns an error when old_content is ambiguous (multiple matches)', async () => {
      (fs.readFile as any).mockResolvedValue('dup\ndup\n');
      const result = await tool.execute({ path: 'src/a.ts', old_content: 'dup', new_content: 'x' });
      expect(result).toContain('appears');
      expect(fs.writeFile).not.toHaveBeenCalled();
    });

    it('blocks patching outside workspace', async () => {
      await expect(
        tool.execute({ path: '../../etc/hosts', old_content: 'x', new_content: 'y' }),
      ).rejects.toThrow('outside the workspace');
    });

    it('is not safe (requires HITL)', () => {
      expect(tool.isSafe).toBe(false);
    });

    it('has a confirmMessage', () => {
      expect(typeof tool.confirmMessage).toBe('function');
      expect((tool.confirmMessage as any)({ path: 'a.ts', old_content: 'x\ny' })).toContain('a.ts');
    });
  });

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
