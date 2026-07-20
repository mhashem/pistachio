/**
 * @module adapter/profile-gate
 * @description Middleware that checks if the active agent profile allows the tool.
 */
import type { ToolMiddleware } from './middleware.js';
import { isToolAllowed } from '../../core/agent-profiles.js';

export const profileGate: ToolMiddleware = async (ctx, next) => {
  const activeProfile = ctx.profileRef?.current;
  if (activeProfile && !isToolAllowed(activeProfile, ctx.tool.name)) {
    ctx.emitFeedback?.({
      type: 'tool-blocked',
      toolName: ctx.tool.name,
      reason: 'profile',
      timestamp: Date.now(),
    });
    ctx.spinnerFns?.start('Thinking...');
    const mode = activeProfile.name;
    return `Error: "${ctx.tool.name}" is blocked for the "${mode}" agent. Only allowed tools: ${
      activeProfile.toolRules
        .filter((r) => r.access === 'allow')
        .map((r) => r.pattern)
        .join(', ') || 'read-only tools'
    }. ${mode === 'plan' ? 'Exit plan mode first with /plan.' : ''}`;
  }
  return next();
};
