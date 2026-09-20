/**
 * Agent Profile System — S44
 *
 * An agent profile is a configuration (not code) that defines:
 *   - A system prompt personality/constraints
 *   - A permission ruleset (which tools are allowed/denied)
 *   - A preferred model override (optional)
 *
 * This enables multiple agent "types" (build, plan, explore, general)
 * to run on the same AgentCoreV2 engine with different behaviors.
 *
 * Profiles are registered in the AgentRegistry and looked up by name.
 */

export type ToolAccess = 'allow' | 'deny';

export interface ToolRule {
  /** Tool name or glob pattern (e.g. "read_file", "search_*"). */
  pattern: string;
  /** Whether to allow or deny this tool for this agent profile. */
  access: ToolAccess;
}

export interface AgentProfile {
  /** Unique identifier: "build", "plan", "explore", "general". */
  name: string;
  /** Human-readable description. */
  description: string;
  /**
   * Persona text prepended to the system prompt.
   * If undefined, the default Pistachio persona is used.
   */
  persona?: string;
  /**
   * Additional system prompt sections injected after the persona.
   * Use this for agent-specific behavioral constraints.
   */
  systemPromptExtension?: string;
  /**
   * Tool access rules. Evaluated top-to-bottom; first match wins.
   * If no rule matches, the tool is allowed (default-open for `build`).
   */
  toolRules: ToolRule[];
  /**
   * Default access when no toolRule matches.
   * `build` and `general` default to 'allow'; `plan` and `explore` to 'deny'.
   */
  defaultToolAccess: ToolAccess;
  /**
   * Maximum tool-call round-trips per turn.
   * Explore agents get fewer steps; build agents get more.
   */
  maxSteps?: number;
  /**
   * If true, this profile can spawn sub-agents via the task_agent tool.
   * Only primary agents (build) should have this.
   */
  canSpawnSubagents: boolean;
  /**
   * T3-7: Maximum execution time in milliseconds for this profile.
   * Defaults to 5 minutes (300_000) if unset.
   */
  timeout?: number;
}

// ---------------------------------------------------------------------------
// Tool name matching (supports glob-like patterns)
// ---------------------------------------------------------------------------

function matchToolName(pattern: string, toolName: string): boolean {
  if (pattern === '*') return true;
  if (pattern === toolName) return true;

  // Simple glob: "search_*" matches "search_files"
  if (pattern.includes('*')) {
    const regex = new RegExp(
      '^' + pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$',
    );
    return regex.test(toolName);
  }

  return false;
}

/**
 * Evaluates whether a tool is allowed for a given agent profile.
 */
export function isToolAllowed(profile: AgentProfile, toolName: string): boolean {
  for (const rule of profile.toolRules) {
    if (matchToolName(rule.pattern, toolName)) {
      return rule.access === 'allow';
    }
  }
  return profile.defaultToolAccess === 'allow';
}

// ---------------------------------------------------------------------------
// Built-in Agent Profiles
// ---------------------------------------------------------------------------

/** Read-only tools safe for plan and explore agents. */
import * as fs from 'fs';
import * as path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export function loadBuiltInProfiles(): Record<string, AgentProfile> {
  const profilesDir = path.join(__dirname, 'profiles');
  const profiles: Record<string, AgentProfile> = {};
  
  try {
    const files = fs.readdirSync(profilesDir);
    for (const file of files) {
      if (file.endsWith('.json')) {
        const content = fs.readFileSync(path.join(profilesDir, file), 'utf-8');
        const profile = JSON.parse(content) as AgentProfile;
        profiles[profile.name] = profile;
      }
    }
  } catch (err) {
    // Graceful fallback if directory missing during build
  }
  
  return profiles;
}

export const BUILT_IN_PROFILES: Record<string, AgentProfile> = loadBuiltInProfiles();

export const BUILD_PROFILE = BUILT_IN_PROFILES['build'];
export const PLAN_PROFILE = BUILT_IN_PROFILES['plan'];
export const EXPLORE_PROFILE = BUILT_IN_PROFILES['explore'];
export const GENERAL_PROFILE = BUILT_IN_PROFILES['general'];
