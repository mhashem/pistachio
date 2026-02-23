/**
 * Sprint 27 — Code Intelligence tools tests.
 */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { GetSymbolDefinitionTool, FindReferencesTool } from '../code-intel.js';
import type { FileMap } from '../../types/indexer.js';

// ── Mocks ──────────────────────────────────────────────────────────────────────

vi.mock('../../core/logger.js', () => ({
  logger: { debug: vi.fn(), info: vi.fn(), error: vi.fn(), warn: vi.fn() },
}));

// Mock fs so readFileLines doesn't hit disk
vi.mock('fs/promises', () => ({
  readFile: vi.fn(),
  readdir: vi.fn(),
  stat: vi.fn(),
}));

import * as fsp from 'fs/promises';
const mockReadFile = fsp.readFile as unknown as ReturnType<typeof vi.fn>;
const mockReaddir = fsp.readdir as unknown as ReturnType<typeof vi.fn>;
const mockStat = fsp.stat as unknown as ReturnType<typeof vi.fn>;

// Mock CodebaseIndexer
function makeIndexer(fileMaps: FileMap[]) {
  return {
    getFileMaps: vi.fn().mockResolvedValue(fileMaps),
  } as any;
}

// ── GetSymbolDefinitionTool ───────────────────────────────────────────────────

