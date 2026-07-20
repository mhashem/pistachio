/**
 * AgentRegistry — S44
 *
 * Manages agent profiles: built-in + optional custom definitions.
 * Loaded once at startup and queried by name throughout the session.
 */

import { readFileSync, existsSync, readdirSync } from 'fs';
import * as path from 'path';
import { BUILT_IN_PROFILES, type AgentProfile, type ToolAccess } from './agent-profiles.js';
export interface AgentDefinition {
  role: string;
  profile: AgentProfile;
}
import { parseFrontmatter } from './context-manager.js';
import { logger } from './logger.js';

export class AgentRegistry {
  private profiles: Map<string, AgentProfile> = new Map();
  private definitions: Map<string, AgentDefinition> = new Map();

  constructor() {
    // Register all built-in profiles
    for (const [name, profile] of Object.entries(BUILT_IN_PROFILES)) {
      this.profiles.set(name, profile);
    }
  }

  /**
   * Register a custom agent profile. Overwrites if the name already exists.
   */
  register(profile: AgentProfile): void {
    this.profiles.set(profile.name, profile);
    logger.info(`AgentRegistry: registered profile "${profile.name}"`);
  }

  /**
   * Get an agent profile by name. Returns undefined if not found.
   */
  get(name: string): AgentProfile | undefined {
    return this.profiles.get(name);
  }

  /**
   * Get an agent profile by name. Throws if not found.
   */
  getOrThrow(name: string): AgentProfile {
    const profile = this.profiles.get(name);
    if (!profile) {
      throw new Error(
        `Unknown agent profile: "${name}". Available: ${[...this.profiles.keys()].join(', ')}`,
      );
    }
    return profile;
  }

  /**
   * List all registered profile names.
   */
  list(): string[] {
    return [...this.profiles.keys()];
  }

  /**
   * List all registered profiles with details.
   */
  listProfiles(): AgentProfile[] {
    return [...this.profiles.values()];
  }

  /**
   * Register an agent definition (profile + orchestration role metadata).
   * Also registers the profile if not already present.
   */
  registerDefinition(definition: AgentDefinition): void {
    this.definitions.set(definition.role, definition);
    if (!this.profiles.has(definition.profile.name)) {
      this.profiles.set(definition.profile.name, definition.profile);
    }
    logger.info(`AgentRegistry: registered definition for role "${definition.role}"`);
  }

  /**
   * Get an agent definition by role. Returns undefined if not found.
   */
  getDefinition(role: string): AgentDefinition | undefined {
    return this.definitions.get(role);
  }

  /**
   * Load custom agent profiles from .agent/agents/*.json and .agent/agents/*.md
   * in the project directory.
   * JSON files should match the AgentProfile shape.
   * Markdown files use YAML frontmatter + body as systemPromptExtension.
   */
  loadCustomProfiles(projectDir: string): void {
    const agentsDir = path.join(projectDir, '.agent', 'agents');
    if (!existsSync(agentsDir)) return;

    try {
      const allFiles: string[] = readdirSync(agentsDir);

      // Load .json definitions
      const jsonFiles = allFiles.filter((f: string) => f.endsWith('.json'));
      for (const file of jsonFiles) {
        try {
          const filePath = path.join(agentsDir, file);
          const raw = readFileSync(filePath, 'utf-8');
          const data = JSON.parse(raw);

          // Validate required fields
          if (!data.name || typeof data.name !== 'string') {
            logger.warn(`AgentRegistry: skipping ${file} — missing 'name' field`);
            continue;
          }

          const profile: AgentProfile = {
            name: data.name,
            description: data.description ?? '',
            persona: data.persona,
            systemPromptExtension: data.systemPromptExtension,
            toolRules: (data.toolRules ?? []).map((r: any) => ({
              pattern: String(r.pattern ?? ''),
              access: (r.access === 'deny' ? 'deny' : 'allow') as ToolAccess,
            })),
            defaultToolAccess: data.defaultToolAccess === 'deny' ? 'deny' : 'allow',
            maxSteps: typeof data.maxSteps === 'number' ? data.maxSteps : undefined,
            canSpawnSubagents: data.canSpawnSubagents === true,
          };

          this.register(profile);
          logger.info(`AgentRegistry: loaded custom profile "${profile.name}" from ${file}`);
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : String(err);
          logger.warn(`AgentRegistry: failed to load ${file}: ${msg}`);
        }
      }

      // Also load .md definitions (M1: declarative agent definitions)
      const mdFiles = allFiles.filter((f: string) => f.endsWith('.md'));
      for (const file of mdFiles) {
        try {
          const filePath = path.join(agentsDir, file);
          const content = readFileSync(filePath, 'utf-8');
          const { frontmatter, body } = parseFrontmatter(content);

          const name = frontmatter.name ?? file.replace(/\.md$/, '');
          if (!name) {
            logger.warn(`AgentRegistry: skipping ${file} — could not determine agent name`);
            continue;
          }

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
            frontmatter.defaultToolAccess === 'deny'
              ? 'deny'
              : frontmatter.tools
                ? 'deny'
                : 'allow';

          const profile: AgentProfile = {
            name,
            description: frontmatter.description ?? `Custom agent: ${name}`,
            persona: frontmatter.persona,
            systemPromptExtension: body.trim() || undefined,
            toolRules,
            defaultToolAccess,
            maxSteps: typeof frontmatter.maxSteps === 'number' ? frontmatter.maxSteps : undefined,
            canSpawnSubagents: frontmatter.canSpawnSubagents === true,
          };

          this.register(profile);
          logger.info(`AgentRegistry: loaded custom profile "${profile.name}" from ${file}`);
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : String(err);
          logger.warn(`AgentRegistry: failed to load ${file}: ${msg}`);
        }
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.warn(`AgentRegistry: failed to read agents directory: ${msg}`);
    }
  }
}
