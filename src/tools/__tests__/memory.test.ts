import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryReadTool, MemoryWriteTool } from '../memory.js';
import * as fs from 'fs/promises';

vi.mock('fs/promises');

describe('MemoryReadTool', () => {
  const tool = new MemoryReadTool();
  beforeEach(() => vi.clearAllMocks());

  it('is safe (read-only)', () => {
    expect(tool.isSafe).toBe(true);
  });

  it('returns file content when memory exists', async () => {
    (fs.readFile as any).mockResolvedValue('## 2026-02-22\n\nRun: npm start\n');
    const result = await tool.execute();
    expect(result).toContain('npm start');
  });

  it('returns "(no project memory yet)" message when file does not exist', async () => {
    (fs.readFile as any).mockRejectedValue(Object.assign(new Error('ENOENT'), { code: 'ENOENT' }));
    const result = await tool.execute();
    expect(result).toContain('no project memory yet');
  });

  it('returns "(project memory is empty)" when file is empty', async () => {
    (fs.readFile as any).mockResolvedValue('   ');
    const result = await tool.execute();
    expect(result).toContain('project memory is empty');
  });
});

describe('MemoryWriteTool', () => {
  const tool = new MemoryWriteTool();
  beforeEach(() => vi.clearAllMocks());

  it('is safe', () => {
    expect(tool.isSafe).toBe(true);
  });

  it('appends a dated entry to existing memory', async () => {
    (fs.mkdir as any).mockResolvedValue(undefined);
    (fs.readFile as any).mockResolvedValue('# existing\n\nold note\n');
    (fs.writeFile as any).mockResolvedValue(undefined);

    const result = await tool.execute({ content: 'new note' });
    expect(result).toContain('Memory updated');
    expect(result).toContain('new note');

    const written = (fs.writeFile as any).mock.calls[0][1] as string;
    expect(written).toContain('old note');
    expect(written).toContain('new note');
    expect(written).toMatch(/## \d{4}-\d{2}-\d{2}/); // date header
  });

  it('creates file when memory does not exist yet', async () => {
    (fs.mkdir as any).mockResolvedValue(undefined);
    (fs.readFile as any).mockRejectedValue(Object.assign(new Error('ENOENT'), { code: 'ENOENT' }));
    (fs.writeFile as any).mockResolvedValue(undefined);

    const result = await tool.execute({ content: 'first note' });
    expect(result).toContain('Memory updated');

    const written = (fs.writeFile as any).mock.calls[0][1] as string;
    expect(written).toContain('first note');
  });

  it('strips leading/trailing whitespace from content', async () => {
    (fs.mkdir as any).mockResolvedValue(undefined);
    (fs.readFile as any).mockResolvedValue('');
    (fs.writeFile as any).mockResolvedValue(undefined);

    await tool.execute({ content: '  trimmed note  ' });
    const written = (fs.writeFile as any).mock.calls[0][1] as string;
    expect(written).toContain('trimmed note');
    expect(written).not.toContain('  trimmed note  ');
  });

  it('creates .agent directory if it does not exist', async () => {
    (fs.mkdir as any).mockResolvedValue(undefined);
    (fs.readFile as any).mockResolvedValue('');
    (fs.writeFile as any).mockResolvedValue(undefined);

    await tool.execute({ content: 'note' });
    expect(fs.mkdir).toHaveBeenCalledWith(expect.stringContaining('.agent'), { recursive: true });
  });
});
