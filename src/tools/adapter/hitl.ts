/**
 * @module adapter/hitl
 * @description Middleware for HITL confirmation, diff preview, and destructive pattern detection.
 */
import * as fs from 'fs/promises';
import type { ToolMiddleware } from './middleware.js';
import { applyEdits } from '../../core/file-utils.js';
import { editsOf } from '../file-system.js';
import {
  detectDestructivePatternsChainAware,
  formatDestructiveWarning,
} from '../../sandbox/destructive-patterns.js';
import { logger } from '../../core/logger.js';

export const hitlMiddleware: ToolMiddleware = async (ctx, next) => {
  const { tool, args, hitlFn, destructivePatterns } = ctx;

  if (!tool.isSafe && hitlFn) {
    let msg = tool.confirmMessage?.(args);
    logger.info(`[HITL] Requesting approval for: ${tool.name}${msg ? ` — ${msg}` : ''}`);

    // Compute inline diff preview for file-modifying tools
    let diffPreview: string | undefined;
    try {
      if (tool.name === 'edit_file' && args.path && editsOf(args)) {
        const existing = await fs.readFile(args.path, 'utf-8');
        const modified = applyEdits(existing, editsOf(args), args.path);

        if (modified !== existing) {
          const { createPatch } = await import('diff');
          diffPreview = createPatch(args.path, existing, modified, 'before', 'after', {
            context: 3,
          });
        }
      } else if (tool.name === 'write_file' && args.path && args.content !== undefined) {
        let existing = '';
        try {
          existing = await fs.readFile(args.path, 'utf-8');
        } catch {
          /* new file */
        }

        if (existing) {
          const existingLines = existing.split('\n').length;
          const newLines = String(args.content).split('\n').length;
          const removedLines = Math.max(0, existingLines - newLines);
          const overwritePct = (removedLines / existingLines) * 100;
          if (overwritePct > 50 && existingLines > 5) {
            const warning = `⚠️ LARGE OVERWRITE: ${Math.round(overwritePct)}% of lines removed (${existingLines} → ${newLines} lines)`;
            msg = msg ? `${warning}\n${msg}` : warning;
          }
        }

        const { createPatch } = await import('diff');
        diffPreview = createPatch(args.path, existing, args.content, 'before', 'after', {
          context: 3,
        });
      }
    } catch {
      // Non-critical — proceed without diff preview
    }

    // Destructive command detection for shell commands (chain-aware)
    if (tool.name === 'run_shell_command' && args.command) {
      const destructiveMatches = detectDestructivePatternsChainAware(
        args.command,
        destructivePatterns,
      );
      if (destructiveMatches.length > 0) {
        const warning = formatDestructiveWarning(destructiveMatches);
        msg = msg ? `${warning}\n${msg}` : warning;

        ctx.emitFeedback?.({
          type: 'destructive-warning',
          command: args.command,
          patterns: destructiveMatches.map((m) => m.pattern),
          timestamp: Date.now(),
        });
      }
    }

    ctx.emitFeedback?.({ type: 'hitl-requested', toolName: tool.name, timestamp: Date.now() });
    const confirmed = await hitlFn(tool.name, args, msg, diffPreview);
    ctx.emitFeedback?.({
      type: 'hitl-resolved',
      toolName: tool.name,
      approved: confirmed,
      timestamp: Date.now(),
    });
    logger.info(`[HITL] ${tool.name} — user ${confirmed ? 'approved' : 'denied'}`);
    if (!confirmed) {
      ctx.spinnerFns?.start('Thinking...');
      // Also reached via deny rules and headless mode, so don't claim the user said no.
      return 'Error: Permission denied: this call was not approved (by the user, a permission rule, or because nobody can approve it in non-interactive mode). Do not retry it; continue without it, or say what you needed.';
    }
  }

  return next();
};
