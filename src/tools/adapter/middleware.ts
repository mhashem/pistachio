/**
 * @module adapter/middleware
 * @description Pipeline runner and ToolMiddleware type for the adapter middleware chain.
 */
import type { Tool } from '../../types/tools.js';
import type { HookRunner } from '../../hooks/hook-runner.js';
import type { SnapshotManager } from '../../snapshots/snapshot-manager.js';
import type { AgentProfile } from '../../core/agent-profiles.js';
import type { FeedbackEvent } from '../../ui/state/types.js';

export type HitlFn = (
  toolName: string,
  args: unknown,
  message?: string,
  diffPreview?: string,
) => Promise<boolean>;

export interface SpinnerFns {
  stop: () => void;
  start: (text: string) => void;
  setTokens?: (input: number, output: number) => void;
}

export interface ToolExecutionContext {
  tool: Tool;
  args: any;
  /** Aborted when the user cancels the turn. */
  abortSignal?: AbortSignal;
  spinnerFns?: SpinnerFns;
  hitlFn?: HitlFn;
  hookRunner?: HookRunner;
  snapshotManager?: SnapshotManager;
  planModeRef?: { current: boolean };
  destructivePatterns?: string[];
  profileRef?: { current: AgentProfile | undefined };
  pauseGate?: { waitIfPaused: () => Promise<void> };
  imageBufferRef?: {
    current: Array<{
      base64: string;
      mimeType: string;
      description: string;
      width: number;
      height: number;
    }> | null;
  };
  /** Emit a feedback event for UI display. */
  emitFeedback?: (event: FeedbackEvent) => void;
}

export type ToolMiddleware = (
  ctx: ToolExecutionContext,
  next: () => Promise<string>,
) => Promise<string>;

/**
 * Composes middleware into a single function that calls each in sequence.
 * Each middleware wraps the next, forming a pipeline.
 */
export function composeMiddleware(
  middlewares: ToolMiddleware[],
  execute: (ctx: ToolExecutionContext) => Promise<string>,
): (ctx: ToolExecutionContext) => Promise<string> {
  return (ctx: ToolExecutionContext) => {
    let index = -1;

    function dispatch(i: number): Promise<string> {
      if (i <= index) {
        return Promise.reject(new Error('next() called multiple times'));
      }
      index = i;
      if (i >= middlewares.length) {
        return execute(ctx);
      }
      const mw = middlewares[i];
      return mw(ctx, () => dispatch(i + 1));
    }

    return dispatch(0);
  };
}
