import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { loadAgentDefinitions } from '../agent-loader.js';
import * as fs from 'fs/promises';
import * as path from 'path';
import { tmpdir } from 'os';

describe('loadAgentDefinitions', () => {
  let tempDir: string;

  beforeEach(async () => {
    tempDir = path.join(tmpdir(), `agent-loader-test-${Date.now()}`);
    await fs.mkdir(tempDir, { recursive: true });
  });

  afterEach(async () => {
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('loads a simple agent definition with frontmatter', async () => {
    const content = `---
name: security-reviewer
description: Reviews code for security vulnerabilities
tools: [read_file, search_files, find_files]
maxSteps: 15
---
## Security Review Agent
You review code for OWASP Top 10 vulnerabilities.
`;
    await fs.writeFile(path.join(tempDir, 'security.md'), content);

    const results = await loadAgentDefinitions(tempDir);
    expect(results).toHaveLength(1);
    expect(results[0].profile.name).toBe('security-reviewer');
    expect(results[0].profile.description).toBe('Reviews code for security vulnerabilities');
    expect(results[0].profile.maxSteps).toBe(15);
    expect(results[0].profile.toolRules).toHaveLength(3);
    expect(results[0].profile.defaultToolAccess).toBe('deny');
    expect(results[0].profile.systemPromptExtension).toContain('OWASP');
  });

  it('uses filename as name when frontmatter lacks name', async () => {
    const content = `---
description: A test agent
---
Body text.
`;
    await fs.writeFile(path.join(tempDir, 'my-agent.md'), content);

    const results = await loadAgentDefinitions(tempDir);
    expect(results[0].profile.name).toBe('my-agent');
  });

  it('returns empty array for non-existent directory', async () => {
    const results = await loadAgentDefinitions('/nonexistent/path');
    expect(results).toHaveLength(0);
  });

  it('skips non-.md files', async () => {
    await fs.writeFile(path.join(tempDir, 'readme.txt'), 'not an agent');
    const results = await loadAgentDefinitions(tempDir);
    expect(results).toHaveLength(0);
  });

  it('handles agent with disallowedTools', async () => {
    const content = `---
name: safe-agent
disallowedTools: [run_shell_command, delete_file]
---
Safe agent body.
`;
    await fs.writeFile(path.join(tempDir, 'safe.md'), content);
    const results = await loadAgentDefinitions(tempDir);
    expect(results[0].profile.toolRules).toContainEqual({
      pattern: 'run_shell_command',
      access: 'deny',
    });
    expect(results[0].profile.toolRules).toContainEqual({ pattern: 'delete_file', access: 'deny' });
  });
});
