/**
 * Sprint 26 — Native Git Tools tests.
 *
 * Uses vi.mock to stub child_process.execFile so tests are hermetic.
 */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import {
  GitStatusTool,
  GitDiffTool,
  GitLogTool,
  GitShowTool,
  GitCommitTool,
  GitStashTool,
  runGit,
} from '../git.js';

// ── Mock execFile ──────────────────────────────────────────────────────────────

vi.mock('child_process', () => ({
  execFile: vi.fn(),
}));

import { execFile } from 'child_process';
const mockExecFile = execFile as unknown as ReturnType<typeof vi.fn>;

/**
 * Helper: configure execFile to call its callback with (null, stdout, '').
 */
function mockGitSuccess(stdout: string) {
  mockExecFile.mockImplementationOnce((_cmd: any, _args: any, _opts: any, cb: any) => {
    cb(null, stdout, '');
  });
}

function mockGitError(stderr: string) {
  mockExecFile.mockImplementationOnce((_cmd: any, _args: any, _opts: any, cb: any) => {
    cb(new Error('git failed'), '', stderr);
  });
}

beforeEach(() => {
  mockExecFile.mockReset();
});

// ── runGit ─────────────────────────────────────────────────────────────────────

describe('runGit', () => {
  it('resolves with stdout on success', async () => {
    mockGitSuccess('M  src/index.ts\n');
    const result = await runGit(['status', '--short']);
    expect(result).toBe('M  src/index.ts');
  });

  it('resolves with error string on failure', async () => {
    mockGitError('not a git repo');
    const result = await runGit(['status']);
    expect(result).toBe('git error: not a git repo');
  });

  it('returns "(no output)" when stdout is empty', async () => {
    mockGitSuccess('');
    const result = await runGit(['status', '--short']);
    expect(result).toBe('(no output)');
  });
});

// ── GitStatusTool ──────────────────────────────────────────────────────────────

describe('GitStatusTool', () => {
  it('has correct name and is safe', () => {
    const tool = new GitStatusTool();
    expect(tool.name).toBe('git_status');
    expect(tool.isSafe).toBe(true);
  });

  it('runs git status --short --branch', async () => {
    mockGitSuccess('## main...origin/main\nM  src/foo.ts');
    const tool = new GitStatusTool();
    const result = await tool.execute();
    expect(result).toContain('main');
    const [, args] = mockExecFile.mock.calls[0];
    expect(args).toEqual(['status', '--short', '--branch']);
  });
});

// ── GitDiffTool ────────────────────────────────────────────────────────────────

describe('GitDiffTool', () => {
  it('has correct name and is safe', () => {
    expect(new GitDiffTool().name).toBe('git_diff');
    expect(new GitDiffTool().isSafe).toBe(true);
  });

  it('runs git diff by default (no staged, no path)', async () => {
    mockGitSuccess('diff output');
    await new GitDiffTool().execute({});
    const [, args] = mockExecFile.mock.calls[0];
    expect(args).toEqual(['diff']);
  });

  it('passes --cached when staged=true', async () => {
    mockGitSuccess('staged diff');
    await new GitDiffTool().execute({ staged: true });
    const [, args] = mockExecFile.mock.calls[0];
    expect(args).toEqual(['diff', '--cached']);
  });

  it('appends -- path when path is given', async () => {
    mockGitSuccess('file diff');
    await new GitDiffTool().execute({ path: 'src/index.ts' });
    const [, args] = mockExecFile.mock.calls[0];
    expect(args).toEqual(['diff', '--', 'src/index.ts']);
  });

  it('combines staged and path', async () => {
    mockGitSuccess('staged file diff');
    await new GitDiffTool().execute({ staged: true, path: 'src/foo.ts' });
    const [, args] = mockExecFile.mock.calls[0];
    expect(args).toEqual(['diff', '--cached', '--', 'src/foo.ts']);
  });
});

// ── GitLogTool ────────────────────────────────────────────────────────────────

describe('GitLogTool', () => {
  it('has correct name and is safe', () => {
    expect(new GitLogTool().name).toBe('git_log');
    expect(new GitLogTool().isSafe).toBe(true);
  });

  it('defaults to 10 commits in oneline format', async () => {
    mockGitSuccess('abc1234 commit msg');
    await new GitLogTool().execute({});
    const [, args] = mockExecFile.mock.calls[0];
    expect(args).toEqual(['log', '--oneline', '-10']);
  });

  it('caps limit at 50', async () => {
    mockGitSuccess('log output');
    await new GitLogTool().execute({ limit: 999 });
    const [, args] = mockExecFile.mock.calls[0];
    expect(args).toContain('-50');
  });

  it('respects limit below 50', async () => {
    mockGitSuccess('log output');
    await new GitLogTool().execute({ limit: 5 });
    const [, args] = mockExecFile.mock.calls[0];
    expect(args).toContain('-5');
  });

  it('appends -- path when path is given', async () => {
    mockGitSuccess('log output');
    await new GitLogTool().execute({ path: 'src/index.ts' });
    const [, args] = mockExecFile.mock.calls[0];
    expect(args).toContain('--');
    expect(args).toContain('src/index.ts');
  });
});