describe('GetSymbolDefinitionTool', () => {
  const workspaceRoot = '/workspace';
  const files = ['src/agent.ts', 'src/cli.ts'];

  const sampleFileMaps: FileMap[] = [
    {
      path: 'src/agent.ts',
      rank: 2,
      symbols: [
        {
          name: 'AgentCoreV2',
          kind: 'class',
          line: 10,
          signature: 'class AgentCoreV2 implements Agent',
        },
        {
          name: 'chat',
          kind: 'method',
          line: 25,
          signature: 'async chat(input: string): Promise<string>',
        },
      ],
    },
    {
      path: 'src/cli.ts',
      rank: 1,
      symbols: [
        {
          name: 'startChat',
          kind: 'function',
          line: 68,
          signature: 'const startChat = async (options) =>',
        },
        { name: 'AgentCoreV2', kind: 'class', line: 5, signature: 'import { AgentCoreV2 }' },
      ],
    },
  ];

  beforeEach(() => {
    mockReadFile.mockResolvedValue('line1\nline2\nline3\nline4\nline5\n'.repeat(20));
  });

  it('has correct name and is safe', () => {
    const tool = new GetSymbolDefinitionTool(workspaceRoot, makeIndexer([]), []);
    expect(tool.name).toBe('get_symbol_definition');
    expect(tool.isSafe).toBe(true);
  });

  it('finds a class definition by exact name', async () => {
    const tool = new GetSymbolDefinitionTool(workspaceRoot, makeIndexer(sampleFileMaps), files);
    const result = await tool.execute({ symbol: 'AgentCoreV2' });
    expect(result).toContain('src/agent.ts');
    expect(result).toContain('line 10');
  });

  it('finds by partial name match', async () => {
    const tool = new GetSymbolDefinitionTool(workspaceRoot, makeIndexer(sampleFileMaps), files);
    const result = await tool.execute({ symbol: 'Agent' });
    // Should match AgentCoreV2 (contains 'Agent')
    expect(result).toContain('src/agent.ts');
  });

  it('kind filtering excludes non-matching kinds', async () => {
    const tool = new GetSymbolDefinitionTool(workspaceRoot, makeIndexer(sampleFileMaps), files);
    // 'chat' is a method — filtering by 'function' should exclude it
    const result = await tool.execute({ symbol: 'chat', kind: 'function' });
    expect(result).toContain('No definition found');
  });

  it('kind filtering includes matching kind', async () => {
    const tool = new GetSymbolDefinitionTool(workspaceRoot, makeIndexer(sampleFileMaps), files);
    const result = await tool.execute({ symbol: 'chat', kind: 'method' });
    expect(result).toContain('src/agent.ts');
    expect(result).toContain('line 25');
  });

  it('returns "No definition found" for unknown symbol', async () => {
    const tool = new GetSymbolDefinitionTool(workspaceRoot, makeIndexer(sampleFileMaps), files);
    const result = await tool.execute({ symbol: 'NonExistentSymbol' });
    expect(result).toContain('No definition found');
    expect(result).toContain('NonExistentSymbol');
  });

  it('returns at most 5 matches', async () => {
    // Create 8 symbols all named 'duplicate'
    const manyMatches: FileMap[] = Array.from({ length: 8 }, (_, i) => ({
      path: `src/file${i}.ts`,
      rank: 1,
      symbols: [
        {
          name: 'duplicate',
          kind: 'function' as const,
          line: 1,
          signature: 'function duplicate()',
        },
      ],
    }));
    const tool = new GetSymbolDefinitionTool(workspaceRoot, makeIndexer(manyMatches), []);
    const result = await tool.execute({ symbol: 'duplicate' });
    expect(result).toContain('showing first 5');
    // Count code blocks — each match produces one ```...``` block
    const codeBlocks = (result.match(/```/g) ?? []).length;
    expect(codeBlocks).toBe(10); // 5 matches × 2 backtick fences
  });

  it('each match includes file path and line number', async () => {
    const tool = new GetSymbolDefinitionTool(workspaceRoot, makeIndexer(sampleFileMaps), files);
    const result = await tool.execute({ symbol: 'startChat' });
    expect(result).toContain('src/cli.ts');
    expect(result).toContain('line 68');
    expect(result).toContain('```');
  });

  it('returns error for empty symbol', async () => {
    const tool = new GetSymbolDefinitionTool(workspaceRoot, makeIndexer(sampleFileMaps), files);
    const result = await tool.execute({ symbol: '' });
    expect(result).toContain('Error:');
  });
});

// ── FindReferencesTool ────────────────────────────────────────────────────────

describe('FindReferencesTool', () => {
  const workspaceRoot = '/workspace';

  beforeEach(() => {
    vi.resetAllMocks();
    // Default: empty directory (no matches)
    mockReaddir.mockResolvedValue([]);
    mockStat.mockRejectedValue(new Error('not found'));
  });

  it('has correct name and is safe', () => {
    const tool = new FindReferencesTool(workspaceRoot);
    expect(tool.name).toBe('find_references');
    expect(tool.isSafe).toBe(true);
  });

  it('returns error for empty symbol', async () => {
    const tool = new FindReferencesTool(workspaceRoot);
    const result = await tool.execute({ symbol: '' });
    expect(result).toContain('Error:');
  });

  it('uses whole word matching by default (\\b boundary)', async () => {
    // Set up a mock file that contains 'AgentCore' and 'AgentCoreV2'
    const fileContent = 'const x = AgentCore;\nconst y = AgentCoreV2;\n';
    mockReaddir
      .mockResolvedValueOnce([{ name: 'src', isDirectory: () => true, isFile: () => false }])
      .mockResolvedValueOnce([{ name: 'agent.ts', isDirectory: () => false, isFile: () => true }]);
    mockStat.mockImplementation((p: string) => {
      if (p.endsWith('.gitignore')) return Promise.reject(new Error('no gitignore'));
      return Promise.resolve({ size: fileContent.length });
    });
    mockReadFile.mockImplementation((p: unknown) => {
      const filePath = p as string;
      if (filePath.endsWith('.gitignore')) return Promise.reject(new Error('no gitignore'));
      return Promise.resolve(fileContent);
    });

    const tool = new FindReferencesTool(workspaceRoot);
    // whole_word=true: \bAgentCore\b should match 'AgentCore' but not 'AgentCoreV2'
    const result = await tool.execute({ symbol: 'AgentCore', whole_word: true });
    expect(result).toContain('agent.ts:1');
    // 'AgentCoreV2' contains 'AgentCore' as a substring but \b would stop before 'V2'
    // Actually \bAgentCore\b would NOT match 'AgentCoreV2' since 'V' is a word char
    expect(result).not.toContain('agent.ts:2');
  });

  it('matches substrings when whole_word=false', async () => {
    const fileContent = 'const x = AgentCore;\nconst y = AgentCoreV2;\n';
    mockReaddir
      .mockResolvedValueOnce([{ name: 'src', isDirectory: () => true, isFile: () => false }])
      .mockResolvedValueOnce([{ name: 'agent.ts', isDirectory: () => false, isFile: () => true }]);
    mockStat.mockImplementation((p: string) => {
      if (p.endsWith('.gitignore')) return Promise.reject(new Error('no gitignore'));
      return Promise.resolve({ size: fileContent.length });
    });
    mockReadFile.mockImplementation((p: unknown) => {
      const filePath = p as string;
      if (filePath.endsWith('.gitignore')) return Promise.reject(new Error('no gitignore'));
      return Promise.resolve(fileContent);
    });

    const tool = new FindReferencesTool(workspaceRoot);
    // whole_word=false: 'AgentCore' substring matches both lines
    const result = await tool.execute({ symbol: 'AgentCore', whole_word: false });
    expect(result).toContain(':1:');
    expect(result).toContain(':2:');
  });
});
