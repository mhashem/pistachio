import { exec } from 'child_process';
import { promisify } from 'util';
import * as path from 'path';
import * as fs from 'fs/promises';
import { logger } from './logger.js';

const execAsync = promisify(exec);

/**
 * Manages git worktrees for isolated parallel sessions.
 * Creates a worktree in `.agent/worktrees/<name>` with a new branch.
 */
export class WorktreeManager {
  private worktreeDir: string;
  private branchName: string;
  private repoRoot: string;

  constructor(repoRoot: string, name?: string) {
    const worktreeName = name ?? `pistachio-${Date.now()}`;
    this.repoRoot = repoRoot;
    this.branchName = `worktree/${worktreeName}`;
    this.worktreeDir = path.join(repoRoot, '.agent', 'worktrees', worktreeName);
  }

  /** Creates a new worktree and returns the path to it. */
  async create(): Promise<string> {
    // Ensure parent directory exists
    await fs.mkdir(path.dirname(this.worktreeDir), { recursive: true });

    try {
      // Create worktree with a new branch based on HEAD
      await execAsync(
        `git worktree add -b "${this.branchName}" "${this.worktreeDir}" HEAD`,
        { cwd: this.repoRoot },
      );
      logger.info(`Worktree created: ${this.worktreeDir} (branch: ${this.branchName})`);
      return this.worktreeDir;
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : String(error);
      throw new Error(`Failed to create worktree: ${msg}`);
    }
  }

  /** Removes the worktree and its branch. */
  async remove(): Promise<void> {
    try {
      await execAsync(`git worktree remove "${this.worktreeDir}" --force`, {
        cwd: this.repoRoot,
      });
      // Also remove the branch
      await execAsync(`git branch -D "${this.branchName}"`, {
        cwd: this.repoRoot,
      }).catch(() => {}); // branch may already be deleted
      logger.info(`Worktree removed: ${this.worktreeDir}`);
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : String(error);
      logger.warn(`Failed to remove worktree: ${msg}`);
    }
  }

  /** Check if the worktree has uncommitted changes. */
  async hasChanges(): Promise<boolean> {
    try {
      const { stdout } = await execAsync('git status --porcelain', {
        cwd: this.worktreeDir,
      });
      return stdout.trim().length > 0;
    } catch {
      return false;
    }
  }

  getPath(): string {
    return this.worktreeDir;
  }

  getBranch(): string {
    return this.branchName;
  }
}

/** Check if the current directory is inside a git repository. */
export async function isGitRepo(dir: string): Promise<boolean> {
  try {
    await execAsync('git rev-parse --is-inside-work-tree', { cwd: dir });
    return true;
  } catch {
    return false;
  }
}

/** Get the root of the current git repository. */
export async function getGitRoot(dir: string): Promise<string> {
  const { stdout } = await execAsync('git rev-parse --show-toplevel', { cwd: dir });
  return stdout.trim();
}