// ── GitShowTool ───────────────────────────────────────────────────────────────

describe('GitShowTool', () => {
  it('has correct name and is safe', () => {
    expect(new GitShowTool().name).toBe('git_show');
    expect(new GitShowTool().isSafe).toBe(true);
  });

  it('runs git show --stat for a valid hash', async () => {
    mockGitSuccess('commit abc1234\nAuthor: test');
    await new GitShowTool().execute({ ref: 'abc1234' });
    const [, args] = mockExecFile.mock.calls[0];
    expect(args).toEqual(['show', '--stat', 'abc1234']);
  });

  it('accepts HEAD notation', async () => {
    mockGitSuccess('commit info');
    await new GitShowTool().execute({ ref: 'HEAD~2' });
    const [, args] = mockExecFile.mock.calls[0];
    expect(args).toEqual(['show', '--stat', 'HEAD~2']);
  });

  it('rejects refs with shell-injection characters', async () => {
    const result = await new GitShowTool().execute({ ref: 'main; rm -rf /' });
    expect(result).toContain('Error: invalid ref format');
    expect(mockExecFile).not.toHaveBeenCalled();
  });

  it('rejects refs that are too long', async () => {
    const longRef = 'a'.repeat(81);
    const result = await new GitShowTool().execute({ ref: longRef });
    expect(result).toContain('Error: invalid ref format');
    expect(mockExecFile).not.toHaveBeenCalled();
  });
});

// ── GitCommitTool ─────────────────────────────────────────────────────────────

describe('GitCommitTool', () => {
  it('has isSafe = false (requires HITL)', () => {
    expect(new GitCommitTool().isSafe).toBe(false);
  });

  it('has name git_commit', () => {
    expect(new GitCommitTool().name).toBe('git_commit');
  });

  it('runs git add -A then git commit by default', async () => {
    mockGitSuccess(''); // add -A
    mockGitSuccess('[main abc] my commit');
    const result = await new GitCommitTool().execute({ message: 'my commit' });
    expect(result).toContain('my commit');
    const calls = mockExecFile.mock.calls;
    expect(calls[0][1]).toEqual(['add', '-A']);
    expect(calls[1][1]).toEqual(['commit', '-m', 'my commit']);
  });

  it('skips git add -A when add_all=false', async () => {
    mockGitSuccess('[main abc] no stage');
    await new GitCommitTool().execute({ message: 'no stage', add_all: false });
    expect(mockExecFile).toHaveBeenCalledOnce();
    const [, args] = mockExecFile.mock.calls[0];
    expect(args).toEqual(['commit', '-m', 'no stage']);
  });

  it('provides confirmMessage with the commit message', () => {
    const tool = new GitCommitTool();
    const msg = tool.confirmMessage!({ message: 'my commit' });
    expect(msg).toContain('my commit');
  });
});

// ── GitStashTool ──────────────────────────────────────────────────────────────

describe('GitStashTool', () => {
  it('has isSafe = false (requires HITL)', () => {
    expect(new GitStashTool().isSafe).toBe(false);
  });

  it('has name git_stash', () => {
    expect(new GitStashTool().name).toBe('git_stash');
  });

  it('runs git stash push by default', async () => {
    mockGitSuccess('Saved working directory and index state');
    await new GitStashTool().execute({});
    const [, args] = mockExecFile.mock.calls[0];
    expect(args).toEqual(['stash', 'push']);
  });

  it('runs git stash pop when pop=true', async () => {
    mockGitSuccess('Restored working directory');
    await new GitStashTool().execute({ pop: true });
    const [, args] = mockExecFile.mock.calls[0];
    expect(args).toEqual(['stash', 'pop']);
  });

  it('appends -m message when message is given', async () => {
    mockGitSuccess('Saved with message');
    await new GitStashTool().execute({ message: 'WIP feature' });
    const [, args] = mockExecFile.mock.calls[0];
    expect(args).toEqual(['stash', 'push', '-m', 'WIP feature']);
  });
});
