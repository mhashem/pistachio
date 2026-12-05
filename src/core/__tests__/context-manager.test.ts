import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { ContextManager } from '../context-manager.js';
import * as fs from 'fs/promises';
import * as path from 'path';
import * as os from 'os';

describe('ContextManager', () => {
  it('returns empty skills before loadContext is called', () => {
    const manager = new ContextManager();
    expect(manager.getSkills()).toEqual([]);
  });

  it('returns an object from getProjectContext before loadContext', () => {
    const manager = new ContextManager();
    const ctx = manager.getProjectContext();
    expect(ctx).toBeDefined();
    expect(typeof ctx).toBe('object');
  });

  describe('loadContext — git context injection', () => {
    it('injects gitContext into projectContext for a real git repo', async () => {
      // This test uses the pistachio workspace itself (a real git repo)
      const manager = new ContextManager();
      await manager.loadContext(process.cwd());
      const context = manager.getProjectContext();

      // gitContext should be present because we are in a git repo
      expect(context.gitContext).toBeDefined();
      expect(typeof context.gitContext).toBe('string');
    });

    it('gitContext includes branch information', async () => {
      const manager = new ContextManager();
      await manager.loadContext(process.cwd());
      const { gitContext } = manager.getProjectContext();

      expect(gitContext).toMatch(/Branch:/);
    });

    it('gitContext includes status line', async () => {
      const manager = new ContextManager();
      await manager.loadContext(process.cwd());
      const { gitContext } = manager.getProjectContext();

      expect(gitContext).toMatch(/Status:/);
    });

    it('gitContext is a string or undefined — never throws', async () => {
      // The loadGitContext method catches all errors (non-git dir, git not installed, etc.)
      // Verify this by checking the output type is always string | undefined
      const manager = new ContextManager();
      await manager.loadContext(process.cwd());
      const { gitContext } = manager.getProjectContext();
      expect(typeof gitContext === 'string' || gitContext === undefined).toBe(true);
    });
  });

  describe('loadContext — file tree', () => {
    it('generates fileTree for the workspace', async () => {
      const manager = new ContextManager();
      await manager.loadContext(process.cwd());
      const { fileTree } = manager.getProjectContext();
      expect(fileTree).toBeDefined();
      expect(fileTree).toContain('src');
    });
  });

  describe('parent directory instruction walk', () => {
    let tmpDir: string;

    beforeEach(async () => {
      tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'pistachio-ctx-'));
    });

    afterEach(async () => {
      await fs.rm(tmpDir, { recursive: true, force: true });
    });

    it('loads PISTACHIO.md from a parent directory', async () => {
      // Create: tmpDir/PISTACHIO.md and tmpDir/child/
      const childDir = path.join(tmpDir, 'child');
      await fs.mkdir(childDir, { recursive: true });
      await fs.writeFile(path.join(tmpDir, 'PISTACHIO.md'), 'Parent-level instructions here');

      const manager = new ContextManager();
      await manager.loadContext(childDir);
      const { instructions } = manager.getProjectContext();

      // The parent instruction content should be present
      expect(instructions).toBeDefined();
      expect(instructions).toContain('Parent-level instructions here');
    });

    it('reads AGENTS.md and CLAUDE.md next to PISTACHIO.md', async () => {
      await fs.writeFile(path.join(tmpDir, 'AGENTS.md'), 'Run npm test before committing.');
      await fs.writeFile(path.join(tmpDir, 'CLAUDE.md'), 'Use tabs.');

      const manager = new ContextManager();
      await manager.loadContext(tmpDir);
      const { instructions } = manager.getProjectContext();

      expect(instructions).toContain(
        '# Project Instructions (AGENTS.md)\nRun npm test before committing.',
      );
      expect(instructions).toContain('# Project Instructions (CLAUDE.md)\nUse tabs.');
    });

    it('orders parent instructions root-to-leaf', async () => {
      // Create: tmpDir/grandparent/PISTACHIO.md, tmpDir/grandparent/parent/PISTACHIO.md, tmpDir/grandparent/parent/child/
      const gpDir = path.join(tmpDir, 'grandparent');
      const parentDir = path.join(gpDir, 'parent');
      const childDir = path.join(parentDir, 'child');
      await fs.mkdir(childDir, { recursive: true });
      await fs.writeFile(path.join(gpDir, 'PISTACHIO.md'), 'GRANDPARENT_INSTRUCTIONS');
      await fs.writeFile(path.join(parentDir, 'PISTACHIO.md'), 'PARENT_INSTRUCTIONS');

      const manager = new ContextManager();
      await manager.loadContext(childDir);
      const { instructions } = manager.getProjectContext();

      expect(instructions).toBeDefined();
      // grandparent should appear before parent (root→leaf order)
      const gpIndex = instructions!.indexOf('GRANDPARENT_INSTRUCTIONS');
      const pIndex = instructions!.indexOf('PARENT_INSTRUCTIONS');
      expect(gpIndex).toBeGreaterThan(-1);
      expect(pIndex).toBeGreaterThan(-1);
      expect(gpIndex).toBeLessThan(pIndex);
    });

    it('does not error when no parent PISTACHIO.md files exist', async () => {
      const childDir = path.join(tmpDir, 'lonely-child');
      await fs.mkdir(childDir, { recursive: true });

      const manager = new ContextManager();
      // Should complete without throwing
      await expect(manager.loadContext(childDir)).resolves.not.toThrow();
    });

    it('stops walking above git root', async () => {
      const { execSync } = await import('child_process');

      // Create a real git repo at tmpDir/repo using git init
      const repoDir = path.join(tmpDir, 'repo');
      const subDir = path.join(repoDir, 'packages', 'app');
      await fs.mkdir(subDir, { recursive: true });
      execSync('git init', { cwd: repoDir, stdio: 'ignore' });

      // Place a PISTACHIO.md above the git root — should NOT be loaded
      await fs.writeFile(path.join(tmpDir, 'PISTACHIO.md'), 'OUTSIDE_GIT_ROOT');
      // Place a PISTACHIO.md inside the git root — should be loaded
      await fs.writeFile(path.join(repoDir, 'PISTACHIO.md'), 'INSIDE_GIT_ROOT');

      const manager = new ContextManager();
      await manager.loadContext(subDir);
      const { instructions } = manager.getProjectContext();

      // The instructions inside the git root should be present
      expect(instructions).toBeDefined();
      expect(instructions).toContain('INSIDE_GIT_ROOT');
      // The instructions outside the git root should NOT be present
      expect(instructions).not.toContain('OUTSIDE_GIT_ROOT');
    });
  });
});
