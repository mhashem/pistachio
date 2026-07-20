/**
 * @module adapter/hooks
 * @description Middleware for pre/post hook execution.
 */
import type { ToolMiddleware } from './middleware.js';
import { logger } from '../../core/logger.js';

export const preHooksMiddleware: ToolMiddleware = async (ctx, next) => {
  const { tool, hookRunner } = ctx;

  if (hookRunner) {
    const isShell = tool.name === 'run_shell_command';
    const hookContext = {
      toolName: tool.name,
      toolInput: ctx.args,
      shellCommand: isShell ? ctx.args.command : undefined,
    };

    // PreToolUse fires for all tools
    const preResult = await hookRunner.runHooks('PreToolUse', hookContext);

    ctx.emitFeedback?.({
      type: 'hook-fired',
      hook: 'PreToolUse',
      toolName: tool.name,
      blocked: preResult.blocked,
      modified: preResult.updatedInput !== undefined,
      timestamp: Date.now(),
    });

    if (preResult.blocked) {
      logger.info(`Tool blocked by PreToolUse hook: ${tool.name} — ${preResult.blockReason}`);
      ctx.spinnerFns?.start('Thinking...');
      return `Error: Blocked by PreToolUse hook: ${preResult.blockReason}`;
    }
    if (preResult.updatedInput !== undefined) {
      ctx.args = preResult.updatedInput as any;
    }

    // PreBash fires additionally for shell commands
    if (isShell) {
      const preBashResult = await hookRunner.runHooks('PreBash', hookContext);

      ctx.emitFeedback?.({
        type: 'hook-fired',
        hook: 'PreBash',
        toolName: tool.name,
        blocked: preBashResult.blocked,
        modified: false,
        timestamp: Date.now(),
      });

      if (preBashResult.blocked) {
        logger.info(
          `Shell command blocked by PreBash hook: ${ctx.args.command} — ${preBashResult.blockReason}`,
        );
        ctx.spinnerFns?.start('Thinking...');
        return `Error: Blocked by PreBash hook: ${preBashResult.blockReason}`;
      }
    }
  }

  return next();
};

export const postHooksMiddleware: ToolMiddleware = async (ctx, next) => {
  const result = await next();

  if (ctx.hookRunner) {
    const isShell = ctx.tool.name === 'run_shell_command';
    const hookContext = {
      toolName: ctx.tool.name,
      toolInput: ctx.args,
      shellCommand: isShell ? ctx.args.command : undefined,
    };

    ctx.hookRunner
      .runHooks('PostToolUse', hookContext)
      .then(() => {
        ctx.emitFeedback?.({
          type: 'hook-fired',
          hook: 'PostToolUse',
          toolName: ctx.tool.name,
          blocked: false,
          modified: false,
          timestamp: Date.now(),
        });
      })
      .catch((err: unknown) => {
        const msg = err instanceof Error ? err.message : String(err);
        logger.error(`PostToolUse hook error for ${ctx.tool.name}: ${msg}`);
      });

    if (isShell) {
      ctx.hookRunner.runHooks('PostBash', hookContext).catch((err: unknown) => {
        const msg = err instanceof Error ? err.message : String(err);
        logger.error(`PostBash hook error for ${ctx.tool.name}: ${msg}`);
      });
    }
  }

  return result;
};
