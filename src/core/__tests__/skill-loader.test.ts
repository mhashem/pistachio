import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import { loadSkills } from '../skill-loader.js';
import * as fs from 'fs/promises';
import * as path from 'path';
import { tmpdir } from 'os';

describe('loadSkills', () => {
  let tempDir: string;

  beforeEach(async () => {
    tempDir = path.join(tmpdir(), `skill-loader-test-${Date.now()}`);
    await fs.mkdir(tempDir, { recursive: true });
  });

  afterEach(async () => {
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('loads a skill with frontmatter name and description', async () => {
    const skillDir = path.join(tempDir, 'commit');
    await fs.mkdir(skillDir, { recursive: true });
    await fs.writeFile(
      path.join(skillDir, 'SKILL.md'),
      `---
name: commit
description: Generate a conventional commit message
---
You are a commit message generator.
Follow conventional commit format.
`,
    );

    const skills = await loadSkills(tempDir);
    expect(skills).toHaveLength(1);
    expect(skills[0].name).toBe('commit');
    expect(skills[0].description).toBe('Generate a conventional commit message');
    expect(skills[0].instructions).toContain('conventional commit format');
  });

  it('uses directory name when frontmatter lacks name', async () => {
    const skillDir = path.join(tempDir, 'review');
    await fs.mkdir(skillDir, { recursive: true });
    await fs.writeFile(
      path.join(skillDir, 'SKILL.md'),
      `---
description: Code review helper
---
Review the code.
`,
    );

    const skills = await loadSkills(tempDir);
    expect(skills).toHaveLength(1);
    expect(skills[0].name).toBe('review');
    expect(skills[0].description).toBe('Code review helper');
  });

  it('generates default description when frontmatter lacks it', async () => {
    const skillDir = path.join(tempDir, 'deploy');
    await fs.mkdir(skillDir, { recursive: true });
    await fs.writeFile(
      path.join(skillDir, 'SKILL.md'),
      `Deploy instructions here.`,
    );

    const skills = await loadSkills(tempDir);
    expect(skills).toHaveLength(1);
    expect(skills[0].name).toBe('deploy');
    expect(skills[0].description).toBe('Skill: deploy');
    expect(skills[0].instructions).toBe('Deploy instructions here.');
  });

  it('loads multiple skills from separate directories', async () => {
    for (const name of ['alpha', 'beta', 'gamma']) {
      const skillDir = path.join(tempDir, name);
      await fs.mkdir(skillDir, { recursive: true });
      await fs.writeFile(
        path.join(skillDir, 'SKILL.md'),
        `---
name: ${name}
description: Skill ${name}
---
Instructions for ${name}.
`,
      );
    }

    const skills = await loadSkills(tempDir);
    expect(skills).toHaveLength(3);
    const names = skills.map((s) => s.name).sort();
    expect(names).toEqual(['alpha', 'beta', 'gamma']);
  });

  it('skips directories without SKILL.md', async () => {
    const skillDir = path.join(tempDir, 'no-skill');
    await fs.mkdir(skillDir, { recursive: true });
    await fs.writeFile(path.join(skillDir, 'README.md'), 'Not a skill');

    const skills = await loadSkills(tempDir);
    expect(skills).toHaveLength(0);
  });

  it('skips files (non-directories) in the skills directory', async () => {
    await fs.writeFile(path.join(tempDir, 'stray-file.md'), 'Not a skill');

    const skills = await loadSkills(tempDir);
    expect(skills).toHaveLength(0);
  });

  it('returns empty array for non-existent directory', async () => {
    const skills = await loadSkills('/nonexistent/path/skills');
    expect(skills).toHaveLength(0);
  });

  it('handles skill with no frontmatter (plain markdown)', async () => {
    const skillDir = path.join(tempDir, 'simple');
    await fs.mkdir(skillDir, { recursive: true });
    await fs.writeFile(
      path.join(skillDir, 'SKILL.md'),
      `# Simple Skill

Just follow these instructions.
`,
    );

    const skills = await loadSkills(tempDir);
    expect(skills).toHaveLength(1);
    expect(skills[0].name).toBe('simple');
    expect(skills[0].description).toBe('Skill: simple');
    expect(skills[0].instructions).toContain('Simple Skill');
  });
});
