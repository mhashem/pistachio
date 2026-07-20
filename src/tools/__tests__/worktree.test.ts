import { describe, expect, it, vi, beforeEach } from 'vitest';
import { EnterWorktreeTool, ExitWorktreeTool } from '../worktree.js';

// Mock WorktreeManager with a class (vi.fn arrow mocks aren't constructable)
vi.mock('../../core/worktree.js', () => {
  class MockWorktreeManager {
    private worktreeName: string;
    constructor(_root: string, name?: string) {
      this.worktreeName = name ?? 'test-worktree';
    }
    create = vi.fn(async () => `/repo/.agent/worktrees/${this.worktreeName}`);
    remove = vi.fn(async () => {});
    hasChanges = vi.fn(async () => false);
    getPath = vi.fn(() => `/repo/.agent/worktrees/${this.worktreeName}`);
    getBranch = vi.fn(() => `worktree/${this.worktreeName}`);
  }
  return { WorktreeManager: MockWorktreeManager };
});

describe('EnterWorktreeTool', () => {
  let tool: EnterWorktreeTool;
  let worktreeRef: { current: any };

  beforeEach(() => {
    worktreeRef = { current: null };
    tool = new EnterWorktreeTool({ repoRoot: '/repo', worktreeRef });
  });

  it('creates a worktree and sets the ref', async () => {
    const result = await tool.execute({ name: 'my-feature' });
    expect(result).toContain('Worktree created successfully');
    expect(result).toContain('/repo/.agent/worktrees/my-feature');
    expect(result).toContain('worktree/my-feature');
    expect(worktreeRef.current).not.toBeNull();
  });

  it('rejects when a worktree is already active', async () => {
    worktreeRef.current = { getPath: () => '/existing' };
    const result = await tool.execute({});
    expect(result).toContain('already active');
  });
});

describe('ExitWorktreeTool', () => {
  let tool: ExitWorktreeTool;
  let worktreeRef: { current: any };
  let mockManager: any;

  beforeEach(() => {
    mockManager = {
      getPath: vi.fn().mockReturnValue('/repo/.agent/worktrees/test'),
      getBranch: vi.fn().mockReturnValue('worktree/test'),
      hasChanges: vi.fn().mockResolvedValue(false),
      remove: vi.fn().mockResolvedValue(undefined),
    };
    worktreeRef = { current: mockManager };
    tool = new ExitWorktreeTool({ repoRoot: '/repo', worktreeRef });
  });

  it('keeps worktree and clears ref', async () => {
    const result = await tool.execute({ action: 'keep' });
    expect(result).toContain('Worktree kept at');
    expect(worktreeRef.current).toBeNull();
  });

  it('removes clean worktree', async () => {
    const result = await tool.execute({ action: 'remove' });
    expect(mockManager.remove).toHaveBeenCalled();
    expect(result).toContain('removed successfully');
    expect(worktreeRef.current).toBeNull();
  });

  it('refuses to remove worktree with uncommitted changes', async () => {
    mockManager.hasChanges.mockResolvedValue(true);
    const result = await tool.execute({ action: 'remove' });
    expect(result).toContain('uncommitted changes');
    expect(mockManager.remove).not.toHaveBeenCalled();
    expect(worktreeRef.current).not.toBeNull();
  });

  it('force removes worktree with discard_changes=true', async () => {
    mockManager.hasChanges.mockResolvedValue(true);
    const result = await tool.execute({ action: 'remove', discard_changes: true });
    expect(mockManager.remove).toHaveBeenCalled();
    expect(result).toContain('removed successfully');
  });

  it('returns error when no worktree is active', async () => {
    worktreeRef.current = null;
    const result = await tool.execute({ action: 'keep' });
    expect(result).toContain('No active worktree');
  });
});
