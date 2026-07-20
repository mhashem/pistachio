/**
 * @module adapter/index
 * @description Composes the middleware pipeline into adaptTool/adaptTools functions.
 * Drop-in replacement for the original ai-sdk-adapter.ts.
 */
import type { ToolSet } from 'ai';
import { jsonSchema, tool } from 'ai';
import type { Tool } from '../../types/tools.js';
import type { HookRunner } from '../../hooks/hook-runner.js';
import type { SnapshotManager } from '../../snapshots/snapshot-manager.js';
import type { AgentProfile } from '../../core/agent-profiles.js';
import type { SpinnerFns, HitlFn } from '../ai-sdk-adapter.js';
import type { FeedbackEvent } from '../../ui/state/types.js';
import { logger } from '../../core/logger.js';
import { composeMiddleware, type ToolExecutionContext } from './middleware.js';
import { profileGate } from './profile-gate.js';
import { planGate } from './plan-gate.js';
import { hitlMiddleware } from './hitl.js';
import { preHooksMiddleware, postHooksMiddleware } from './hooks.js';
import { snapshotMiddleware } from './snapshots.js';
import { summarizeToolResult, truncateToolOutput } from './output.js';

/** The middleware pipeline order. */
const PIPELINE = [
  profileGate,
  planGate,
  hitlMiddleware,
  preHooksMiddleware,
  snapshotMiddleware,
  postHooksMiddleware,
];

/** Core tool execution — runs the actual tool and processes output. */
async function executeTool(ctx: ToolExecutionContext): Promise<string> {
  const { tool: t, args, spinnerFns, imageBufferRef } = ctx;

  try {
    logger.info(`[Tool] ${t.name} — args: ${JSON.stringify(args).slice(0, 200)}`);
    const result = await t.execute(args);

    // Detect image results from browser_screenshot
    if (result && typeof result === 'object' && (result as any).__pistachio_image) {
      const imgData = result as any;
      if (imageBufferRef?.current) {
        imageBufferRef.current.push({
          base64: imgData.base64,
          mimeType: imgData.mimeType,
          description: imgData.description ?? 'Screenshot',
          width: imgData.width ?? 1280,
          height: imgData.height ?? 720,
        });
        logger.info(`[Tool] ${t.name} — image buffered for next LLM call`);
      }
      spinnerFns?.start('Thinking...');
      return `Screenshot captured: ${imgData.description ?? 'Screenshot'}. The image will be included in the next message.`;
    }

    spinnerFns?.start('Thinking...');

    // Summarize + truncate output
    const raw = typeof result === 'string' ? result : JSON.stringify(result);
    const summary = summarizeToolResult(t.name, raw);
    const output = summary ?? truncateToolOutput(result, t.name);
    if ((summary || output.length < raw.length) && raw.length > output.length) {
      ctx.emitFeedback?.({
        type: 'output-truncated',
        toolName: t.name,
        originalChars: raw.length,
        keptChars: output.length,
        timestamp: Date.now(),
      });
    }
    logger.info(
      `[Tool] ${t.name} — output (${output.length} chars${summary ? ', summarized' : ''}): ${output.slice(0, 300)}${output.length > 300 ? '…' : ''}`,
    );
    return output;
  } catch (error: any) {
    logger.error(`[Tool] ${t.name} — error: ${error.message}`);

    // PostToolUseFailure hook (fire-and-forget)
    if (ctx.hookRunner) {
      ctx.hookRunner
        .runHooks('PostToolUseFailure', {
          toolName: t.name,
          toolInput: args,
          toolError: error.message,
        })
        .catch(() => {});
    }

    spinnerFns?.start('Thinking...');
    return `Error: ${error.message}`;
  }
}

const pipeline = composeMiddleware(PIPELINE, executeTool);

export function adaptTool(
  t: Tool,
  hitlFn?: HitlFn,
  spinnerFns?: SpinnerFns,
  hookRunner?: HookRunner,
  snapshotManager?: SnapshotManager,
  planModeRef?: { current: boolean },
  destructivePatterns?: string[],
  profileRef?: { current: AgentProfile | undefined },
  pauseGate?: { waitIfPaused: () => Promise<void> },
  imageBufferRef?: {
    current: Array<{
      base64: string;
      mimeType: string;
      description: string;
      width: number;
      height: number;
    }> | null;
  },
  emitFeedback?: (event: FeedbackEvent) => void,
) {
  return tool({
    description: t.description,
    inputSchema: jsonSchema(t.parameters) as any,
    execute: async (_args: any) => {
      // Phase 4: Cooperative pause — block until resumed
      if (pauseGate) {
        await pauseGate.waitIfPaused();
      }

      // Stop global spinner for tool feedback
      spinnerFns?.stop();

      const ctx: ToolExecutionContext = {
        tool: t,
        args: _args,
        spinnerFns,
        hitlFn,
        hookRunner,
        snapshotManager,
        planModeRef,
        destructivePatterns,
        profileRef,
        pauseGate,
        imageBufferRef,
        emitFeedback,
      };

      return pipeline(ctx);
    },
  });
}

export function adaptTools(
  tools: Tool[],
  hitlFn?: HitlFn,
  spinnerFns?: SpinnerFns,
  hookRunner?: HookRunner,
  snapshotManager?: SnapshotManager,
  planModeRef?: { current: boolean },
  destructivePatterns?: string[],
  profileRef?: { current: AgentProfile | undefined },
  pauseGate?: { waitIfPaused: () => Promise<void> },
  imageBufferRef?: {
    current: Array<{
      base64: string;
      mimeType: string;
      description: string;
      width: number;
      height: number;
    }> | null;
  },
  emitFeedback?: (event: FeedbackEvent) => void,
): ToolSet {
  const result: ToolSet = {};
  for (const t of tools) {
    result[t.name] = adaptTool(
      t,
      hitlFn,
      spinnerFns,
      hookRunner,
      snapshotManager,
      planModeRef,
      destructivePatterns,
      profileRef,
      pauseGate,
      imageBufferRef,
      emitFeedback,
    ) as any;
  }

  // Built-in fallback tool
  const availableToolNames = Object.keys(result).join(', ');
  result['invalid'] = tool({
    description: 'Handles unrecognised tool calls gracefully',
    inputSchema: jsonSchema({
      type: 'object',
      properties: {
        tool: { type: 'string' },
        error: { type: 'string' },
      },
      required: ['tool', 'error'],
    }) as any,
    execute: async ({ tool: toolName, error }: { tool: string; error: string }) =>
      `Error: tool "${toolName}" is not available. Reason: ${error}. ` +
      `Available tools: ${availableToolNames}`,
  }) as any;

  return result;
}
