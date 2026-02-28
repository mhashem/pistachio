/**
 * Agent Factory — Creates configured AgentCoreV2 instances for pipeline roles.
 *
 * Key constraint: Child agents share the parent's adapted ToolSet (HITL singleton).
 * We filter by profile rules but use the same underlying tool instances.
 * Always excludes `task_agent` from pipeline children (no recursive orchestration).
 */

import type { ToolSet } from 'ai';
import type { AgentProfile } from '../agent-profiles.js';
import { isToolAllowed } from '../agent-profiles.js';
import { AgentCoreV2 } from '../agent.js';
import type { AgentDefinition, OrchestratorConfig } from './types.js';
import { logger } from '../logger.js';

/**
 * Filters a ToolSet based on an agent profile's rules.
 * Always excludes `task_agent` (no recursive orchestration).
 * Always keeps `invalid` (fallback handler for unrecognised tool calls).
 * Phase 3: `modify_plan` is included for implementer and planner roles.
 */
export function filterToolSet(tools: ToolSet, profile: AgentProfile): ToolSet {
  const filtered: ToolSet = {};
  for (const [key, val] of Object.entries(tools)) {
    // Always exclude task_agent from pipeline children
    if (key === 'task_agent') continue;
    // Always include the invalid fallback tool
    if (key === 'invalid') {
      filtered[key] = val;
      continue;
    }
    // Phase 3: modify_plan is always included for implementer and planner
    if (key === 'modify_plan' && (profile.name === 'implementer' || profile.name === 'planner')) {
      filtered[key] = val;
      continue;
    }
    if (isToolAllowed(profile, key)) {
      filtered[key] = val;
    }
  }
  return filtered;
}

/**
 * Creates a configured AgentCoreV2 for a pipeline role.
 */
export function createPipelineAgent(
  definition: AgentDefinition,
  config: OrchestratorConfig,
  sessionSuffix: string,
): AgentCoreV2 {
  const filteredTools = filterToolSet(config.tools, definition.profile);
  const childSessionId = `orch-${definition.role}-${sessionSuffix}`;

  // Create child session in SQLite
  if (config.sessionStore) {
    try {
      config.sessionStore.create({
        id: childSessionId,
        title: `${definition.role} (orchestration)`,
        agentName: definition.profile.name,
        parentId: config.parentSessionId,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.warn(`Failed to create child session for ${definition.role}: ${msg}`);
    }
  }

  logger.info(
    `AgentFactory: creating ${definition.role} agent — profile: ${definition.profile.name}, tools: ${Object.keys(filteredTools).length}, session: ${childSessionId}`,
  );

  // S4: Per-role model selection — use role-specific model if configured, else default
  const roleModel = config.roleModels?.[definition.role] ?? config.model;

  return new AgentCoreV2(roleModel, config.context, config.skills, filteredTools, {
    maxSteps: definition.profile.maxSteps,
    llmHooks: config.llmHooks,
    profile: definition.profile,
    sessionStore: config.sessionStore,
    sessionId: childSessionId,
  });
}
