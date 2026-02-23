/**
 * Native git tools — Sprint 26 (v0.8.0).
 *
 * Uses execFile (not exec) to avoid shell injection.
 * Safe tools (status/diff/log/show) run without HITL.
 * Mutating tools (commit/stash) require HITL approval.
 */
import { execFile } from 'child_process';
import type { Tool } from '../types/tools.js';

// ── Shared helper ──────────────────────────────────────────────────────────────

/**
 * Run a git subcommand and return its stdout.
 * Errors are returned as strings (never throw) so the agent gets actionable feedback.
 */
export async function runGit(args: string[], cwd = process.cwd()): Promise<string> {
  return new Promise((resolve) => {
    execFile('git', args, { cwd, timeout: 10_000 }, (err, stdout, stderr) => {
      if (err) {
        resolve(`git error: ${stderr.trim() || err.message}`);
      } else {
        resolve(stdout.trim() || '(no output)');
      }
    });
  });
}

// ── Tools ──────────────────────────────────────────────────────────────────────

export class GitStatusTool implements Tool {
  name = 'git_status';
  description =
    'Show working tree status: staged, unstaged, and untracked files. ' +
    'Run this before git_commit to confirm what will be included.';
  isSafe = true;
  parameters = { type: 'object', properties: {}, required: [] };

  async execute(): Promise<string> {
    return runGit(['status', '--short', '--branch']);
  }
}

export class GitDiffTool implements Tool {
  name = 'git_diff';
  description =
    'Show diff of unstaged changes (default) or staged changes (staged=true). ' +
    'Optionally scope to a specific file path.';
  isSafe = true;
  parameters = {
    type: 'object',
    properties: {
      staged: {
        type: 'boolean',
        description: 'Show staged (--cached) diff instead of unstaged. Default: false.',
      },
      path: {
        type: 'string',
        description: 'Limit diff to this file path.',
      },
    },
    required: [],
  };

  async execute({ staged, path }: { staged?: boolean; path?: string }): Promise<string> {
    const args = ['diff'];
    if (staged) args.push('--cached');
    if (path) args.push('--', path);
    return runGit(args);
  }
}

export class GitLogTool implements Tool {
  name = 'git_log';
  description =
    'Show recent git commit history in one-line format. ' +
    'Default: last 10 commits. Max: 50. Optionally scope to a file path.';
  isSafe = true;
  parameters = {
    type: 'object',
    properties: {
      limit: {
        type: 'number',
        description: 'Number of commits to show. Default: 10, max: 50.',
      },
      path: {
        type: 'string',
        description: 'Limit log to commits touching this file path.',
      },
    },
    required: [],
  };

  async execute({ limit = 10, path }: { limit?: number; path?: string }): Promise<string> {
    const n = Math.min(Math.max(1, limit), 50);
    const args = ['log', '--oneline', `-${n}`];
    if (path) args.push('--', path);
    return runGit(args);
  }
}

export class GitShowTool implements Tool {
  name = 'git_show';
  description =
    'Show the diff and commit message for a specific commit ref. ' +
    'Accepts a full or short hash, branch name, or HEAD~N notation.';
  isSafe = true;
  parameters = {
    type: 'object',
    properties: {
      ref: {
        type: 'string',
        description: 'Commit hash or ref (e.g. HEAD, HEAD~1, abc1234, main).',
      },
    },
    required: ['ref'],
  };

  async execute({ ref }: { ref: string }): Promise<string> {
    // Validate ref to block command injection — allow only safe characters.
    if (!/^[a-zA-Z0-9~^./\-_]{1,80}$/.test(ref)) {
      return 'Error: invalid ref format. Use a commit hash, branch name, or HEAD~N.';
    }
    return runGit(['show', '--stat', ref]);
  }
}

export class GitCommitTool implements Tool {
  name = 'git_commit';
  description =
    'Stage all changes and create a git commit. Requires HITL approval. ' +
    'Always run git_status first to verify what will be staged.';
  isSafe = false;
  confirmMessage = (args: { message: string; add_all?: boolean }) =>
    `Commit: "${args.message}"${args.add_all !== false ? ' (git add -A)' : ''}`;
  parameters = {
    type: 'object',
    properties: {
      message: {
        type: 'string',
        description: 'Commit message.',
      },
      add_all: {
        type: 'boolean',
        description: 'Stage all changes (git add -A) before committing. Default: true.',
      },
    },
    required: ['message'],
  };

  async execute({
    message,
    add_all = true,
  }: {
    message: string;
    add_all?: boolean;
  }): Promise<string> {
    if (add_all) {
      const addResult = await runGit(['add', '-A']);
      if (addResult.startsWith('git error:')) return addResult;
    }
    return runGit(['commit', '-m', message]);
  }
}

export class GitStashTool implements Tool {
  name = 'git_stash';
  description =
    'Stash or restore working tree changes. ' +
    'Use pop=true to restore the most recent stash. Requires HITL approval.';
  isSafe = false;
  confirmMessage = (args: { pop?: boolean; message?: string }) =>
    args.pop ? 'git stash pop' : `git stash push${args.message ? ` -m "${args.message}"` : ''}`;
  parameters = {
    type: 'object',
    properties: {
      pop: {
        type: 'boolean',
        description:
          'If true, run git stash pop to restore stashed changes. Default: false (push).',
      },
      message: {
        type: 'string',
        description: 'Stash message (for push only).',
      },
    },
    required: [],
  };

  async execute({ pop = false, message }: { pop?: boolean; message?: string }): Promise<string> {
    if (pop) return runGit(['stash', 'pop']);
    const args = ['stash', 'push'];
    if (message) args.push('-m', message);
    return runGit(args);
  }
}
