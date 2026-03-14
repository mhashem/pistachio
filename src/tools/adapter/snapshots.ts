/**
 * @module adapter/snapshots
 * @description Middleware for snapshot capture and auto-checkpoint before destructive tools.
 */
import type { ToolMiddleware } from './middleware.js';
import { detectDestructivePatternsChainAware } from '../../sandbox/destructive-patterns.js';
import { logger } from '../../core/logger.js';

const SNAPSHOT_TOOLS = new Set([
  'write_file',
  'delete_file',
  'move_file',
  'edit_file',
  'multi_edit',
]);

export const snapshotMiddleware: ToolMiddleware = async (ctx, next) => {
  const { tool, args, snapshotManager, destructivePatterns } = ctx;

  // Snapshot capture before destructive tools
  if (snapshotManager && SNAPSHOT_TOOLS.has(tool.name)) {
    try {
      const capturedPath = tool.name === 'move_file' ? args.source : args.path;
      await snapshotManager.capture(capturedPath);

      ctx.emitFeedback?.({
        type: 'snapshot-captured',
        path: capturedPath,
        toolName: tool.name,
        timestamp: Date.now(),
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.warn(`Snapshot capture failed for ${tool.name}: ${msg}`);
    }
  }

  // Auto-checkpoint before critical destructive shell commands
  if (snapshotManager && tool.name === 'run_shell_command' && args.command) {
    const shellMatches = detectDestructivePatternsChainAware(args.command, destructivePatterns);
    if (shellMatches.some((m) => m.severity === 'critical')) {
      try {
        await snapshotManager.captureGitCheckpoint();

        ctx.emitFeedback?.({
          type: 'checkpoint-created',
          ref: 'git-auto',
          timestamp: Date.now(),
        });
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        logger.warn(`Auto git checkpoint failed: ${msg}`);
      }
    }
  }

  return next();
};
