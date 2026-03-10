/**
 * Skill loader — loads skills from `.agent/skills/{name}/SKILL.md` files.
 *
 * Each skill directory contains a SKILL.md file with optional YAML frontmatter:
 * ```
 * ---
 * name: commit
 * description: Generate a conventional commit message
 * ---
 * Your skill instructions here...
 * ```
 *
 * If `name` is omitted from frontmatter, the directory name is used.
 * If `description` is omitted, a default is generated.
 */

import * as fs from 'fs/promises';
import * as path from 'path';
import { parseFrontmatter } from './context-manager.js';
import { logger } from './logger.js';
import type { Skill } from '../types/agent.js';

/**
 * Load skill definitions from `.agent/skills/` directory.
 * Each subdirectory with a `SKILL.md` file becomes a skill.
 *
 * @param skillsDir - Absolute path to the skills directory (e.g., `<root>/.agent/skills`)
 * @returns Array of loaded Skill objects
 */
export async function loadSkills(skillsDir: string): Promise<Skill[]> {
  const skills: Skill[] = [];
  try {
    const entries = await fs.readdir(skillsDir, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const skillFile = path.join(skillsDir, entry.name, 'SKILL.md');
      try {
        const content = await fs.readFile(skillFile, 'utf-8');
        const { frontmatter, body } = parseFrontmatter(content);
        skills.push({
          name: (frontmatter.name as string) ?? entry.name,
          description: (frontmatter.description as string) ?? `Skill: ${entry.name}`,
          instructions: body.trim(),
        });
      } catch {
        // Skip directories without a valid SKILL.md
      }
    }
    if (skills.length > 0) {
      logger.info(
        `Loaded ${skills.length} skill(s) from .agent/skills/: ${skills.map((s) => s.name).join(', ')}`,
      );
    }
  } catch {
    // Directory doesn't exist — that's fine
  }
  return skills;
}
