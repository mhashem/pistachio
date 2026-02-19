import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ListDirectoryTool, ReadFileTool, WriteFileTool } from '../file-system.js';
import * as fs from 'fs/promises';
import * as path from 'path';

vi.mock('fs/promises');

describe('file-system path validation', () => {
  const cwd = process.cwd();

  beforeEach(() => vi.clearAllMocks());

  describe('ReadFileTool', () => {
    const tool = new ReadFileTool();

    it('reads a file inside the workspace', async () => {
      (fs.readFile as any).mockResolvedValue('file content');
      const result = await tool.execute({ path: 'src/index.ts' });
      expect(result).toBe('file content');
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

    it('blocks reads from .agent/logs (the directory itself)', async () => {
      await expect(tool.execute({ path: path.join('.agent', 'logs') })).rejects.toThrow(
        'internal agent directory',
      );
    });

    it('does NOT block reads from .agent/ (only logs sub-dir is blocked)', async () => {
      (fs.readFile as any).mockResolvedValue('skill content');
      const result = await tool.execute({ path: '.agent/SKILLS.md' });
      expect(result).toBe('skill content');
    });
  });

  describe('ListDirectoryTool', () => {
    const tool = new ListDirectoryTool();

    it('lists a valid directory', async () => {
      (fs.readdir as any).mockResolvedValue(['a.ts', 'b.ts']);
      const result = await tool.execute({ path: 'src' });
      expect(result).toEqual(['a.ts', 'b.ts']);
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
      (fs.writeFile as any).mockResolvedValue(undefined);
      const result = await tool.execute({ path: 'output.txt', content: 'hello' });
      expect(result).toContain('Successfully wrote');
    });

    it('blocks writes outside workspace', async () => {
      await expect(tool.execute({ path: '../../evil.sh', content: 'rm -rf /' })).rejects.toThrow(
        'outside the workspace',
      );
    });
  });
});
