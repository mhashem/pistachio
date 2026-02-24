/**
 * AgentRegistry — S44
 *
 * Manages agent profiles: built-in + optional custom definitions.
 * Loaded once at startup and queried by name throughout the session.
 */

import { readFileSync, existsSync, readdirSync } from 'fs';
import * as path from 'path';
import { BUILT_IN_PROFILES, type AgentProfile, type ToolAccess } from './agent-profiles.js';
import type { AgentDefinition } from './orchestration/types.js';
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
   * Load custom agent profiles from .agent/agents/*.json in the project directory.
   * Each JSON file should match the AgentProfile shape.
   */
  loadCustomProfiles(projectDir: string): void {
    const agentsDir = path.join(projectDir, '.agent', 'agents');
    if (!existsSync(agentsDir)) return;

    try {
      // Synchronous directory read (startup only)
      const files: string[] = readdirSync(agentsDir).filter((f: string) => f.endsWith('.json'));

      for (const file of files) {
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
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.warn(`AgentRegistry: failed to read agents directory: ${msg}`);
    }
  }
}
