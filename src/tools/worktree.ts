import type { Tool } from '../types/tools.js';
import { WorktreeManager } from '../core/worktree.js';

interface WorktreeContext {
  repoRoot: string;
  worktreeRef: { current: WorktreeManager | null };
}

/**
 * LLM tool: create an isolated git worktree for parallel work.
 */
export class EnterWorktreeTool implements Tool {
  name = 'enter_worktree';
  description =
    'Create an isolated git worktree for parallel development. ' +
    'Returns the worktree path and branch name. ' +
    'Only one worktree can be active at a time.';
  isSafe = false;
  parameters = {
    type: 'object',
    properties: {
      name: {
        type: 'string',
        description: 'Optional name for the worktree. A random name is generated if omitted.',
      },
    },
    required: [],
  };

  constructor(private ctx: WorktreeContext) {}

  async execute(args: { name?: string }): Promise<string> {
    if (this.ctx.worktreeRef.current) {
      return 'A worktree is already active. Exit the current worktree first.';
    }

    const manager = new WorktreeManager(this.ctx.repoRoot, args.name);
    const worktreePath = await manager.create();
    this.ctx.worktreeRef.current = manager;

    return [
      `Worktree created successfully.`,
      `Path: ${worktreePath}`,
      `Branch: ${manager.getBranch()}`,
    ].join('\n');
  }
}

/**
 * LLM tool: exit and optionally remove the active worktree.
 */
export class ExitWorktreeTool implements Tool {
  name = 'exit_worktree';
  description =
    'Exit the active worktree. Use action "keep" to preserve the worktree for later, ' +
    'or "remove" to delete it. If the worktree has uncommitted changes, ' +
    'set discard_changes=true to force removal.';
  isSafe = false;
  parameters = {
    type: 'object',
    properties: {
      action: {
        type: 'string',
        enum: ['keep', 'remove'],
        description: '"keep" preserves the worktree on disk; "remove" deletes it.',
      },
      discard_changes: {
        type: 'boolean',
        description: 'Set to true to force removal when there are uncommitted changes.',
      },
    },
    required: ['action'],
  };

  constructor(private ctx: WorktreeContext) {}

  async execute(args: { action: 'keep' | 'remove'; discard_changes?: boolean }): Promise<string> {
    const manager = this.ctx.worktreeRef.current;
    if (!manager) {
      return 'No active worktree. Use enter_worktree first.';
    }

    if (args.action === 'keep') {
      const path = manager.getPath();
      const branch = manager.getBranch();
      this.ctx.worktreeRef.current = null;
      return `Worktree kept at: ${path}\nBranch: ${branch}\nYou can return to it later.`;
    }

    // action === 'remove'
    if (!args.discard_changes) {
      const hasChanges = await manager.hasChanges();
      if (hasChanges) {
        return (
          'Worktree has uncommitted changes. ' +
          'Set discard_changes=true to force removal, or commit/stash your changes first.'
        );
      }
    }

    await manager.remove();
    this.ctx.worktreeRef.current = null;
    return 'Worktree removed successfully.';
  }
}
