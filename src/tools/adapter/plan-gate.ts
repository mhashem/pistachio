/**
 * @module adapter/plan-gate
 * @description Middleware that blocks mutating tools in plan mode.
 */
import * as path from 'path';
import type { ToolMiddleware } from './middleware.js';

export const planGate: ToolMiddleware = async (ctx, next) => {
  const { tool, planModeRef, profileRef, args } = ctx;

  // Legacy plan mode fallback — block mutating tools (kept for backward compat)
  if (!profileRef?.current && planModeRef?.current && !tool.isSafe) {
    ctx.emitFeedback?.({
      type: 'tool-blocked',
      toolName: tool.name,
      reason: 'plan-mode',
      timestamp: Date.now(),
    });
    ctx.spinnerFns?.start('Thinking...');
    return `Error: "${tool.name}" is blocked in plan mode. Only read-only tools are allowed. Exit plan mode first with /plan.`;
  }

  // T3-10: In plan mode, restrict write_file/edit_file to .agent/plans/ prefix only
  if (planModeRef?.current && (tool.name === 'write_file' || tool.name === 'edit_file')) {
    const filePath = args.path || args.file_path || '';
    if (filePath) {
      const resolved = path.resolve(filePath);
      const plansDir = path.resolve(process.cwd(), '.agent', 'plans');
      if (!resolved.startsWith(plansDir)) {
        ctx.spinnerFns?.start('Thinking...');
        return `Error: In plan mode, "${tool.name}" is restricted to .agent/plans/ directory. Path "${filePath}" is not allowed.`;
      }
    }
  }

  return next();
};
