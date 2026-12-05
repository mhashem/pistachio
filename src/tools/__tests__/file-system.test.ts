import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EditFileTool, ListDirectoryTool, ReadFileTool, WriteFileTool } from '../file-system.js';
import * as fs from 'fs/promises';
import * as path from 'path';

vi.mock('fs/promises');
// read_file pages at (toolOutputMaxTokens * 4 - 100) chars: 50 tokens → 100-char pages
vi.mock('../../core/config.js', () => ({ config: { get: () => 50 } }));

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

    it('pages a large file at line boundaries, ending each page with where to continue', async () => {
      const lines = Array.from({ length: 30 }, (_, i) => `line-${String(i + 1).padStart(2, '0')}`);
      (fs.readFile as any).mockResolvedValue(lines.join('\n') + '\n');

      const page1 = await tool.execute({ path: 'big.txt' });
      expect(page1).toBe(
        `${lines.slice(0, 12).join('\n')}\n\n[Lines 1–12 of 30. Continue with offset=13.]`,
      );
      const page2 = await tool.execute({ path: 'big.txt', offset: 13 });
      expect(page2).toContain('line-13\n');
      expect(page2).toContain('[Lines 13–24 of 30. Continue with offset=25.]');
      expect(await tool.execute({ path: 'big.txt', offset: 25 })).toMatch(
        /line-30\n\n\[Lines 25–30 of 30\.\]$/,
      );
    });

    it('reads a range with offset and limit', async () => {
      (fs.readFile as any).mockResolvedValue('a\nb\nc\nd\ne\n');
      expect(await tool.execute({ path: 'a.txt', offset: 2, limit: 3 })).toBe(
        'b\nc\nd\n\n[Lines 2–4 of 5. Continue with offset=5.]',
      );
      expect(await tool.execute({ path: 'a.txt', offset: 9 })).toContain(
        'past the end of the file (5 lines)',
      );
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

    it('takes a single change as old_string/new_string', async () => {
      (fs.readFile as any).mockResolvedValue('export const a = 1;\n');
      (fs.mkdir as any).mockResolvedValue(undefined);
      (fs.writeFile as any).mockResolvedValue(undefined);
      await tool.execute({ path: 'src/a.ts', old_string: '1', new_string: '2' });
      expect((fs.writeFile as any).mock.calls[0][1]).toBe('export const a = 2;\n');
    });

    it('explains the expected shape when the change is malformed', async () => {
      (fs.readFile as any).mockResolvedValue('export const a = 1;\n');
      const malformed = [
        { edits: '[{"old_string": "1"}]' },
        { edits: [{ old: '1', new: '2' }] },
        { old_string: '1' }, // new_string missing: never treated as a deletion
        {},
      ];
      for (const args of malformed) {
        await expect(tool.execute({ path: 'src/a.ts', ...(args as any) })).rejects.toThrow(
          'Pass old_string and new_string',
        );
      }
      expect(fs.writeFile).not.toHaveBeenCalled();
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
});
