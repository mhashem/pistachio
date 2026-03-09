/**
 * Agent Loader — I1: Loads declarative agent definitions from .agent/agents/*.md
 *
 * Each .md file defines an agent profile via YAML frontmatter + markdown body:
 *
 * ```
 * ---
 * name: security-reviewer
 * description: Reviews code for security vulnerabilities
 * tools: [read_file, search_files, find_files, list_directory]
 * maxSteps: 15
 * ---
 * ## Security Review Agent
 * You review code for OWASP Top 10 vulnerabilities...
 * ```
 */

import * as fs from 'fs/promises';
import * as path from 'path';
import type { AgentProfile, ToolAccess } from './agent-profiles.js';
import { parseFrontmatter } from './context-manager.js';
import { logger } from './logger.js';

export interface AgentDefinitionFile {
  /** Resolved agent profile */
  profile: AgentProfile;
  /** Source file path */
  source: string;
}

/**
 * Load agent definitions from a directory of .md files.
 * Returns an array of AgentProfile objects ready to merge into BUILT_IN_PROFILES.
 */
export async function loadAgentDefinitions(
  agentsDir: string,
): Promise<AgentDefinitionFile[]> {
  const results: AgentDefinitionFile[] = [];

  try {
    const entries = await fs.readdir(agentsDir);
    for (const entry of entries) {
      if (!entry.endsWith('.md')) continue;
      const filePath = path.join(agentsDir, entry);
      try {
        const content = await fs.readFile(filePath, 'utf-8');
        const profile = parseAgentDefinition(content, entry);
        if (profile) {
          results.push({ profile, source: filePath });
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        logger.warn(`Failed to load agent definition ${entry}: ${msg}`);
      }
    }
    if (results.length > 0) {
      logger.info(
        `Loaded ${results.length} declarative agent definitions: ${results.map((r) => r.profile.name).join(', ')}`,
      );
    }
  } catch {
    // Directory doesn't exist — that's fine
  }

  return results;
}

/**
 * Parse a single agent definition file into an AgentProfile.
 */
function parseAgentDefinition(content: string, filename: string): AgentProfile | null {
  const { frontmatter, body } = parseFrontmatter(content);

  const name = frontmatter.name ?? filename.replace(/\.md$/, '');
  if (!name) return null;

  const description = frontmatter.description ?? `Custom agent: ${name}`;

  // Build tool rules from allow/deny lists
  const toolRules: Array<{ pattern: string; access: ToolAccess }> = [];
  if (Array.isArray(frontmatter.tools)) {
    for (const tool of frontmatter.tools) {
      toolRules.push({ pattern: tool, access: 'allow' });
    }
  }
  if (Array.isArray(frontmatter.disallowedTools)) {
    for (const tool of frontmatter.disallowedTools) {
      toolRules.push({ pattern: tool, access: 'deny' });
    }
  }

  const defaultToolAccess: ToolAccess =
    frontmatter.defaultToolAccess === 'deny' ? 'deny' :
    frontmatter.tools ? 'deny' : 'allow';

  return {
    name,
    description,
    persona: frontmatter.persona,
    systemPromptExtension: body.trim() || undefined,
    toolRules,
    defaultToolAccess,
    maxSteps: typeof frontmatter.maxSteps === 'number' ? frontmatter.maxSteps : undefined,
    canSpawnSubagents: frontmatter.canSpawnSubagents === true,
  };
}
