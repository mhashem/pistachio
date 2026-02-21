import { describe, it, expect } from 'vitest';
import { ContextManager } from '../context-manager.js';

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
});
