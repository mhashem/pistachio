import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import { ContextManager, parseFrontmatter } from '../context-manager.js';
import * as fs from 'fs/promises';
import * as path from 'path';
import { tmpdir } from 'os';

describe('parseFrontmatter', () => {
  it('parses frontmatter with key-value pairs', () => {
    const content = `---
name: test
description: A test rule
maxSteps: 10
enabled: true
---
Body content here.
`;
    const result = parseFrontmatter(content);
    expect(result.frontmatter.name).toBe('test');
    expect(result.frontmatter.description).toBe('A test rule');
    expect(result.frontmatter.maxSteps).toBe(10);
    expect(result.frontmatter.enabled).toBe(true);
    expect(result.body).toContain('Body content here.');
  });

  it('parses array values', () => {
    const content = `---
paths: ["src/ui/**", "src/components/**"]
tools: [read_file, write_file]
---
Rule body.
`;
    const result = parseFrontmatter(content);
    expect(result.frontmatter.paths).toEqual(['src/ui/**', 'src/components/**']);
    expect(result.frontmatter.tools).toEqual(['read_file', 'write_file']);
  });

  it('returns empty frontmatter when no delimiters', () => {
    const content = 'Just plain markdown content.';
    const result = parseFrontmatter(content);
    expect(result.frontmatter).toEqual({});
    expect(result.body).toBe(content);
  });
});

describe('ContextManager.loadModularRules', () => {
  let tempDir: string;
  let rulesDir: string;

  beforeEach(async () => {
    tempDir = path.join(tmpdir(), `rules-test-${Date.now()}`);
    rulesDir = path.join(tempDir, '.agent', 'rules');
    await fs.mkdir(rulesDir, { recursive: true });
  });

  afterEach(async () => {
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('loads unconditional rules', async () => {
    await fs.writeFile(
      path.join(rulesDir, 'testing.md'),
      `---
---
Always run tests after changes.
`,
    );
    const cm = new ContextManager();
    await cm.loadModularRules(tempDir);
    const rules = cm.getModularRules();
    expect(rules).toHaveLength(1);
    expect(rules[0].name).toBe('testing');
    expect(rules[0].paths).toBeUndefined();
  });

  it('loads path-scoped rules', async () => {
    await fs.writeFile(
      path.join(rulesDir, 'ui-rules.md'),
      `---
paths: ["src/ui/**", "src/components/**"]
---
Follow React best practices.
`,
    );
    const cm = new ContextManager();
    await cm.loadModularRules(tempDir);
    const rules = cm.getModularRules();
    expect(rules[0].paths).toEqual(['src/ui/**', 'src/components/**']);
  });

  it('getActiveRules includes unconditional rules without activePaths', () => {
    const cm = new ContextManager();
    // Manually add rules
    (cm as any).modularRules = [
      { name: 'always', content: 'Always active.' },
      { name: 'ui-only', content: 'UI rules.', paths: ['src/ui/**'] },
    ];
    const result = cm.getActiveRules();
    expect(result).toContain('always');
    expect(result).not.toContain('ui-only');
  });

  it('getActiveRules includes path-scoped rules when paths match', () => {
    const cm = new ContextManager();
    (cm as any).modularRules = [{ name: 'ui-only', content: 'UI rules.', paths: ['src/ui/**'] }];
    const result = cm.getActiveRules(['src/ui/App.tsx']);
    expect(result).toContain('ui-only');
  });

  it('returns empty for non-existent rules directory', async () => {
    const cm = new ContextManager();
    await cm.loadModularRules('/nonexistent/path');
    expect(cm.getModularRules()).toHaveLength(0);
  });
});
